import { describe, expect, it } from 'vitest';
import { dropTrailingQuestion, runTurn, type ModelFn } from '../src/engine';
import { findPhone } from '../src/extract';
import { applyMessage, freeTextAnswer, initialState } from '../src/flow';
import { sunline } from './helpers';

const model = (reply: string, extra: object = {}): ModelFn => async () => ({ reply, handoff: false, extracted: {}, model: 'fake', ...extra });

describe('QA regressions (Dec 6)', () => {
  it('always ends with the real next question, even if the model repeats an old one', async () => {
    const cfg = sunline();
    let s = initialState(cfg);
    s = (await runTurn({ cfg, state: s, history: [], message: 'Backyard', model: null })).state; // pending: size
    const out = await runTurn({ cfg, state: s, history: [], message: 'about 700 sq ft', model: model('Sounds good. What area are you thinking about?', { extracted: { answers: { size: '500–1,000 sq ft' } } }) });
    expect(out.state.pending).toEqual({ kind: 'question', id: 'timeline' });
    expect(out.reply.trim().endsWith('When are you hoping to get it done?')).toBe(true);
    expect(out.reply).not.toContain('What area');
  });
  it('keeps the factual part when the model packs answer and question into one sentence', () => {
    expect(dropTrailingQuestion('Quality turf typically lasts 10 to 15 years with basic care, so what area are you thinking about?')).toBe('Quality turf typically lasts 10 to 15 years with basic care.');
    expect(dropTrailingQuestion('What area are you thinking about?')).toBe('');
    expect(dropTrailingQuestion('Yes. Anything else? What area?')).toBe('Yes. Anything else?');
  });
  it('does not accept junk as a ZIP code', () => {
    const cfg = sunline();
    let s = initialState(cfg);
    for (const m of ['Backyard', '500–1,000 sq ft', 'As soon as possible']) s = applyMessage(s, cfg, m).state;
    expect(s.pending).toEqual({ kind: 'question', id: 'zip' });
    s = applyMessage(s, cfg, 'asap').state;
    expect(s.answers.zip).toBeUndefined();
    s = applyMessage(s, cfg, 'it is 91101 thanks').state;
    expect(s.answers.zip).toBe('91101');
    expect(freeTextAnswer({ id: 'zip' }, '9110')).toBeNull();
    expect(freeTextAnswer({ id: 'zip' }, '12345678')).toBeNull();
    expect(freeTextAnswer({ id: 'code', label: 'Postal code' }, 'k1a 0b1')).toBe('K1A 0B1');
    expect(freeTextAnswer({ id: 'notes' }, 'gate code is 4')).toBe('gate code is 4');
  });
  it('still lets a visitor skip an unanswerable ZIP after two tries', () => {
    const cfg = sunline();
    let s = initialState(cfg);
    for (const m of ['Backyard', '500–1,000 sq ft', 'As soon as possible', 'asap', 'soon', 'whatever']) s = applyMessage(s, cfg, m).state;
    expect(s.skipped).toContain('zip');
    expect(s.pending).toEqual({ kind: 'name' });
  });
  it('rejects over-long digit runs as phone numbers', () => {
    expect(findPhone('626-555-9999999999')).toBeNull();
    expect(findPhone('call 6265550142999')).toBeNull();
    expect(findPhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(findPhone('1-626-555-0142')).toBe('(626) 555-0142');
  });
});
