import type { EmailEnv } from './notify/email';
import type { SmsEnv } from './notify/sms';
import type { AiBinding } from './llm';

export interface Env extends EmailEnv, SmsEnv {
  DB: D1Database;
  AI: AiBinding;
  /** Bearer token for /admin (tenant setup). Secret. */
  ADMIN_TOKEN: string;
  /** HMAC key for chat tokens, sessions and IP hashing. Secret. */
  SESSION_SECRET: string;
  /** Comma-separated model ids, first = preferred. */
  AI_MODELS?: string;
  /** Public base URL of this Worker, used in email links. */
  PUBLIC_URL?: string;
  /** Demo tenants only send visitor follow-ups to these addresses (comma-separated). */
  DEMO_FOLLOWUP_ALLOW?: string;
  /** "1" allows http://localhost origins for every tenant (local dev only). */
  DEV_ALLOW_LOCALHOST?: string;
}
