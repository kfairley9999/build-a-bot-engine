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
  it('posts to the Apps Script relay with the shared secret', async () => {
    let body: any;
    const fake = (async (_u: string, init: any) => {
      body = JSON.parse(init.body);
      return new Response('{"ok":true}', { status: 200 });
    }) as any;
    const r = await deliver({ EMAIL_PROVIDER: 'gas', GAS_RELAY_URL: 'https://script.google.com/x', GAS_RELAY_SECRET: 's3' }, { to: ['a@b.co'], subject: 's', text: 't', html: 'h', fromName: 'n' }, fake);
    expect(r.status).toBe('sent');
    expect(body.secret).toBe('s3');
  });
  it('keeps SMS off unless fully configured', () => {
    const cfg = sunline();
    expect(smsEnabled(cfg, { SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'x', TWILIO_AUTH_TOKEN: 'y', TWILIO_FROM: '+1' })).toBe(false);
    cfg.notify.sms = { enabled: true, to: '+15555550100' };
    expect(smsEnabled(cfg, {})).toBe(false);
    expect(initialState(cfg).turns).toBe(0);
  });
});
