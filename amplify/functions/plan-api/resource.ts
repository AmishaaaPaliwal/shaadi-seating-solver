import { defineFunction } from '@aws-amplify/backend';

/** Public HTTPS entry point (Lambda function URL) that runs the Step Functions workflow. */
export const planApi = defineFunction({
  name: 'plan-api',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 60,
  memoryMB: 256,
});
