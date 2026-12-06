/**
 * Pluggable email delivery. Every message is recorded in the `emails` table first (the outbox),
 * then handed to the configured provider. If no provider is configured, it stays queued and is
 * visible on the dashboard (and drainable by scripts/outbox.mjs).
 *
 * Providers (all free to start):
 *  - "gas":        Google Apps Script relay in a Gmail/Workspace account (integrations/gmail-relay.gs).
 *  - "resend":     Resend REST API (free tier; requires a verified sending domain).
 *  - "cloudflare": Cloudflare Email Service `send_email` binding (domain must use Cloudflare DNS;
 *                  on Workers Free it only reaches verified destination addresses, i.e. the owner).
 *  - "none":       outbox only.
 */
import type { Rendered } from './templates';

export type ProviderName = 'gas' | 'resend' | 'cloudflare' | 'none';

export interface EmailEnv {
  EMAIL_PROVIDER?: string;
  EMAIL_FROM?: string; // e.g. "leads@yourdomain.com" (resend/cloudflare)
  RESEND_API_KEY?: string;
  GAS_RELAY_URL?: string;
  GAS_RELAY_SECRET?: string;
  EMAIL?: { send(msg: Record<string, unknown>): Promise<unknown> };
}

export interface OutgoingEmail extends Rendered {
  to: string[];
  fromName: string;
  replyTo?: string;
}

export interface SendResult {
  ok: boolean;
  provider: ProviderName;
  status: 'sent' | 'queued' | 'failed';
  detail?: string;
}

export function providerFor(env: EmailEnv): ProviderName {
  const p = (env.EMAIL_PROVIDER || '').toLowerCase();
  if (p === 'gas' && env.GAS_RELAY_URL && env.GAS_RELAY_SECRET) return 'gas';
  if (p === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM) return 'resend';
  if (p === 'cloudflare' && env.EMAIL && env.EMAIL_FROM) return 'cloudflare';
  return 'none';
}

export async function deliver(env: EmailEnv, m: OutgoingEmail, fetcher: typeof fetch = fetch): Promise<SendResult> {
  const provider = providerFor(env);
  try {
    if (provider === 'none') return { ok: false, provider, status: 'queued', detail: 'no email provider configured' };
    if (provider === 'gas') {
      const r = await fetcher(env.GAS_RELAY_URL!, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ secret: env.GAS_RELAY_SECRET, to: m.to.join(','), subject: m.subject, text: m.text, html: m.html, name: m.fromName, replyTo: m.replyTo || '' }),
        redirect: 'follow',
      });
      const t = (await r.text()).slice(0, 300);
      const ok = r.ok && /"ok"\s*:\s*true/.test(t);
      return { ok, provider, status: ok ? 'sent' : 'failed', detail: `${r.status} ${t}` };
    }
    if (provider === 'resend') {
      const r = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: `${m.fromName} <${env.EMAIL_FROM}>`, to: m.to, subject: m.subject, html: m.html, text: m.text, reply_to: m.replyTo || undefined }),
      });
      const t = (await r.text()).slice(0, 300);
      return { ok: r.ok, provider, status: r.ok ? 'sent' : 'failed', detail: `${r.status} ${t}` };
    }
    // cloudflare
    await env.EMAIL!.send({ to: m.to, from: { email: env.EMAIL_FROM, name: m.fromName }, subject: m.subject, html: m.html, text: m.text, replyTo: m.replyTo || undefined });
    return { ok: true, provider, status: 'sent' };
  } catch (e) {
    return { ok: false, provider, status: 'failed', detail: String(e).slice(0, 300) };
  }
}
