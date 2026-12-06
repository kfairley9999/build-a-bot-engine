/** D1 access. Every statement that touches tenant data binds tenant_id. */
import { validateConfig, type TenantConfig } from './config';
import { initialState, type ConvState } from './flow';
import type { Env } from './env';

const now = () => new Date().toISOString();
const cache = new Map<string, { at: number; t: TenantRow | null }>();

export interface TenantRow {
  id: string;
  config: TenantConfig;
  pw_hash: string | null;
  active: boolean;
}

export async function getTenant(env: Env, id: string): Promise<TenantRow | null> {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return null;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 30_000) return hit.t;
  const r = await env.DB.prepare('SELECT id, config, pw_hash, active FROM tenants WHERE id = ?').bind(id).first<any>();
  let t: TenantRow | null = null;
  if (r) {
    const config = JSON.parse(r.config) as TenantConfig;
    t = { id: r.id, config, pw_hash: r.pw_hash, active: !!r.active && config.active !== false };
  }
  cache.set(id, { at: Date.now(), t });
  return t;
}

export function clearTenantCache(id?: string) {
  if (id) cache.delete(id);
  else cache.clear();
}

export async function upsertTenant(env: Env, cfg: TenantConfig, pwHash: string | null) {
  const errs = validateConfig(cfg);
  if (errs.length) throw Object.assign(new Error('invalid config'), { errors: errs });
  const t = now();
  await env.DB.prepare(
    `INSERT INTO tenants (id, config, pw_hash, active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT(id) DO UPDATE SET config = excluded.config, pw_hash = COALESCE(excluded.pw_hash, tenants.pw_hash), active = excluded.active, updated_at = excluded.updated_at`,
  )
    .bind(cfg.id, JSON.stringify(cfg), pwHash, cfg.active === false ? 0 : 1, t)
    .run();
  clearTenantCache(cfg.id);
}

export interface ConvRow {
  id: string;
  tenant_id: string;
  state: ConvState;
  turns: number;
  lead_id: string | null;
  page: string | null;
}

export async function createConversation(env: Env, cfg: TenantConfig, meta: { ip_hash: string; page: string; ua: string }): Promise<ConvRow> {
  const id = crypto.randomUUID();
  const t = now();
  const state = initialState(cfg);
  await env.DB.prepare('INSERT INTO conversations (id, tenant_id, created_at, updated_at, state, ip_hash, page, user_agent) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, cfg.id, t, t, JSON.stringify(state), meta.ip_hash, meta.page, meta.ua)
    .run();
  return { id, tenant_id: cfg.id, state, turns: 0, lead_id: null, page: meta.page };
}

export async function getConversation(env: Env, tenantId: string, id: string): Promise<ConvRow | null> {
  const r = await env.DB.prepare('SELECT id, tenant_id, state, turns, lead_id, page FROM conversations WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first<any>();
  return r ? { ...r, state: JSON.parse(r.state) } : null;
}

export async function history(env: Env, tenantId: string, convId: string, limit = 12) {
  const { results } = await env.DB.prepare('SELECT role, content FROM messages WHERE conversation_id = ? AND tenant_id = ? ORDER BY id DESC LIMIT ?').bind(convId, tenantId, limit).all<any>();
  return results.reverse() as { role: 'user' | 'assistant'; content: string }[];
}

export async function transcript(env: Env, tenantId: string, convId: string) {
  const { results } = await env.DB.prepare('SELECT role, content, created_at FROM messages WHERE conversation_id = ? AND tenant_id = ? ORDER BY id').bind(convId, tenantId).all<any>();
  return results as { role: string; content: string; created_at: string }[];
}

export function addMessageStmt(env: Env, tenantId: string, convId: string, role: 'user' | 'assistant', content: string, meta?: object) {
  return env.DB.prepare('INSERT INTO messages (conversation_id, tenant_id, role, content, meta, created_at) VALUES (?,?,?,?,?,?)').bind(convId, tenantId, role, content, meta ? JSON.stringify(meta) : null, now());
}

export function saveConversationStmt(env: Env, tenantId: string, convId: string, state: ConvState, leadId: string | null) {
  return env.DB.prepare('UPDATE conversations SET state = ?, turns = ?, lead_id = COALESCE(?, lead_id), updated_at = ? WHERE id = ? AND tenant_id = ?').bind(JSON.stringify(state), state.turns, leadId, now(), convId, tenantId);
}

export function upsertLeadStmt(env: Env, tenantId: string, convId: string, leadId: string, s: ConvState, temperature: string, page: string | null, isTest: boolean) {
  const t = now();
  return env.DB.prepare(
    `INSERT INTO leads (id, tenant_id, conversation_id, created_at, updated_at, name, email, phone, answers, temperature, qualified, handoff, page, is_test)
     VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
     ON CONFLICT(conversation_id) DO UPDATE SET updated_at = ?4, name = ?5, email = ?6, phone = ?7, answers = ?8, temperature = ?9, qualified = ?10, handoff = ?11`,
  ).bind(leadId, tenantId, convId, t, s.name!, s.email || null, s.phone || null, JSON.stringify(s.answers), temperature, s.qualified ? 1 : 0, s.handoff ? 1 : 0, page, isTest ? 1 : 0);
}

/** Fixed-window counter. Returns the count after incrementing. */
export async function hit(env: Env, key: string, windowSec: number): Promise<number> {
  const w = Math.floor(Date.now() / 1000 / windowSec) * windowSec;
  const r = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET count = CASE WHEN rate_limits.window_start = ?2 THEN rate_limits.count + 1 ELSE 1 END, window_start = ?2
     RETURNING count`,
  )
    .bind(key, w)
    .first<{ count: number }>();
  return r?.count ?? 1;
}

/** Increments and returns today's AI-turn count for a tenant. */
export async function aiTurn(env: Env, tenantId: string): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  const r = await env.DB.prepare(
    `INSERT INTO ai_usage (tenant_id, day, turns) VALUES (?1, ?2, 1) ON CONFLICT(tenant_id, day) DO UPDATE SET turns = ai_usage.turns + 1 RETURNING turns`,
  )
    .bind(tenantId, day)
    .first<{ turns: number }>();
  return r?.turns ?? 1;
}
