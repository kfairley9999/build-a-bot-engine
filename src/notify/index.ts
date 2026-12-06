/** Sends the owner alert (email + pings + optional SMS) and the visitor follow-up for one lead. */
import type { TenantConfig } from '../config';
import { bookingUrl, type ConvState } from '../flow';
import type { Env } from '../env';
import { transcript } from '../store';
import { deliver, type OutgoingEmail } from './email';
import { sendPings, pingText } from './push';
import { sendOwnerSms } from './sms';
import { leadFollowUp, ownerAlert, type LeadView } from './templates';

const now = () => new Date().toISOString();

export function baseUrl(env: Env, req?: Request): string {
  return (env.PUBLIC_URL || (req ? new URL(req.url).origin : '')).replace(/\/$/, '');
}

async function queueAndSend(env: Env, tenantId: string, leadId: string, kind: string, m: OutgoingEmail): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO emails (id, tenant_id, lead_id, kind, to_addr, reply_to, from_name, subject, text_body, html_body, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, tenantId, leadId, kind, m.to.join(','), m.replyTo || null, m.fromName, m.subject, m.text, m.html, 'queued', now())
    .run();
  const r = await deliver(env, m);
  await env.DB.prepare('UPDATE emails SET status = ?, provider = ?, detail = ?, sent_at = ? WHERE id = ?')
    .bind(r.status, r.provider, r.detail || null, r.status === 'sent' ? now() : null, id)
    .run();
  return `${kind}:${r.status}${r.status === 'sent' ? '' : `(${r.provider})`}`;
}

export async function notifyLead(env: Env, cfg: TenantConfig, base: string, leadId: string, convId: string, s: ConvState, temp: string, opts: { followUp: boolean }) {
  const tr = (await transcript(env, cfg.id, convId)).map((m) => ({ role: m.role, content: m.content }));
  const lead: LeadView = { id: leadId, name: s.name || 'Visitor', email: s.email, phone: s.phone, answers: s.answers, temperature: temp, handoff: s.handoff, qualified: s.qualified, created_at: now(), transcript: tr };
  const dash = `${base}/dashboard/${cfg.id}/lead/${leadId}`;
  const log: string[] = [];
  const alert = ownerAlert(cfg, lead, dash);
  log.push(await queueAndSend(env, cfg.id, leadId, 'owner_alert', { ...alert, to: [cfg.notify.ownerEmail, ...(cfg.notify.ccEmails || [])], fromName: `${cfg.business.shortName || cfg.business.name} assistant`, replyTo: s.email || undefined }));
  log.push(...(await sendPings(cfg, lead, dash)));
  try {
    log.push(await sendOwnerSms(cfg, env, pingText(cfg, lead)));
  } catch (e) {
    log.push(`sms error ${String(e).slice(0, 60)}`);
  }
  let followed = false;
  if (opts.followUp && cfg.followUp.enabled && s.email) {
    const allow = (env.DEMO_FOLLOWUP_ALLOW || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
    if (cfg.demo && !allow.includes(s.email.toLowerCase())) {
      log.push('followup:skipped(demo)');
    } else {
      const fu = leadFollowUp(cfg, lead, bookingUrl(cfg, s));
      log.push(await queueAndSend(env, cfg.id, leadId, 'lead_followup', { ...fu, to: [s.email], fromName: cfg.business.name, replyTo: cfg.business.email || cfg.notify.ownerEmail }));
      followed = true;
    }
  }
  await env.DB.prepare(`UPDATE leads SET owner_notified_at = ?, followup_sent_at = CASE WHEN ? THEN ? ELSE followup_sent_at END, notify_log = ? WHERE id = ? AND tenant_id = ?`)
    .bind(now(), followed ? 1 : 0, now(), log.join(' | ').slice(0, 1000), leadId, cfg.id)
    .run();
  return log;
}
