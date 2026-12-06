/** Scheduled housekeeping: alert owners about partial leads, retry failed email, prune counters. */
import type { Env } from './env';
import { temperature, type ConvState } from './flow';
import { baseUrl, notifyLead } from './notify';
import { deliver } from './notify/email';
import { getTenant } from './store';

export async function scheduled(env: Env) {
  // 1) Partial leads: contact captured but the visitor left before finishing (idle > 10 min).
  const cutoff = new Date(Date.now() - 10 * 60_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT l.id, l.tenant_id, l.conversation_id, c.state FROM leads l JOIN conversations c ON c.id = l.conversation_id AND c.tenant_id = l.tenant_id
     WHERE l.owner_notified_at IS NULL AND c.updated_at < ? ORDER BY l.created_at LIMIT 20`,
  )
    .bind(cutoff)
    .all<any>();
  for (const r of results) {
    const t = await getTenant(env, r.tenant_id);
    if (!t) continue;
    const s = JSON.parse(r.state) as ConvState;
    await notifyLead(env, t.config, baseUrl(env), r.id, r.conversation_id, s, temperature(s, t.config), { followUp: false }).catch((e) => console.error('cron notify', e));
  }
  // 2) Retry failed sends (not 'queued' = no provider) up to 1 hour old.
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { results: failed } = await env.DB.prepare("SELECT * FROM emails WHERE status = 'failed' AND created_at > ? LIMIT 20").bind(hourAgo).all<any>();
  for (const e of failed) {
    const r = await deliver(env, { to: e.to_addr.split(','), fromName: e.from_name, replyTo: e.reply_to || undefined, subject: e.subject, text: e.text_body, html: e.html_body });
    await env.DB.prepare("UPDATE emails SET status = ?, detail = ?, sent_at = ? WHERE id = ?").bind(r.status === 'sent' ? 'sent' : 'failed_final', r.detail || null, r.status === 'sent' ? new Date().toISOString() : null, e.id).run();
  }
  // 3) Prune old rate-limit windows.
  await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(Math.floor(Date.now() / 1000) - 2 * 86400).run();
}
