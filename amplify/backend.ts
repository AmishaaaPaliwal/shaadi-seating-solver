import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { FunctionUrlAuthType, HttpMethod } from 'aws-cdk-lib/aws-lambda';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { planApi } from './functions/plan-api/resource';
import { seatingStep } from './functions/seating-step/resource';

const backend = defineBackend({ seatingStep, planApi });

const stepFn = backend.seatingStep.resources.lambda;
const apiFn = backend.planApi.resources.lambda;
// Same stack as the functions, so the API can reference the state machine without a cycle.
const stack = Stack.of(stepFn);

const step = (id: string, name: string) =>
  new tasks.LambdaInvoke(stack, id, {
    lambdaFunction: stepFn,
    payload: sfn.TaskInput.fromObject({ step: name, 'state.$': '$' }),
    payloadResponseOnly: true,
    retryOnServiceExceptions: true,
  });

// Validate -> (full solve | reseat after late RSVP) -> Explain
const validate = step('Validate', 'validate');
const solveFresh = step('SolvePlan', 'solve');
const reseat = step('ReseatLateRsvp', 'solve');
const explain = step('Explain', 'explain');

const definition = validate.next(
  new sfn.Choice(stack, 'LateRsvp?')
    .when(
      sfn.Condition.and(
        sfn.Condition.stringEquals('$.request.mode', 'reseat'),
        sfn.Condition.isPresent('$.request.previous'),
      ),
      reseat.next(explain),
    )
    .otherwise(solveFresh.next(explain)),
);

const stateMachine = new sfn.StateMachine(stack, 'SeatingWorkflow', {
  stateMachineType: sfn.StateMachineType.EXPRESS,
  definitionBody: sfn.DefinitionBody.fromChainable(definition),
  timeout: Duration.seconds(55),
});

stateMachine.grantStartSyncExecution(apiFn);
backend.planApi.addEnvironment('STATE_MACHINE_ARN', stateMachine.stateMachineArn);

// "Find my table": the published seating, one item per wedding event.
const directory = new Table(stack, 'GuestDirectory', {
  partitionKey: { name: 'id', type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  timeToLiveAttribute: 'ttl',
  removalPolicy: RemovalPolicy.DESTROY,
});
directory.grantReadWriteData(apiFn);
backend.planApi.addEnvironment('DIRECTORY_TABLE', directory.tableName);

// Guest assistant: Claude on Amazon Bedrock (bedrock-mantle endpoint).
apiFn.addToRolePolicy(
  new PolicyStatement({
    actions: ['bedrock-mantle:CreateInference'],
    resources: ['*'],
  }),
);

const url = apiFn.addFunctionUrl({
  authType: FunctionUrlAuthType.NONE,
  cors: {
    allowedOrigins: ['*'],
    allowedMethods: [HttpMethod.POST],
    allowedHeaders: ['content-type'],
  },
});

backend.addOutput({
  custom: {
    planApiUrl: url.url,
    stateMachineArn: stateMachine.stateMachineArn,
    directoryTable: directory.tableName,
  },
});
