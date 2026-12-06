/** Public chat API used by the widget. CORS is locked to each tenant's allowedOrigins. */
import { publicConfig } from './config';
import { runTurn } from './engine';
import { temperature, type ConvState } from './flow';
import type { Env } from './env';
import { corsHeaders, json, originAllowed, readJson } from './http';
import { callModel, DEFAULT_MODELS } from './llm';
import { baseUrl, notifyLead } from './notify';
import { ipHash, signToken, verifyToken } from './security';
import { addMessageStmt, aiTurn, createConversation, getConversation, getTenant, hit, history, saveConversationStmt, upsertLeadStmt } from './store';

const LIMITS = { startsPerHour: 20, msgsPer10Min: 40, msgsPerDay: 300, defaultMaxTurns: 40, defaultDailyAi: 400 };

async function tenantFor(env: Env, req: Request, body: any) {
  const origin = req.headers.get('Origin') || '';
  const t = typeof body?.tenant === 'string' ? await getTenant(env, body.tenant) : null;
  // Same response for unknown tenant and disallowed origin, so tenants cannot be enumerated.
  if (!t || !t.active || !originAllowed(origin, t.config.allowedOrigins, env.DEV_ALLOW_LOCALHOST === '1')) return { t: null, origin, cors: {} as Record<string, string> };
  return { t, origin, cors: corsHeaders(origin) };
}

export async function preflight(env: Env, req: Request): Promise<Response> {
  // We cannot know the tenant on preflight (no body). Reflect the origin only if ANY active tenant allows it.
  const origin = req.headers.get('Origin') || '';
  const r = await env.DB.prepare("SELECT 1 FROM tenants WHERE active = 1 AND EXISTS (SELECT 1 FROM json_each(json_extract(config, '$.allowedOrigins')) WHERE value = ?) LIMIT 1").bind(origin).first();
  const dev = env.DEV_ALLOW_LOCALHOST === '1' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return new Response(null, { status: 204, headers: r || dev ? corsHeaders(origin) : { Vary: 'Origin' } });
}

export async function startChat(env: Env, req: Request): Promise<Response> {
  let body: any;
  try {
    body = await readJson(req);
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const { t, cors } = await tenantFor(env, req, body);
  if (!t) return json({ error: 'forbidden' }, 403);
  const ip = await ipHash(req.headers.get('CF-Connecting-IP') || '', env.SESSION_SECRET);
  if ((await hit(env, `start:${t.id}:${ip}`, 3600)) > LIMITS.startsPerHour) return json({ error: 'Too many chats from this network. Please try again later.' }, 429, cors);
  const page = String(body.page || '').slice(0, 300);
  const conv = await createConversation(env, t.config, { ip_hash: ip, page, ua: (req.headers.get('User-Agent') || '').slice(0, 300) });
  const token = await signToken(env.SESSION_SECRET, { t: t.id, c: conv.id, exp: Math.floor(Date.now() / 1000) + 86400 });
  const first = conv.state.pending.kind === 'question' ? t.config.qualifyingQuestions.find((q) => q.id === (conv.state.pending as any).id) : null;
  const greeting = t.config.assistant.greeting;
  await addMessageStmt(env, t.id, conv.id, 'assistant', greeting).run();
  return json({ conversationId: conv.id, token, config: publicConfig(t.config), greeting, options: first?.options?.map((o) => o.label) || [] }, 200, cors);
}

export async function chatMessage(env: Env, req: Request, ctx: ExecutionContext): Promise<Response> {
  let body: any;
  try {
    body = await readJson(req);
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const { t, cors } = await tenantFor(env, req, body);
  if (!t) return json({ error: 'forbidden' }, 403);
  const tok = await verifyToken<{ t: string; c: string }>(env.SESSION_SECRET, body.token);
  if (!tok || tok.t !== t.id || tok.c !== body.conversationId) return json({ error: 'Session expired. Please refresh to start a new chat.' }, 401, cors);
  if (body.hp) return json({ reply: 'Thanks!' }, 200, cors); // honeypot: silently ignore bots
  const ip = await ipHash(req.headers.get('CF-Connecting-IP') || '', env.SESSION_SECRET);
  if ((await hit(env, `msg10:${t.id}:${ip}`, 600)) > LIMITS.msgsPer10Min || (await hit(env, `msgday:${ip}`, 86400)) > LIMITS.msgsPerDay)
    return json({ error: 'You’re sending messages too quickly. Please wait a minute.' }, 429, cors);
  const conv = await getConversation(env, t.id, tok.c);
  if (!conv) return json({ error: 'Session expired. Please refresh to start a new chat.' }, 401, cors);
  const cfg = t.config;
  const maxTurns = cfg.limits?.maxTurnsPerConversation ?? LIMITS.defaultMaxTurns;
  if (conv.state.turns >= maxTurns) {
    return json({ reply: `Thanks for chatting! To keep going, please ${cfg.business.phone ? `call ${cfg.business.phone}` : cfg.business.email ? `email ${cfg.business.email}` : cfg.booking.url ? `use the "${cfg.booking.label}" button on our website` : 'contact us through our website'} and ${cfg.assistant.humanTitle} will help you directly.`, done: true, call: cfg.business.phone || null }, 200, cors);
  }
  if (typeof body.message !== 'string' || !body.message.trim()) return json({ error: 'empty message' }, 400, cors);

  const hist = await history(env, t.id, conv.id);
  const dailyCap = cfg.limits?.dailyAiTurns ?? LIMITS.defaultDailyAi;
  const models = (env.AI_MODELS || DEFAULT_MODELS.join(',')).split(',').map((m) => m.trim()).filter(Boolean);
  const useModel = !!env.AI && (await aiTurn(env, t.id)) <= dailyCap;
  const out = await runTurn({ cfg, state: conv.state, history: hist, message: body.message, model: useModel ? (sys, h) => callModel(env.AI, models, sys, h) : null });

  const s: ConvState = out.state;
  let leadId = conv.lead_id;
  const stmts = [
    addMessageStmt(env, t.id, conv.id, 'user', out.visitorText, { flagged: out.flagged || undefined }),
    addMessageStmt(env, t.id, conv.id, 'assistant', out.reply, { source: out.source, model: out.modelName, guard: out.guardReasons.length ? out.guardReasons : undefined }),
  ];
  const temp = temperature(s, cfg);
  if (s.name && (s.email || s.phone)) {
    leadId = leadId || crypto.randomUUID();
    const isTest = /\btest\b/i.test(`${s.name} ${s.email || ''}`);
    stmts.push(upsertLeadStmt(env, t.id, conv.id, leadId, s, temp, conv.page, isTest));
  }
  stmts.push(saveConversationStmt(env, t.id, conv.id, s, leadId));
  await env.DB.batch(stmts);

  // Notify the moment a lead qualifies, or when someone with contact details asks for a person.
  const notifyNow = leadId && (out.justQualified || (out.handoff && !conv.state.handoff && s.name && (s.email || s.phone)));
  if (notifyNow) {
    const already = await env.DB.prepare('SELECT owner_notified_at FROM leads WHERE id = ? AND tenant_id = ?').bind(leadId, t.id).first<{ owner_notified_at: string | null }>();
    if (!already?.owner_notified_at || out.justQualified) ctx.waitUntil(notifyLead(env, cfg, baseUrl(env, req), leadId!, conv.id, s, temp, { followUp: out.justQualified }).catch((e) => console.error('notify failed', e)));
  }
  return json({ reply: out.reply, options: out.options || [], booking: out.booking, call: out.call, qualified: s.qualified, done: s.pending.kind === 'done' }, 200, cors);
}
