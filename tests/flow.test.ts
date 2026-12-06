import { describe, expect, it } from 'vitest';
import { applyMessage, bookingUrl, initialState, isQualified, temperature } from '../src/flow';
import { sunline } from './helpers';

describe('conversation flow', () => {
  it('walks questions -> name -> contact -> done', () => {
    const cfg = sunline();
    let s = initialState(cfg);
    expect(s.pending).toEqual({ kind: 'question', id: 'area' });
    for (const m of ['Backyard', '500–1,000 sq ft', 'As soon as possible', '91106']) s = applyMessage(s, cfg, m).state;
    expect(s.pending).toEqual({ kind: 'name' });
    s = applyMessage(s, cfg, "I'm Dana").state;
    expect(s.name).toBe('Dana');
    expect(s.pending).toEqual({ kind: 'contact' });
    expect(isQualified(s, cfg)).toBe(false);
    s = applyMessage(s, cfg, 'dana@example.com or 626-555-0142').state;
    expect(s.email).toBe('dana@example.com');
    expect(s.phone).toBe('(626) 555-0142');
    expect(s.pending).toEqual({ kind: 'done' });
    expect(s.qualified).toBe(true);
    expect(temperature(s, cfg)).toBe('hot');
  });
  it('does not treat a question as an answer, and grabs contact details anywhere', () => {
    const cfg = sunline();
    let s = initialState(cfg);
    const r = applyMessage(s, cfg, 'How much does turf cost? my email is a@b.co');
    expect(r.answeredPending).toBe(false);
    expect(r.state.email).toBe('a@b.co');
    s = r.state;
    expect(s.pending).toEqual({ kind: 'question', id: 'area' });
  });
  it('only accepts model suggestions that validate', () => {
    const cfg = sunline();
    const s = initialState(cfg);
    const r = applyMessage(s, cfg, 'we have a dog and want the side yard done', { answers: { area: 'Pet area', size: 'Huge', timeline: 'As soon as possible' }, email: 'x@y.com' });
    expect(r.state.answers.area).toBe('Pet area');
    expect(r.state.answers.size).toBeUndefined(); // not a valid option
    expect(r.state.answers.timeline).toBe('As soon as possible'); // valid option, accepted
    expect(r.state.email).toBeUndefined(); // not present in the visitor's text
  });
  it('skips a question after repeated non-answers', () => {
    const cfg = sunline();
    let s = initialState(cfg);
    s = applyMessage(s, cfg, 'hmm').state;
    s = applyMessage(s, cfg, 'blah').state;
    s = applyMessage(s, cfg, 'whatever').state;
    expect(s.skipped).toContain('area');
    expect(s.pending).toEqual({ kind: 'question', id: 'size' });
  });
  it('nurture and out tags drive temperature', () => {
    const cfg = sunline();
    let s = initialState(cfg);
    s = applyMessage(s, cfg, 'Backyard').state;
    s = applyMessage(s, cfg, 'Not sure').state;
    s = applyMessage(s, cfg, 'Just researching').state;
    expect(temperature(s, cfg)).toBe('nurture');
  });
  it('prefills Calendly/Cal.com booking links only', () => {
    const cfg = sunline();
    const s = { ...initialState(cfg), name: 'Dana Lee', email: 'd@x.com' };
    expect(bookingUrl(cfg, s)).toBe(cfg.booking.url);
    cfg.booking.url = 'https://calendly.com/acme/estimate';
    expect(bookingUrl(cfg, s)).toBe('https://calendly.com/acme/estimate?name=Dana+Lee&email=d%40x.com');
  });
});
