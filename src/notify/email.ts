/**
 * Pluggable email delivery. Every message is recorded in the `emails` table first (the outbox),
 * then handed to the configured provider. If no provider is configured, it stays queued and is
 * visible on the dashboard (and drainable by scripts/outbox.mjs).
 *
 * Providers (all free to start):
 *  - "brevo":      Brevo transactional API (recommended). Free plan, 300 emails/day, no card.
 *                  Sends from one verified sender address (email link, no DNS). See guides/EMAIL.md.
 *  - "gas":        Google Apps Script relay — abandoned (Google 2-step blocked phone-only setup).
 *  - "resend":     Resend REST API (free tier; requires a verified sending domain / DNS).
 *  - "cloudflare": Cloudflare Email Service `send_email` binding (domain must use Cloudflare DNS;
 *                  on Workers Free it only reaches verified destination addresses, i.e. the owner).
 *  - "none":       outbox only.
 */
import type { Rendered } from './templates';

export type ProviderName = 'brevo' | 'gas' | 'resend' | 'cloudflare' | 'none';

export interface EmailEnv {
  EMAIL_PROVIDER?: string;
  EMAIL_FROM?: string; // verified sender, e.g. kfairley9999-8h3zwh@mail.grokbot.com (brevo/resend/cloudflare)
  BREVO_API_KEY?: string;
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
  if (p === 'brevo' && env.BREVO_API_KEY && env.EMAIL_FROM) return 'brevo';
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
    if (provider === 'brevo') {
      const r = await fetcher('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': env.BREVO_API_KEY!, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: { email: env.EMAIL_FROM, name: m.fromName },
          to: m.to.map((email) => ({ email })),
          replyTo: m.replyTo ? { email: m.replyTo } : undefined,
          subject: m.subject,
          htmlContent: m.html,
          textContent: m.text,
        }),
      });
      const t = (await r.text()).slice(0, 300);
      // 201 Created with a messageId is success; anything else (401, 402 credit, 400 unverified sender) is a failure.
      const ok = r.ok && /"messageId"\s*:/.test(t);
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
