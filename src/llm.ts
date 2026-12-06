/** Workers AI call with JSON output, timeout, model fallback and strict parsing. */
import type { Suggested } from './flow';

export interface LlmOut {
  reply: string;
  handoff: boolean;
  extracted: Suggested;
  model: string;
}

export interface AiBinding {
  run(model: string, input: Record<string, unknown>, opts?: Record<string, unknown>): Promise<any>;
}

export const DEFAULT_MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct-fp8-fast'];

const SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    handoff: { type: 'boolean' },
    extracted: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        answers: { type: 'object', additionalProperties: { type: 'string' } },
      },
    },
  },
  required: ['reply', 'handoff'],
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Parses the model output (object, JSON string, or JSON embedded in prose). Returns null if unusable. */
export function parseModelOutput(raw: unknown): Omit<LlmOut, 'model'> | null {
  let obj: any = raw;
  if (obj && typeof obj === 'object' && 'response' in obj) obj = obj.response;
  if (typeof obj === 'string') {
    const t = obj.trim();
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start === -1 || end <= start) return t && !t.startsWith('{') ? { reply: t, handoff: false, extracted: {} } : null;
    try {
      obj = JSON.parse(t.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || typeof obj.reply !== 'string' || !obj.reply.trim()) return null;
  const ex = obj.extracted && typeof obj.extracted === 'object' ? obj.extracted : {};
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined);
  const answers: Record<string, string> = {};
  if (ex.answers && typeof ex.answers === 'object') for (const [k, v] of Object.entries(ex.answers)) if (typeof v === 'string' && /^[a-z][a-z0-9_]{0,30}$/.test(k)) answers[k] = v.slice(0, 200);
  return { reply: obj.reply.trim(), handoff: obj.handoff === true, extracted: { name: s(ex.name), email: s(ex.email), phone: s(ex.phone), answers } };
}

export async function callModel(ai: AiBinding, models: string[], system: string, history: { role: string; content: string }[], timeoutMs = 9000): Promise<LlmOut | null> {
  const messages = [{ role: 'system', content: system }, ...history];
  for (const model of models) {
    try {
      const res = await withTimeout(
        ai.run(model, { messages, max_tokens: 320, temperature: 0.3, response_format: { type: 'json_schema', json_schema: SCHEMA } }),
        timeoutMs,
      );
      const out = parseModelOutput(res);
      if (out) return { ...out, model };
    } catch (e) {
      console.warn('model failed', model, String(e).slice(0, 200));
    }
  }
  return null;
}
