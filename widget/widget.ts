/**
 * Build-A-Bot chat widget. One tag:
 *   <script src="https://YOUR-WORKER/widget.js" data-tenant="your-id" async></script>
 * Optional: data-open="true" opens on load; window.BuildABot.open() / .close().
 * Renders in a Shadow DOM so the host site's CSS cannot break it (and vice versa).
 */
interface PublicCfg {
  id: string;
  demo: boolean;
  businessName: string;
  assistantName: string;
  phone: string | null;
  primary: string;
  onPrimary: string;
  position: 'left' | 'right';
  launcherText: string;
}
interface Msg {
  r: 'u' | 'a';
  t: string;
}
interface Saved {
  cid: string;
  token: string;
  cfg: PublicCfg;
  msgs: Msg[];
  options: string[];
  booking: { url: string | null; label: string } | null;
  call: string | null;
}

(() => {
  const script = (document.currentScript as HTMLScriptElement | null) || document.querySelector<HTMLScriptElement>('script[data-tenant][src*="widget.js"]');
  if (!script || (window as any).BuildABot) return;
  const tenant = script.dataset.tenant || '';
  const api = new URL(script.src).origin;
  const KEY = `bab:${tenant}`;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let saved: Saved | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
  } catch {
    saved = null;
  }
  const persist = () => {
    try {
      if (saved) sessionStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      /* private mode */
    }
  };

  const host = document.createElement('div');
  host.setAttribute('data-bab', '');
  const root = host.attachShadow({ mode: 'open' });
  const initials = (s: string) =>
    s
      .split(/\s+/)
      .filter((w) => /[A-Za-z]/.test(w[0] || ''))
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');

  root.innerHTML = `<style>
:host{all:initial}
*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
.l{position:fixed;bottom:20px;z-index:2147483000;display:flex;align-items:center;gap:10px;border:0;border-radius:999px;padding:0 20px 0 16px;height:56px;background:var(--p);color:var(--op);font-size:15px;font-weight:600;cursor:pointer;box-shadow:0 10px 30px rgba(0,0,0,.22);transition:transform .2s}
.l:hover{transform:translateY(-2px)}.l:focus-visible,button:focus-visible,a:focus-visible,textarea:focus-visible{outline:3px solid #2563eb;outline-offset:2px}
.l svg{width:24px;height:24px}.l .dot{position:absolute;top:8px;left:38px;width:10px;height:10px;border-radius:50%;background:#22c55e;border:2px solid var(--p)}
.w{position:fixed;bottom:88px;z-index:2147483001;width:380px;max-width:calc(100vw - 24px);height:min(640px,calc(100vh - 110px));display:flex;flex-direction:column;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.28);color:#18181b;transform-origin:bottom right;animation:in .22s ease-out}
.w[hidden],.l[hidden]{display:none}
@keyframes in{from{opacity:0;transform:translateY(12px) scale(.98)}to{opacity:1;transform:none}}
.right{right:20px}.left{left:20px}
.h{display:flex;align-items:center;gap:10px;padding:14px 14px 14px 16px;background:var(--p);color:var(--op)}
.av{flex:none;width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.2);font-weight:700;font-size:14px}
.ht{flex:1;min-width:0}.ht b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ht small{font-size:12px;opacity:.9;display:flex;align-items:center;gap:5px}
.ht small i{width:7px;height:7px;border-radius:50%;background:#4ade80;display:inline-block}
.demo{font-size:10px;font-weight:800;letter-spacing:.06em;background:#fde68a;color:#78350f;border-radius:6px;padding:3px 6px}
.x{flex:none;width:36px;height:36px;border-radius:10px;border:0;background:rgba(255,255,255,.16);color:inherit;cursor:pointer;display:grid;place-items:center}
.x svg{width:18px;height:18px}
.m{flex:1;overflow-y:auto;padding:16px 14px 8px;background:#f8fafc;display:flex;flex-direction:column;gap:8px;overscroll-behavior:contain}
.b{max-width:85%;padding:10px 13px;border-radius:16px;font-size:15px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}
.b.a{background:#fff;border:1px solid #e5e7eb;border-bottom-left-radius:5px;align-self:flex-start}
.b.u{background:var(--p);color:var(--op);border-bottom-right-radius:5px;align-self:flex-end}
.typ{align-self:flex-start;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:12px 14px;display:flex;gap:4px}
.typ i{width:7px;height:7px;border-radius:50%;background:#94a3b8;animation:bl 1.2s infinite}.typ i:nth-child(2){animation-delay:.15s}.typ i:nth-child(3){animation-delay:.3s}
@keyframes bl{0%,60%,100%{opacity:.3;transform:none}30%{opacity:1;transform:translateY(-3px)}}
.q{display:flex;flex-wrap:wrap;gap:6px;padding:4px 14px 8px;background:#f8fafc}
.q button{border:1.5px solid var(--p);background:#fff;color:#18181b;border-radius:999px;padding:8px 13px;font-size:14px;cursor:pointer;min-height:38px}
.q button:hover{background:var(--p);color:var(--op)}
.cta{display:flex;flex-wrap:wrap;gap:8px;padding:6px 14px 10px;background:#f8fafc}
.cta a{flex:1 1 auto;text-align:center;text-decoration:none;border-radius:12px;padding:12px 14px;font-size:15px;font-weight:700;min-height:46px}
.cta .bk{background:var(--p);color:var(--op)}.cta .cl{border:1.5px solid #d4d4d8;color:#18181b;background:#fff}
form{display:flex;gap:8px;align-items:flex-end;padding:10px 12px;border-top:1px solid #e5e7eb;background:#fff}
textarea{flex:1;resize:none;border:1.5px solid #d4d4d8;border-radius:14px;padding:11px 12px;font-size:16px;line-height:1.35;max-height:110px;min-height:46px;color:#18181b;background:#fff}
textarea:focus{border-color:var(--p);outline:none}
.s{flex:none;width:46px;height:46px;border-radius:14px;border:0;background:var(--p);color:var(--op);cursor:pointer;display:grid;place-items:center}
.s:disabled{opacity:.45;cursor:default}.s svg{width:20px;height:20px}
.f{font-size:11px;color:#71717a;text-align:center;padding:0 12px 10px;background:#fff}
.hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (max-width:520px){.w{inset:0;width:100%;max-width:none;height:100%;border-radius:0;bottom:0}.l{bottom:16px}.right{right:16px}.left{left:16px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>
<button class="l" type="button" aria-haspopup="dialog" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span class="lt">Chat with us</span></button>
<section class="w" role="dialog" aria-label="Chat" hidden>
<div class="h"><span class="av" aria-hidden="true"></span><div class="ht"><b class="bn"></b><small><i aria-hidden="true"></i><span class="sub">AI assistant · replies instantly</span></small></div><span class="demo" hidden>DEMO</span><button class="x" type="button" aria-label="Close chat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
<div class="m" role="log" aria-live="polite" aria-relevant="additions"></div>
<div class="q" role="group" aria-label="Quick replies"></div>
<div class="cta"></div>
<form><label class="sr" for="bab-in">Message</label><textarea id="bab-in" rows="1" placeholder="Type your message…" maxlength="600" autocomplete="off" enterkeyhint="send"></textarea><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="s" type="submit" aria-label="Send"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 5l7 7-7 7"/></svg></button></form>
<div class="f">AI assistant. It can make mistakes; a person follows up. Chats are saved and shared with <span class="bn2"></span>.</div>
</section>`;

  const $ = <T extends Element>(s: string) => root.querySelector(s) as T;
  const launcher = $<HTMLButtonElement>('.l');
  const win = $<HTMLElement>('.w');
  const list = $<HTMLElement>('.m');
  const quick = $<HTMLElement>('.q');
  const cta = $<HTMLElement>('.cta');
  const form = $<HTMLFormElement>('form');
  const input = $<HTMLTextAreaElement>('textarea');
  const send = $<HTMLButtonElement>('.s');
  const hp = $<HTMLInputElement>('.hp');
  let busy = false;
  let started = false;

  function applyCfg(c: PublicCfg) {
    host.style.setProperty('--p', c.primary);
    host.style.setProperty('--op', c.onPrimary);
    const side = c.position === 'left' ? 'left' : 'right';
    launcher.className = `l ${side}`;
    win.className = `w ${side}`;
    $<HTMLElement>('.lt').textContent = c.launcherText;
    $<HTMLElement>('.bn').textContent = c.businessName;
    $<HTMLElement>('.bn2').textContent = c.businessName;
    $<HTMLElement>('.av').textContent = initials(c.businessName) || 'AI';
    $<HTMLElement>('.sub').textContent = `${c.assistantName} · AI assistant`;
    win.setAttribute('aria-label', `Chat with ${c.businessName}`);
    ($<HTMLElement>('.demo') as HTMLElement).hidden = !c.demo;
  }
  host.style.setProperty('--p', '#0f766e');
  host.style.setProperty('--op', '#ffffff');
  launcher.classList.add('right');
  win.classList.add('right');

  function scroll() {
    list.scrollTop = list.scrollHeight;
  }
  function bubble(m: Msg) {
    const d = document.createElement('div');
    d.className = `b ${m.r}`;
    d.textContent = m.t;
    list.appendChild(d);
    scroll();
  }
  function renderExtras() {
    quick.innerHTML = '';
    cta.innerHTML = '';
    if (!saved) return;
    for (const o of saved.options || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = o;
      b.addEventListener('click', () => submit(o));
      quick.appendChild(b);
    }
    if (saved.booking?.url) {
      const a = document.createElement('a');
      a.className = 'bk';
      a.href = saved.booking.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = saved.booking.label;
      cta.appendChild(a);
    }
    if (saved.call) {
      const a = document.createElement('a');
      a.className = 'cl';
      a.href = `tel:${saved.call.replace(/[^0-9+]/g, '')}`;
      a.textContent = `Call ${saved.call}`;
      cta.appendChild(a);
    }
    scroll();
  }
  function typing(on: boolean) {
    const ex = list.querySelector('.typ');
    if (on && !ex) {
      const t = document.createElement('div');
      t.className = 'typ';
      t.setAttribute('aria-label', 'Assistant is typing');
      t.innerHTML = '<i></i><i></i><i></i>';
      list.appendChild(t);
      scroll();
    } else if (!on && ex) ex.remove();
  }
  async function post(path: string, body: object) {
    const r = await fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' });
    const j: any = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, j };
  }
  let ready: Promise<void> | null = null;
  function start(): Promise<void> {
    if (!started || !ready) ready = doStart();
    return ready;
  }
  async function doStart() {
    if (started) return;
    started = true;
    if (saved?.cid) {
      applyCfg(saved.cfg);
      saved.msgs.forEach(bubble);
      renderExtras();
      return;
    }
    typing(true);
    try {
      const { ok, j } = await post('/v1/chat/start', { tenant, page: location.href.slice(0, 300) });
      typing(false);
      if (!ok) throw new Error(j.error || 'unavailable');
      saved = { cid: j.conversationId, token: j.token, cfg: j.config, msgs: [{ r: 'a', t: j.greeting }], options: j.options || [], booking: null, call: null };
      applyCfg(j.config);
      bubble(saved.msgs[0]);
      renderExtras();
      persist();
    } catch {
      typing(false);
      started = false;
      bubble({ r: 'a', t: 'Sorry, chat is unavailable right now. Please try again in a moment.' });
    }
  }
  async function submit(text: string) {
    const t = text.trim();
    if (!t || busy || !saved) return;
    busy = true;
    send.disabled = true;
    const m: Msg = { r: 'u', t };
    saved.msgs.push(m);
    bubble(m);
    quick.innerHTML = '';
    input.value = '';
    autosize();
    typing(true);
    const t0 = Date.now();
    try {
      const { ok, status, j } = await post('/v1/chat/message', { tenant, conversationId: saved.cid, token: saved.token, message: t, hp: hp.value || undefined });
      const wait = reduce ? 0 : Math.max(0, 450 - (Date.now() - t0));
      await new Promise((r) => setTimeout(r, wait));
      typing(false);
      if (status === 401) {
        sessionStorage.removeItem(KEY);
        saved = null;
        started = false;
        list.innerHTML = '';
        bubble({ r: 'a', t: j.error || 'Session expired.' });
        await start();
        return;
      }
      const reply = ok ? j.reply : j.error || 'Sorry, something went wrong. Please try again.';
      const am: Msg = { r: 'a', t: reply };
      saved.msgs.push(am);
      bubble(am);
      if (ok) {
        saved.options = j.options || [];
        saved.booking = j.booking || saved.booking;
        saved.call = j.call || saved.call;
      }
      renderExtras();
      persist();
    } catch {
      typing(false);
      bubble({ r: 'a', t: 'Connection problem. Please try again.' });
    } finally {
      busy = false;
      send.disabled = false;
      if (matchMedia('(pointer:fine)').matches) input.focus();
    }
  }
  function autosize() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 110)}px`;
  }
  function open() {
    win.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    if (matchMedia('(max-width:520px)').matches) launcher.hidden = true;
    start();
    setTimeout(() => input.focus(), 60);
  }
  function close() {
    win.hidden = true;
    launcher.hidden = false;
    launcher.setAttribute('aria-expanded', 'false');
    launcher.focus();
  }
  launcher.addEventListener('click', () => (win.hidden ? open() : close()));
  $<HTMLButtonElement>('.x').addEventListener('click', close);
  win.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Escape') close();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit(input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit(input.value);
    }
  });
  input.addEventListener('input', autosize);

  if (saved?.cfg) applyCfg(saved.cfg);
  (document.body || document.documentElement).appendChild(host);
  /** Opens the chat and sends a message as the visitor (used by "Try asking" buttons). */
  async function ask(text: string) {
    open();
    await start();
    while (busy) await new Promise((r) => setTimeout(r, 100));
    await submit(String(text).slice(0, 600));
  }
  (window as any).BuildABot = { open, close, ask };
  if (script.dataset.open === 'true') open();
})();
