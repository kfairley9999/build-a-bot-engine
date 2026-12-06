/** Operator API (Bearer ADMIN_TOKEN): tenant setup, outbox drain, test notifications. */
import { validateConfig, type TenantConfig } from './config';
import type { Env } from './env';
import { json, readJson } from './http';
import { deliver } from './notify/email';
import { hashPassword, safeEqual } from './security';
import { getTenant, upsertTenant } from './store';

export function adminAuthed(env: Env, req: Request): boolean {
  const h = req.headers.get('Authorization') || '';
  return !!env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 24 && h.startsWith('Bearer ') && safeEqual(h.slice(7), env.ADMIN_TOKEN);
}

export async function admin(env: Env, req: Request, url: URL): Promise<Response> {
  if (!adminAuthed(env, req)) return new Response('Not found', { status: 404 });
  const p = url.pathname;
  if (p === '/admin/tenants' && req.method === 'GET') {
    const { results } = await env.DB.prepare(
      "SELECT t.id, t.active, t.updated_at, (SELECT COUNT(*) FROM leads l WHERE l.tenant_id = t.id) AS leads, (SELECT COUNT(*) FROM conversations c WHERE c.tenant_id = t.id) AS chats FROM tenants t ORDER BY t.id",
    ).all();
    return json({ tenants: results });
  }
  const tm = p.match(/^\/admin\/tenants\/([a-z0-9-]{1,40})(\/test-email)?$/);
  if (tm && req.method === 'PUT' && !tm[2]) {
    let body: any;
    try {
      body = await readJson(req, 100_000);
    } catch {
      return json({ error: 'bad json' }, 400);
    }
    const cfg = body.config as TenantConfig;
    if (!cfg || cfg.id !== tm[1]) return json({ error: 'config.id must match URL' }, 400);
    const errors = validateConfig(cfg);
    if (errors.length) return json({ error: 'invalid config', errors }, 422);
    let pw: string | null = null;
    if (body.ownerPassword !== undefined) {
      if (typeof body.ownerPassword !== 'string' || body.ownerPassword.length < 10) return json({ error: 'ownerPassword must be at least 10 characters' }, 422);
      pw = await hashPassword(body.ownerPassword);
    }
    await upsertTenant(env, cfg, pw);
    const t = await getTenant(env, cfg.id);
    return json({ ok: true, id: cfg.id, hasPassword: !!t?.pw_hash });
  }
  if (tm && tm[2] && req.method === 'POST') {
    const t = await getTenant(env, tm[1]);
    if (!t) return json({ error: 'no such tenant' }, 404);
    const r = await deliver(env, {
      to: [t.config.notify.ownerEmail],
      fromName: `${t.config.business.name} assistant`,
      subject: `Test: lead alerts for ${t.config.business.name} are working`,
      text: `This is a test from your website assistant. New lead alerts will arrive at this address.`,
      html: `<p>This is a test from your website assistant. New lead alerts will arrive at this address.</p>`,
    });
    return json(r);
  }
  if (p === '/admin/outbox' && req.method === 'GET') {
    const { results } = await env.DB.prepare("SELECT id, tenant_id, kind, to_addr, reply_to, from_name, subject, text_body, status, provider, created_at FROM emails WHERE status IN ('queued','failed') ORDER BY created_at LIMIT 50").all();
    return json({ emails: results });
  }
  const om = p.match(/^\/admin\/outbox\/([0-9a-f-]{36})\/(sent|discard)$/);
  if (om && req.method === 'POST') {
    const st = om[2] === 'sent' ? 'sent' : 'discarded';
    await env.DB.prepare("UPDATE emails SET status = ?, provider = COALESCE(provider, 'manual'), sent_at = ? WHERE id = ?").bind(st, new Date().toISOString(), om[1]).run();
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}
