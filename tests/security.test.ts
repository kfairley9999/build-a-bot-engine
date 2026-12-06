import { describe, expect, it } from 'vitest';
import { hashPassword, safeEqual, signToken, verifyPassword, verifyToken } from '../src/security';
import { deliver, providerFor } from '../src/notify/email';
import { ownerAlert, leadFollowUp } from '../src/notify/templates';
import { smsEnabled } from '../src/notify/sms';
import { initialState } from '../src/flow';
import { sunline } from './helpers';

describe('security helpers', () => {
  it('signs and verifies tokens, rejecting tampering and expiry', async () => {
    const t = await signToken('k', { t: 'a', c: 'b', exp: Math.floor(Date.now() / 1000) + 60 });
    expect(await verifyToken('k', t)).toMatchObject({ t: 'a', c: 'b' });
    expect(await verifyToken('other', t)).toBeNull();
    expect(await verifyToken('k', t.replace(/^./, 'x'))).toBeNull();
    const old = await signToken('k', { exp: 1 });
    expect(await verifyToken('k', old)).toBeNull();
  });
  it('hashes passwords with PBKDF2', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h.startsWith('pbkdf2$100000$')).toBe(true);
    expect(await verifyPassword('correct horse battery', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
    expect(safeEqual('abc', 'abd')).toBe(false);
  });
});

