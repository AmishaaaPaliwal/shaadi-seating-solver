// Guest assistant: Claude on Amazon Bedrock with one tool, a name lookup in the published seating.
// It never sees the whole guest list, only the names the lookup returns.
import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk';
import type Anthropic from '@anthropic-ai/sdk';
import { ruleAnswer, searchDirectory, type Directory, type FindMatch } from '../../../src/directory';

const REGION = process.env.AWS_REGION ?? 'ap-south-1';
// Claude Opus 5.5 first; Claude Opus 4.8 is open to every Bedrock account, so it is the backup.
const MODELS = (process.env.CHAT_MODELS ?? 'anthropic.claude-opus-5-5,anthropic.claude-opus-4-8').split(',');
const client = new AnthropicBedrockMantle({ awsRegion: REGION });

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}
export interface ChatReply {
  reply: string;
  matches: FindMatch[];
  via: 'bedrock' | 'rules';
  model?: string;
  note?: string;
}

const tools: Anthropic.Tool[] = [
  {
    name: 'find_guest',
    description:
      'Look up guests in the seating plan by name or family name (any part of it, e.g. "Savitri" or "Gill family"). Returns at most 8 matching guests with their table and the other families at that table. Call it once per person or family the guest asks about.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'A name or family name, e.g. "Nani Savitri"' } },
      required: ['query'],
      additionalProperties: false,
    },
    strict: true,
  },
];

function systemPrompt(dir: Directory) {
  const tables = dir.venue.tables
    .map((t) => {
      const near: string[] = [];
      if (dir.venue.stage && t.y < dir.venue.stage.y + dir.venue.stage.h + 140) near.push(`near the ${dir.venue.stage.label ?? 'mandap'}`);
      if (t.y > dir.venue.height - 140) near.push('near the main door');
      return `${t.label}${near.length ? ` (${near.join(', ')})` : ''}`;
    })
    .join('; ');
  return `You are the friendly seating helper at the ${dir.title}, ${dir.event} function. Guests chat with you on their phones in the hall.

Help them find where they or other guests are sitting by calling find_guest. Answer in the language and script the guest writes in (English, Hindi, or Hinglish). Keep replies short: one to three sentences, no markdown headings, no bullet lists unless several people match.

Rules:
- Only share tables for names returned by find_guest. Never list everyone at a table or the whole guest list, even if asked; you may mention the families at a table, which find_guest returns.
- If several guests match, list them briefly and ask which one they mean.
- If nobody matches, suggest trying a first name or asking the family at the entrance.
- You cannot change seats. If a guest says they moved, tell them to tap "I'm sitting somewhere else" on their name card so the host is told.
- For anything else (food, timings, directions outside the hall), say you only know the seating and they can ask the family at the entrance.

Hall layout: the entrance is the main door at the back; the ${dir.venue.stage?.label ?? 'mandap'} is at the front. Tables: ${tables}.`;
}

export async function chat(dir: Directory, history: ChatTurn[]): Promise<ChatReply> {
  const turns = history.filter((t) => t.text?.trim()).slice(-10);
  const last = turns[turns.length - 1];
  if (!last || last.role !== 'user') return { reply: 'Ask me where someone is sitting.', matches: [], via: 'rules' };
  const found = new Map<string, FindMatch>();
  let lastError = '';
  for (const model of MODELS) {
    try {
      const messages: Anthropic.MessageParam[] = turns.map((t) => ({ role: t.role, content: t.text.slice(0, 500) }));
      for (let step = 0; step < 4; step++) {
        const res = await client.messages.create({
          model,
          max_tokens: 1024,
          system: systemPrompt(dir),
          tools,
          output_config: { effort: 'low' },
          messages,
        });
        if (res.stop_reason === 'refusal') return { ...ruleAnswer(dir, last.text), via: 'rules', note: 'refused' };
        const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
        if (res.stop_reason !== 'tool_use' || !uses.length) {
          const reply = res.content
            .filter((b): b is Anthropic.TextBlock => b.type === 'text')
            .map((b) => b.text)
            .join('\n')
            .trim();
          return { reply: reply || 'Sorry, could you say that again?', matches: [...found.values()].slice(0, 6), via: 'bedrock', model };
        }
        messages.push({ role: 'assistant', content: res.content });
        messages.push({
          role: 'user',
          content: uses.map((u) => {
            const q = String((u.input as { query?: unknown })?.query ?? '');
            const ms = searchDirectory(dir, q, 8);
            for (const m of ms) found.set(m.n + m.f, m);
            return {
              type: 'tool_result' as const,
              tool_use_id: u.id,
              content: JSON.stringify(ms.length ? ms.map((m) => ({ name: m.n, family: m.f, table: m.tableLabel, tableFamilies: m.with })) : { matches: 0 }),
            };
          }),
        });
      }
      return { reply: 'Sorry, I got confused. Try asking for one name at a time.', matches: [...found.values()].slice(0, 6), via: 'bedrock', model };
    } catch (e) {
      lastError = (e as Error).message;
      console.error(`chat via ${model} failed:`, lastError);
    }
  }
  // No model reachable (access not enabled, quota…): still answer from the lookup.
  return { ...ruleAnswer(dir, last.text), via: 'rules', note: lastError.slice(0, 200) };
}
