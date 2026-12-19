import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { SFNClient, StartSyncExecutionCommand } from '@aws-sdk/client-sfn';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { createHash } from 'node:crypto';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { MAX_DIRECTORY_BYTES, searchDirectory, validMove, type Directory, type MoveRequest } from '../../../src/directory';
import { chat, type ChatTurn } from './chat';

const sfn = new SFNClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE = process.env.DIRECTORY_TABLE;
const ID_RE = /^[a-z0-9-]{6,64}$/;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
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
  if (request?.action === 'publish') return publish(request);
  if (request?.action === 'find') return find(request);
  if (request?.action === 'request-move') return requestMove(request);
  if (request?.action === 'list-moves') return listMoves(request);
  if (request?.action === 'chat') return chatAction(request);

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

/** Host publishes the seating so guests can look themselves up. The edit key stops others overwriting it. */
async function publish(req: { directory?: Directory; key?: string }): Promise<APIGatewayProxyResultV2> {
  const dir = req.directory;
  if (!TABLE) return json(503, { error: 'Directory table not configured' });
  if (!dir || !ID_RE.test(dir.id ?? '') || !Array.isArray(dir.guests) || typeof req.key !== 'string' || req.key.length < 16)
    return json(400, { error: 'Send { action: "publish", key, directory }' });
  const body = JSON.stringify(dir);
  if (body.length > MAX_DIRECTORY_BYTES) return json(413, { error: 'Guest list too large to publish' });
  const existing = await ddb.send(new GetCommand({ TableName: TABLE, Key: { id: dir.id }, ProjectionExpression: 'keyHash' }));
  const keyHash = sha(req.key);
  if (existing.Item && existing.Item.keyHash !== keyHash) return json(403, { error: 'This link belongs to another plan' });
  const ttl = Math.floor(Date.now() / 1000) + 90 * 24 * 3600; // auto-delete 90 days after the last update
  await ddb.send(new PutCommand({ TableName: TABLE, Item: { id: dir.id, keyHash, body, ttl } }));
  return json(200, { ok: true, id: dir.id, guests: dir.guests.length });
}

/** Guest searches by name. Only matching guests are returned, never the whole list. */
async function find(req: { id?: string; q?: string }): Promise<APIGatewayProxyResultV2> {
  if (!TABLE) return json(503, { error: 'Directory table not configured' });
  if (!ID_RE.test(req.id ?? '')) return json(400, { error: 'Bad link' });
  const got = await ddb.send(new GetCommand({ TableName: TABLE, Key: { id: req.id } }));
  if (!got.Item) return json(404, { error: 'This seating plan has not been published yet' });
  const dir = JSON.parse(got.Item.body as string) as Directory;
  const matches = searchDirectory(dir, String(req.q ?? '').slice(0, 60));
  return json(200, { title: dir.title, event: dir.event, updatedAt: dir.updatedAt, venue: dir.venue, matches });
}

async function loadDirectory(id: string): Promise<{ dir: Directory; keyHash: string } | null> {
  const got = await ddb.send(new GetCommand({ TableName: TABLE, Key: { id } }));
  if (!got.Item) return null;
  return { dir: JSON.parse(got.Item.body as string) as Directory, keyHash: got.Item.keyHash as string };
}

const MAX_MOVES = 300;

/** A guest says they are sitting at a different table. Stored for the host to accept or ignore. */
async function requestMove(req: { id?: string; n?: string; f?: string; to?: string; note?: string }): Promise<APIGatewayProxyResultV2> {
  if (!TABLE) return json(503, { error: 'Directory table not configured' });
  if (!ID_RE.test(req.id ?? '')) return json(400, { error: 'Bad link' });
  const loaded = await loadDirectory(req.id!);
  if (!loaded) return json(404, { error: 'This seating plan has not been published yet' });
  const bad = validMove(loaded.dir, String(req.n ?? ''), String(req.f ?? ''), String(req.to ?? ''));
  if (bad) return json(400, { error: bad });
  const move: MoveRequest = {
    rid: createHash('sha1').update(`${req.n}|${req.f}|${req.to}|${Date.now()}`).digest('hex').slice(0, 12),
    n: String(req.n),
    f: String(req.f),
    to: String(req.to),
    note: req.note ? String(req.note).slice(0, 140) : undefined,
    at: new Date().toISOString(),
  };
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE,
        Key: { id: `${req.id}#moves` },
        UpdateExpression: 'SET moves = list_append(if_not_exists(moves, :empty), :m), #ttl = :ttl',
        ConditionExpression: 'attribute_not_exists(moves) OR size(moves) < :max',
        ExpressionAttributeNames: { '#ttl': 'ttl' },
        ExpressionAttributeValues: {
          ':empty': [],
          ':m': [move],
          ':max': MAX_MOVES,
          ':ttl': Math.floor(Date.now() / 1000) + 90 * 24 * 3600,
        },
      }),
    );
  } catch {
    return json(429, { error: 'Too many seat changes reported for this event' });
  }
  return json(200, { ok: true });
}

/** Host reads the seat changes guests reported. Needs the same edit key used to publish. */
async function listMoves(req: { id?: string; key?: string }): Promise<APIGatewayProxyResultV2> {
  if (!TABLE) return json(503, { error: 'Directory table not configured' });
  if (!ID_RE.test(req.id ?? '') || typeof req.key !== 'string') return json(400, { error: 'Bad request' });
  const loaded = await loadDirectory(req.id!);
  if (!loaded) return json(200, { moves: [] });
  if (loaded.keyHash !== sha(req.key)) return json(403, { error: 'Not your plan' });
  const got = await ddb.send(new GetCommand({ TableName: TABLE, Key: { id: `${req.id}#moves` } }));
  return json(200, { moves: (got.Item?.moves as MoveRequest[]) ?? [] });
}

/** Guest assistant (Claude on Amazon Bedrock, with a name-lookup tool). */
async function chatAction(req: { id?: string; messages?: ChatTurn[] }): Promise<APIGatewayProxyResultV2> {
  if (!TABLE) return json(503, { error: 'Directory table not configured' });
  if (!ID_RE.test(req.id ?? '') || !Array.isArray(req.messages)) return json(400, { error: 'Bad request' });
  const loaded = await loadDirectory(req.id!);
  if (!loaded) return json(404, { error: 'This seating plan has not been published yet' });
  return json(200, await chat(loaded.dir, req.messages));
}
