#!/usr/bin/env node
/**
 * Outbox fallback: when no email provider is configured (EMAIL_PROVIDER=none) or a send failed,
 * alerts wait in D1. This lets an operator (or an assistant with Gmail access) deliver them by hand.
 *
 *   node scripts/outbox.mjs list            # JSON of queued/failed emails (to, subject, text, html)
 *   node scripts/outbox.mjs sent <id>       # mark one as delivered
 *   node scripts/outbox.mjs discard <id>    # drop one
 */
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const f = join(homedir(), '.config', 'data-keys', 'bab-engine.env');
if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
const { BAB_URL, BAB_ADMIN_TOKEN } = process.env;
if (!BAB_URL || !BAB_ADMIN_TOKEN) { console.error('Set BAB_URL and BAB_ADMIN_TOKEN'); process.exit(2); }
const [cmd, id] = process.argv.slice(2);
const h = { Authorization: `Bearer ${BAB_ADMIN_TOKEN}` };
if (cmd === 'list') {
  const r = await fetch(`${BAB_URL}/admin/outbox`, { headers: h });
  console.log(JSON.stringify(await r.json(), null, 2));
} else if ((cmd === 'sent' || cmd === 'discard') && id) {
  const r = await fetch(`${BAB_URL}/admin/outbox/${id}/${cmd}`, { method: 'POST', headers: h });
  console.log(r.status, await r.text());
} else {
  console.error('Usage: outbox.mjs list | sent <id> | discard <id>');
  process.exit(2);
}
