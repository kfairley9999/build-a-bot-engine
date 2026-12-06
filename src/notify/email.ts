/**
 * Pluggable email delivery. Every message is recorded in the `emails` table first (the outbox),
 * then handed to the configured provider. If no provider is configured, it stays queued and is
 * visible on the dashboard (and drainable by scripts/outbox.mjs).
 *
 * Providers (all free to start):
 *  - "apps_script" (alias "gas"): Gmail Apps Script relay. Sends from the authorized Gmail
 *                  account (Kevin's). Free Gmail quota is about 100 recipients/day. See guides/EMAIL.md.
 *  - "brevo":      Brevo transactional API (kept as a fallback). Free plan, 300 emails/day, no card.
 *                  Sends from one verified sender address (email link, no DNS).
 *  - "resend":     Resend REST API (free tier; requires a verified sending domain / DNS).
 *  - "cloudflare": Cloudflare Email Service `send_email` binding (domain must use Cloudflare DNS;
 *                  on Workers Free it only reaches verified destination addresses, i.e. the owner).
 *  - "none":       outbox only.
 */
import type { Rendered } from './templates';

export type ProviderName = 'apps_script' | 'gas' | 'brevo' | 'resend' | 'cloudflare' | 'none';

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
  if ((p === 'apps_script' || p === 'gas') && env.GAS_RELAY_URL && env.GAS_RELAY_SECRET) return p === 'gas' ? 'gas' : 'apps_script';
  if (p === 'brevo' && env.BREVO_API_KEY && env.EMAIL_FROM) return 'brevo';
  if (p === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM) return 'resend';
  if (p === 'cloudflare' && env.EMAIL && env.EMAIL_FROM) return 'cloudflare';
  return 'none';
}

const RELAY_TIMEOUT_MS = 15_000;

function relayTimeout(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(RELAY_TIMEOUT_MS) : undefined;
}

/** POST to the Apps Script web app and read the JSON, following the 302/303 GET redirect if needed. */
async function sendViaAppsScript(env: EmailEnv, m: OutgoingEmail, fetcher: typeof fetch, provider: 'apps_script' | 'gas'): Promise<SendResult> {
  const body = JSON.stringify({
    secret: env.GAS_RELAY_SECRET,
    to: m.to.join(','),
    subject: m.subject,
    text: m.text,
    html: m.html,
    name: m.fromName,
    replyTo: m.replyTo || '',
  });
  let r = await fetcher(env.GAS_RELAY_URL!, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
    redirect: 'follow',
    signal: relayTimeout(),
  });
  // Apps Script web apps respond with a 302 to script.googleusercontent.com; follow it as GET when
  // the runtime (or a test double) did not already follow redirect: 'follow'.
  if (r.status >= 300 && r.status < 400) {
    const loc = r.headers.get('Location');
    if (!loc) return { ok: false, provider, status: 'failed', detail: `${r.status} redirect with no Location` };
    r = await fetcher(loc, { method: 'GET', redirect: 'follow', signal: relayTimeout() });
  }
  const t = (await r.text()).slice(0, 300);
  let parsed: { ok?: unknown; error?: unknown; remaining?: unknown } | null = null;
  try {
    parsed = JSON.parse(t);
  } catch {
    parsed = null;
  }
  if (r.ok && parsed && parsed.ok === true) {
    const remaining = typeof parsed.remaining === 'number' ? ` remaining=${parsed.remaining}` : '';
    return { ok: true, provider, status: 'sent', detail: `${r.status}${remaining}`.trim() };
  }
  const err = parsed && parsed.ok === false && parsed.error ? ` ${String(parsed.error)}` : ` ${t}`;
  return { ok: false, provider, status: 'failed', detail: `${r.status}${err}`.trim() };
}

export async function deliver(env: EmailEnv, m: OutgoingEmail, fetcher: typeof fetch = fetch): Promise<SendResult> {
  const provider = providerFor(env);
  try {
    if (provider === 'none') return { ok: false, provider, status: 'queued', detail: 'no email provider configured' };
    if (provider === 'apps_script' || provider === 'gas') return await sendViaAppsScript(env, m, fetcher, provider);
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
