import { describe, expect, it } from 'vitest';
import { contrastText, publicConfig, validateConfig } from '../src/config';
import { example, sunline } from './helpers';

describe('validateConfig', () => {
  it('accepts the shipped configs', () => {
    expect(validateConfig(sunline())).toEqual([]);
    expect(validateConfig(example())).toEqual([]);
  });
  it('rejects bad ids, origins, colors and emails', () => {
    const c: any = sunline();
    c.id = 'Bad ID';
    c.allowedOrigins = ['https://ok.com/', 'http://evil.com', 'https://good.com'];
    c.brand.primary = 'teal';
    c.notify.ownerEmail = 'nope';
    c.booking.url = 'http://insecure.com';
    const paths = validateConfig(c).map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining(['id', 'allowedOrigins[0]', 'allowedOrigins[1]', 'brand.primary', 'notify.ownerEmail', 'booking.url']));
    expect(paths).not.toContain('allowedOrigins[2]');
  });
  it('rejects reserved and duplicate question ids', () => {
    const c: any = sunline();
    c.qualifyingQuestions.push({ id: 'email', label: 'x', ask: 'xxx?' }, { id: 'area', label: 'y', ask: 'yyy?' });
    const msgs = validateConfig(c).map((e) => e.message);
    expect(msgs).toContain('reserved id');
    expect(msgs).toContain('duplicate id');
  });
  it('exposes only public fields', () => {
    const p = publicConfig(sunline()) as any;
    expect(p.businessName).toContain('Sunline');
    expect(JSON.stringify(p)).not.toContain('grokbot');
    expect(p.pricingNotes).toBeUndefined();
  });
  it('picks readable text colors', () => {
    expect(contrastText('#0f766e')).toBe('#ffffff');
    expect(contrastText('#fde68a')).toBe('#111827');
  });
});