describe('notifications', () => {
  const lead = { id: 'l1', name: '<script>x</script>', email: 'a@b.co', phone: '(626) 555-0142', answers: { area: 'Backyard' }, temperature: 'hot', handoff: false, qualified: true, created_at: '', transcript: [{ role: 'user', content: '<img src=x onerror=alert(1)>' }] };
  it('escapes everything in owner alerts and labels demos', () => {
    const r = ownerAlert(sunline(), lead, 'https://x/dash');
    expect(r.html).not.toContain('<script>x');
    expect(r.html).not.toContain('<img src=x');
    expect(r.subject.startsWith('[DEMO]')).toBe(true);
  });
  it('follow-up has no promises and includes the booking link', () => {
    const r = leadFollowUp(sunline(), lead, 'https://book.example');
    expect(r.text).toContain('https://book.example');
    expect(r.text.toLowerCase()).not.toMatch(/guarantee|promise/);
  });
  it('falls back to the outbox when no provider is configured', async () => {
    expect(providerFor({})).toBe('none');
    expect(providerFor({ EMAIL_PROVIDER: 'resend' })).toBe('none'); // missing key
    const r = await deliver({}, { to: ['a@b.co'], subject: 's', text: 't', html: 'h', fromName: 'n' });
    expect(r.status).toBe('queued');
  });
  const relayEnv = { GAS_RELAY_URL: 'https://script.google.com/macros/s/example/exec', GAS_RELAY_SECRET: 's3' as string };
  const msg = { to: ['a@b.co'], subject: 's', text: 't', html: 'h', fromName: 'n' };
  it('posts to the Apps Script relay with the shared secret', async () => {
    let body: any;
    const fake = (async (_u: string, init: any) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ ok: true, remaining: 99 }), { status: 200 });
    }) as any;
    const r = await deliver({ EMAIL_PROVIDER: 'gas', ...relayEnv }, msg, fake);
    expect(r).toEqual(expect.objectContaining({ ok: true, provider: 'gas', status: 'sent' }));
    expect(r.detail).toMatch(/remaining=99/);
    expect(body.secret).toBe('s3');
    expect(body.to).toBe('a@b.co');
  });
  it('treats EMAIL_PROVIDER apps_script as the Gmail relay', async () => {
    expect(providerFor({ EMAIL_PROVIDER: 'apps_script' })).toBe('none');
    expect(providerFor({ EMAIL_PROVIDER: 'apps_script', ...relayEnv })).toBe('apps_script');
    expect(providerFor({ EMAIL_PROVIDER: 'gas', ...relayEnv })).toBe('gas');
    const fake = (async () => new Response(JSON.stringify({ ok: true, remaining: 98 }), { status: 200 })) as any;
    const r = await deliver({ EMAIL_PROVIDER: 'apps_script', ...relayEnv }, msg, fake);
    expect(r.provider).toBe('apps_script');
    expect(r.status).toBe('sent');
  });
  it('treats a 200 body with ok:false as a failed send', async () => {
    const fake = (async () => new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), { status: 200 })) as any;
    const r = await deliver({ EMAIL_PROVIDER: 'apps_script', ...relayEnv }, msg, fake);
    expect(r).toEqual(expect.objectContaining({ ok: false, provider: 'apps_script', status: 'failed' }));
    expect(r.detail).toMatch(/unauthorized/);
  });
  it('follows a 302/303 redirect with GET to read the Apps Script JSON', async () => {
    const calls: { url: string; method: string }[] = [];
    const fake = (async (u: string, init: any) => {
      calls.push({ url: String(u), method: init.method });
      if (init.method === 'POST') {
        expect(init.redirect).toBe('follow');
        return new Response('', { status: 302, headers: { Location: 'https://script.googleusercontent.com/macros/echo?c=ok' } });
      }
      return new Response(JSON.stringify({ ok: true, remaining: 97 }), { status: 200 });
    }) as any;
    const r = await deliver({ EMAIL_PROVIDER: 'apps_script', ...relayEnv }, msg, fake);
    expect(r.status).toBe('sent');
    expect(r.detail).toMatch(/remaining=97/);
    expect(calls).toEqual([
      { url: relayEnv.GAS_RELAY_URL, method: 'POST' },
      { url: 'https://script.googleusercontent.com/macros/echo?c=ok', method: 'GET' },
    ]);
  });
  it('reports a relay timeout as a failed send', async () => {
    const fake = (async () => {
      throw new Error('timeout');
    }) as any;
    const r = await deliver({ EMAIL_PROVIDER: 'apps_script', ...relayEnv }, msg, fake);
    expect(r.status).toBe('failed');
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/timeout/);
  });
  it('does not enable Brevo until both the API key and EMAIL_FROM are set', async () => {
    expect(providerFor({ EMAIL_PROVIDER: 'brevo' })).toBe('none');
    expect(providerFor({ EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'x' })).toBe('none');
    expect(providerFor({ EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'x', EMAIL_FROM: 'a@b.co' })).toBe('brevo');
  });
  it('posts to the Brevo transactional API with reply-to and reports messageId as sent', async () => {
    let url = '';
    let headers: any;
    let body: any;
    const fake = (async (u: string, init: any) => {
      url = u;
      headers = init.headers;
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ messageId: '<2026.12.abc@smtp-relay.mailin.fr>' }), { status: 201 });
    }) as any;
    const r = await deliver(
      { EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'xkeysib-test', EMAIL_FROM: 'kfairley9999-8h3zwh@mail.grokbot.com' },
      { to: ['owner@example.com', 'cc@example.com'], subject: 'New lead', text: 't', html: '<p>t</p>', fromName: 'Sunline assistant', replyTo: 'dana@example.com' },
      fake,
    );
    expect(r).toEqual(expect.objectContaining({ ok: true, provider: 'brevo', status: 'sent' }));
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(headers['api-key']).toBe('xkeysib-test');
    expect(body.sender).toEqual({ email: 'kfairley9999-8h3zwh@mail.grokbot.com', name: 'Sunline assistant' });
    expect(body.to).toEqual([{ email: 'owner@example.com' }, { email: 'cc@example.com' }]);
    expect(body.replyTo).toEqual({ email: 'dana@example.com' });
    expect(body.subject).toBe('New lead');
    expect(body.htmlContent).toBe('<p>t</p>');
    expect(body.textContent).toBe('t');
  });
  it('treats a Brevo error body as a failed send', async () => {
    const fake = (async () => new Response(JSON.stringify({ code: 'invalid_parameter', message: 'sender not valid' }), { status: 400 })) as any;
    const r = await deliver({ EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'k', EMAIL_FROM: 'a@b.co' }, { to: ['z@z.co'], subject: 's', text: 't', html: 'h', fromName: 'n' }, fake);
    expect(r.status).toBe('failed');
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/400/);
  });
  it('keeps SMS off unless fully configured', () => {
    const cfg = sunline();
    expect(smsEnabled(cfg, { SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'x', TWILIO_AUTH_TOKEN: 'y', TWILIO_FROM: '+1' })).toBe(false);
    cfg.notify.sms = { enabled: true, to: '+15555550100' };
    expect(smsEnabled(cfg, {})).toBe(false);
    expect(initialState(cfg).turns).toBe(0);
  });
});
