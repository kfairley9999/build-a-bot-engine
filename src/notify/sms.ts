/**
 * SMS hook: DESIGNED BUT DISABLED.
 * Texting needs a paid provider (e.g. Twilio: phone number + per-message fees + US A2P 10DLC
 * registration). Nothing here runs unless ALL of these are true:
 *   1. tenant config `notify.sms.enabled: true` and `notify.sms.to` set,
 *   2. Worker env SMS_PROVIDER="twilio",
 *   3. secrets TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and var TWILIO_FROM are set.
 * Even then, only the OWNER is texted (lead alerts). Texting leads requires their consent and
 * STOP/HELP handling, which is out of scope until a client pays for SMS.
 */
import type { TenantConfig } from '../config';

export interface SmsEnv {
  SMS_PROVIDER?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_FROM?: string;
}

export function smsEnabled(cfg: TenantConfig, env: SmsEnv): boolean {
  return !!(cfg.notify.sms?.enabled && cfg.notify.sms.to && env.SMS_PROVIDER === 'twilio' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM);
}

export async function sendOwnerSms(cfg: TenantConfig, env: SmsEnv, body: string, fetcher: typeof fetch = fetch): Promise<string> {
  if (!smsEnabled(cfg, env)) return 'sms disabled';
  const form = new URLSearchParams({ To: cfg.notify.sms!.to!, From: env.TWILIO_FROM!, Body: body.slice(0, 600) });
  const r = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  return `sms ${r.status}`;
}
