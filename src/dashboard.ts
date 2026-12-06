/** Password-protected owner dashboard: leads, transcripts, status, CSV export. Mobile-first, no JS required. */
import type { TenantConfig } from './config';
import type { Env } from './env';
import { esc } from './notify/templates';
import { SEC_HEADERS } from './http';
import { ipHash, signToken, verifyPassword, verifyToken } from './security';
import { getTenant, hit, transcript } from './store';

const STATUSES = ['new', 'contacted', 'booked', 'closed', 'spam'] as const;
const SESSION_HOURS = 12;

const html = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...SEC_HEADERS,
      ...extra,
    },
  });

function page(cfg: TenantConfig, title: string, body: string, nav = '') {
  const p = esc(cfg.brand.primary);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
:root{--p:${p}}*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f4f4f5;color:#18181b}
header{position:sticky;top:0;z-index:2;background:var(--p);color:#fff;padding:12px 16px;display:flex;gap:10px;align-items:center;justify-content:space-between}
header b{font-size:16px}header a,header button{color:#fff;font:inherit;font-size:14px;background:rgba(255,255,255,.16);border:0;border-radius:8px;padding:6px 10px;text-decoration:none;cursor:pointer}
main{max-width:760px;margin:0 auto;padding:12px}.card{background:#fff;border-radius:14px;padding:14px 16px;margin:0 0 10px;border:1px solid #e4e4e7}
a.card{display:block;color:inherit;text-decoration:none}a.card:focus-visible,a.card:hover{border-color:var(--p)}
.row{display:flex;justify-content:space-between;gap:8px;align-items:baseline}.muted{color:#71717a;font-size:13px}
.pill{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:600;background:#f4f4f5;color:#3f3f46;margin-right:4px}
.s-new{background:#dbeafe;color:#1e40af}.s-contacted{background:#fef3c7;color:#92400e}.s-booked{background:#dcfce7;color:#166534}.s-closed{background:#e4e4e7}.s-spam{background:#fee2e2;color:#991b1b}
.t-hot{background:#fee2e2;color:#b91c1c}.t-out{background:#e4e4e7}.t-nurture{background:#e0e7ff;color:#3730a3}
.tabs{display:flex;gap:6px;overflow-x:auto;padding:2px 0 10px}.tabs a{white-space:nowrap;padding:6px 12px;border-radius:999px;background:#fff;border:1px solid #e4e4e7;color:#18181b;text-decoration:none;font-size:14px}.tabs a[aria-current]{background:var(--p);color:#fff;border-color:var(--p)}
.btn{display:inline-block;padding:10px 14px;border-radius:10px;border:1px solid #d4d4d8;background:#fff;color:#18181b;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;margin:4px 6px 4px 0}
.btn.pri{background:var(--p);border-color:var(--p);color:#fff}.btn[aria-pressed=true]{outline:2px solid var(--p)}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0}dt{color:#71717a}dd{margin:0;font-weight:600;word-break:break-word}
.msg{margin:8px 0;padding:9px 12px;border-radius:12px;max-width:88%;white-space:pre-wrap}.msg.user{margin-left:auto;background:var(--p);color:#fff}.msg.assistant{background:#f4f4f5}
input[type=password]{width:100%;font:inherit;font-size:16px;padding:12px;border:1px solid #d4d4d8;border-radius:10px;margin:8px 0 12px}
.empty{text-align:center;color:#71717a;padding:40px 10px}.err{color:#b91c1c}.demo{background:#fef3c7;color:#92400e;padding:8px 12px;border-radius:10px;margin-bottom:10px;font-size:14px}
</style></head><body><header><b>${esc(cfg.business.shortName || cfg.business.name)} · Leads</b>${nav}</header><main>${cfg.demo ? '<p class="demo">Demo business. Leads here come from people trying the live demo.</p>' : ''}${body}</main></body></html>`;
}

function fmt(iso: string, tz: string) {
  try {
    return new Date(iso).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  } catch {
    return iso;
  }
}

const cookieName = (id: string) => `bab_${id.replace(/-/g, '_')}`;

async function session(env: Env, req: Request, id: string): Promise<boolean> {
  const c = req.headers.get('Cookie') || '';
  const m = c.match(new RegExp(`(?:^|;\\s*)${cookieName(id)}=([^;]+)`));
  const tok = await verifyToken<{ d: string; t: string }>(env.SESSION_SECRET, m?.[1]);
  return !!tok && tok.d === 'dash' && tok.t === id;
}

function sameOrigin(req: Request) {
  const o = req.headers.get('Origin');
  return !o || o === new URL(req.url).origin;
}

function csvCell(v: unknown) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function dashboard(env: Env, req: Request, url: URL): Promise<Response> {
  const m = url.pathname.match(/^\/dashboard\/([a-z0-9-]{1,40})(\/.*)?$/);
  if (!m) return new Response('Not found', { status: 404 });
  const id = m[1];
  const sub = m[2] || '/';
  const t = await getTenant(env, id);
  if (!t || !t.pw_hash) return new Response('Not found', { status: 404 });
  const cfg = t.config;
  const base = `/dashboard/${id}`;
  if (req.method === 'POST' && !sameOrigin(req)) return new Response('Forbidden', { status: 403 });

  if (sub === '/login' && req.method === 'POST') {
    const ip = await ipHash(req.headers.get('CF-Connecting-IP') || '', env.SESSION_SECRET);
    if ((await hit(env, `login:${id}:${ip}`, 900)) > 8) return html(page(cfg, 'Sign in', '<div class="card"><p class="err">Too many attempts. Try again in 15 minutes.</p></div>'), 429);
    const form = await req.formData();
    const ok = await verifyPassword(String(form.get('password') || ''), t.pw_hash);
    if (!ok) return loginPage(cfg, base, 'That password didn’t match.');
    const tok = await signToken(env.SESSION_SECRET, { d: 'dash', t: id, exp: Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600 });
    return new Response(null, { status: 303, headers: { Location: base, 'Set-Cookie': `${cookieName(id)}=${tok}; Path=${base}; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}` } });
  }
  if (sub === '/logout' && req.method === 'POST') {
    return new Response(null, { status: 303, headers: { Location: base, 'Set-Cookie': `${cookieName(id)}=; Path=${base}; HttpOnly; Secure; SameSite=Strict; Max-Age=0` } });
  }
  if (!(await session(env, req, id))) return loginPage(cfg, base);

  const nav = `<form method="post" action="${base}/logout" style="margin:0"><button>Sign out</button></form>`;
  if (sub === '/leads.csv') {
    const { results } = await env.DB.prepare('SELECT * FROM leads WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 5000').bind(id).all<any>();
    const qs = cfg.qualifyingQuestions;
    const head = ['created_at', 'status', 'temperature', 'qualified', 'wants_person', 'name', 'phone', 'email', ...qs.map((q) => q.label), 'page', 'id'];
    const lines = results.map((r) => {
      const a = JSON.parse(r.answers || '{}');
      return [r.created_at, r.status, r.temperature, r.qualified ? 'yes' : 'no', r.handoff ? 'yes' : 'no', r.name, r.phone, r.email, ...qs.map((q) => a[q.id] || ''), r.page, r.id].map(csvCell).join(',');
    });
    return new Response([head.map(csvCell).join(','), ...lines].join('\r\n'), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${id}-leads-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store', ...SEC_HEADERS },
    });
  }
  const lm = sub.match(/^\/lead\/([0-9a-f-]{36})(\/status)?$/);
  if (lm) {
    const lead = await env.DB.prepare('SELECT * FROM leads WHERE id = ? AND tenant_id = ?').bind(lm[1], id).first<any>();
    if (!lead) return html(page(cfg, 'Not found', '<div class="card">Lead not found.</div>', nav), 404);
    if (lm[2] && req.method === 'POST') {
      const st = String((await req.formData()).get('status') || '');
      if ((STATUSES as readonly string[]).includes(st)) await env.DB.prepare('UPDATE leads SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?').bind(st, new Date().toISOString(), lead.id, id).run();
      return new Response(null, { status: 303, headers: { Location: `${base}/lead/${lead.id}` } });
    }
    const a = JSON.parse(lead.answers || '{}');
    const tr = await transcript(env, id, lead.conversation_id);
    const { results: mails } = await env.DB.prepare('SELECT kind, status, provider, to_addr, created_at FROM emails WHERE lead_id = ? AND tenant_id = ? ORDER BY created_at').bind(lead.id, id).all<any>();
    const tel = lead.phone ? lead.phone.replace(/[^0-9+]/g, '') : '';
    const body = `<p><a class="btn" href="${base}">← All leads</a></p>
<div class="card"><div class="row"><h2 style="margin:0">${esc(lead.name)}</h2><span><span class="pill s-${esc(lead.status)}">${esc(lead.status)}</span><span class="pill t-${esc(lead.temperature)}">${esc(lead.temperature)}</span></span></div>
<p class="muted">${esc(fmt(lead.created_at, cfg.business.timezone))}${lead.handoff ? ' · asked for a person' : ''}${lead.qualified ? '' : ' · partial'}</p>
<p>${tel ? `<a class="btn pri" href="tel:${esc(tel)}">Call</a><a class="btn" href="sms:${esc(tel)}">Text</a>` : ''}${lead.email ? `<a class="btn${tel ? '' : ' pri'}" href="mailto:${esc(lead.email)}">Email</a>` : ''}</p>
<dl><dt>Phone</dt><dd>${esc(lead.phone || '—')}</dd><dt>Email</dt><dd>${esc(lead.email || '—')}</dd>${cfg.qualifyingQuestions.map((q) => `<dt>${esc(q.label)}</dt><dd>${esc(a[q.id] || '—')}</dd>`).join('')}${lead.page ? `<dt>Page</dt><dd>${esc(lead.page)}</dd>` : ''}</dl></div>
<div class="card"><b>Status</b><form method="post" action="${base}/lead/${lead.id}/status">${STATUSES.map((s) => `<button class="btn" name="status" value="${s}" aria-pressed="${lead.status === s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</form></div>
<div class="card"><b>Conversation</b>${tr.map((x) => `<div class="msg ${x.role === 'user' ? 'user' : 'assistant'}">${esc(x.content)}</div>`).join('')}</div>
<div class="card"><b>Emails</b>${mails.length ? mails.map((e) => `<p class="muted">${esc(e.kind === 'owner_alert' ? 'Owner alert' : 'Follow-up to lead')} → ${esc(e.to_addr)}: <b>${esc(e.status)}</b>${e.provider && e.provider !== 'none' ? ` via ${esc(e.provider)}` : ''}</p>`).join('') : '<p class="muted">None yet.</p>'}${lead.notify_log ? `<p class="muted">${esc(lead.notify_log)}</p>` : ''}</div>`;
    return html(page(cfg, `${lead.name} · Lead`, body, nav));
  }
  if (sub !== '/') return html(page(cfg, 'Not found', '<div class="card">Not found.</div>', nav), 404);

  const filter = url.searchParams.get('status') || 'all';
  const where = (STATUSES as readonly string[]).includes(filter) ? 'AND status = ?' : '';
  const stmt = env.DB.prepare(`SELECT id, created_at, name, phone, email, answers, status, temperature, qualified, handoff, is_test FROM leads WHERE tenant_id = ? ${where} ORDER BY created_at DESC LIMIT 500`);
  const { results } = await (where ? stmt.bind(id, filter) : stmt.bind(id)).all<any>();
  const { results: counts } = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM leads WHERE tenant_id = ? GROUP BY status').bind(id).all<any>();
  const total = counts.reduce((s: number, c: any) => s + c.n, 0);
  const n = (s: string) => counts.find((c: any) => c.status === s)?.n || 0;
  const tabs = `<nav class="tabs" aria-label="Filter by status"><a href="${base}"${filter === 'all' ? ' aria-current="page"' : ''}>All ${total}</a>${STATUSES.map((s) => `<a href="${base}?status=${s}"${filter === s ? ' aria-current="page"' : ''}>${s[0].toUpperCase() + s.slice(1)} ${n(s)}</a>`).join('')}</nav>`;
  const first = cfg.qualifyingQuestions[0];
  const cards = results
    .map((r) => {
      const a = JSON.parse(r.answers || '{}');
      const detail = cfg.qualifyingQuestions.map((q) => a[q.id]).filter(Boolean).slice(0, 3).join(' · ');
      return `<a class="card" href="${base}/lead/${r.id}"><div class="row"><b>${esc(r.name)}</b><span class="muted">${esc(fmt(r.created_at, cfg.business.timezone))}</span></div>
<div><span class="pill s-${esc(r.status)}">${esc(r.status)}</span><span class="pill t-${esc(r.temperature)}">${esc(r.temperature)}</span>${r.handoff ? '<span class="pill">wants a person</span>' : ''}${r.qualified ? '' : '<span class="pill">partial</span>'}${r.is_test ? '<span class="pill">test</span>' : ''}</div>
<div class="muted">${esc(r.phone || r.email || '')}${detail ? ` · ${esc(detail)}` : first ? '' : ''}</div></a>`;
    })
    .join('');
  const body = `${tabs}<p><a class="btn" href="${base}/leads.csv">Download CSV</a></p>${cards || '<div class="card empty">No leads here yet. New chats that share contact details show up instantly.</div>'}`;
  return html(page(cfg, `Leads (${total})`, body, nav));
}

function loginPage(cfg: TenantConfig, base: string, error = '') {
  return html(
    page(
      cfg,
      'Sign in',
      `<div class="card" style="max-width:420px;margin:30px auto"><h2 style="margin-top:0">Sign in</h2><form method="post" action="${base}/login"><label for="pw">Dashboard password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<button class="btn pri" style="width:100%">Sign in</button></form></div>`,
    ),
    error ? 401 : 200,
  );
}
