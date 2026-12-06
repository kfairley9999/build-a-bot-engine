/**
 * Build-A-Bot engine: multi-tenant AI lead assistant on Cloudflare Workers + D1 + Workers AI.
 *   GET  /widget.js                 embeddable chat widget
 *   POST /v1/chat/start             start a conversation (CORS: tenant's allowedOrigins)
 *   POST /v1/chat/message           send a visitor message
 *   GET  /dashboard/:tenant         owner dashboard (password)
 *   *    /admin/...                 operator API (Bearer ADMIN_TOKEN)
 */
import { admin } from './admin';
import { chatMessage, preflight, startChat } from './api';
import { scheduled } from './cron';
import { dashboard } from './dashboard';
import type { Env } from './env';
import { json, SEC_HEADERS } from './http';
// Bundled at build time by esbuild (text loader).
import WIDGET_JS from '../dist/widget.js';

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p === '/widget.js' && (req.method === 'GET' || req.method === 'HEAD'))
        return new Response(WIDGET_JS as unknown as string, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*', ...SEC_HEADERS } });
      if (p.startsWith('/v1/')) {
        if (req.method === 'OPTIONS') return preflight(env, req);
        if (req.method !== 'POST') return json({ error: 'method' }, 405);
        if (p === '/v1/chat/start') return await startChat(env, req);
        if (p === '/v1/chat/message') return await chatMessage(env, req, ctx);
        return json({ error: 'not found' }, 404);
      }
      if (p.startsWith('/dashboard/')) return await dashboard(env, req, url);
      if (p.startsWith('/admin/')) return await admin(env, req, url);
      if (p === '/health') return json({ ok: true, service: 'bab-engine' });
      if (p === '/' || p === '') return new Response('Build-A-Bot engine. Source: https://github.com/kfairley9999/build-a-bot-engine', { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...SEC_HEADERS } });
      return new Response('Not found', { status: 404 });
    } catch (e) {
      console.error('unhandled', p, e);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  },
  async scheduled(_ev: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(scheduled(env));
  },
} satisfies ExportedHandler<Env>;
