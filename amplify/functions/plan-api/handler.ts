import { SFNClient, StartSyncExecutionCommand } from '@aws-sdk/client-sfn';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

const sfn = new SFNClient({});
const MAX_GUESTS = 2000;

const json = (statusCode: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  if (event.requestContext?.http?.method !== 'POST') return json(405, { error: 'POST a seating request' });
  let request;
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : (event.body ?? '');
    request = JSON.parse(raw);
  } catch {
    return json(400, { error: 'Body must be JSON' });
  }
  const guests = (request?.parties ?? []).reduce(
    (s: number, p: { guests?: unknown[] }) => s + (p.guests?.length ?? 0),
    0,
  );
  if (guests > MAX_GUESTS) return json(413, { error: `At most ${MAX_GUESTS} guests per plan` });

  const out = await sfn.send(
    new StartSyncExecutionCommand({
      stateMachineArn: process.env.STATE_MACHINE_ARN,
      input: JSON.stringify({ request }),
    }),
  );
  if (out.status !== 'SUCCEEDED') {
    return json(500, { error: out.error ?? 'Workflow failed', cause: out.cause });
  }
  return json(200, { ...JSON.parse(out.output ?? '{}'), executionArn: out.executionArn });
};
