#!/usr/bin/env node
/**
 * Set up or update a client in one command.
 *
 *   npm run client -- tenants/acme.json              # validate + upload (keeps existing password)
 *   npm run client -- tenants/acme.json --new-password   # also (re)generate the dashboard password
 *   npm run client -- tenants/acme.json --check      # validate only, no network
 *   npm run client -- --test-email acme              # send a test owner alert through the email provider
 *
 * Needs BAB_URL and BAB_ADMIN_TOKEN (env vars, or ~/.config/data-keys/bab-engine.env).
 * Generated passwords are written to ~/.config/data-keys/bab-<id>.password (mode 600), never printed
 * unless --show-password is passed.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const keyDir = join(homedir(), '.config', 'data-keys');

function loadEnv() {
  const f = join(keyDir, 'bab-engine.env');
  if (existsSync(f)) for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
  const url = process.env.BAB_URL, token = process.env.BAB_ADMIN_TOKEN;
  if (!url || !token) { console.error('Set BAB_URL and BAB_ADMIN_TOKEN (or create ~/.config/data-keys/bab-engine.env).'); process.exit(2); }
  return { url: url.replace(/\/$/, ''), token };
}

async function call(method, path, body) {
  const { url, token } = loadEnv();
  const r = await fetch(url + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j, url };
}

async function main() {
  if (flag('--test-email')) {
    const id = args[args.indexOf('--test-email') + 1];
    const r = await call('POST', `/admin/tenants/${id}/test-email`);
    console.log(r.j);
    process.exit(r.ok && r.j.status === 'sent' ? 0 : 1);
  }
  const file = args.find((a) => a.endsWith('.json'));
  if (!file) { console.error('Usage: npm run client -- tenants/<client>.json [--new-password] [--check]'); process.exit(2); }
  const cfg = JSON.parse(readFileSync(file, 'utf8'));
  // Validate with the exact same code the Worker uses.
  const { validateConfig } = await import('../dist/config.mjs').catch(() => ({}));
  if (validateConfig) {
    const errs = validateConfig(cfg);
    if (errs.length) { console.error(`✗ ${file} has ${errs.length} problem(s):`); for (const e of errs) console.error(`  - ${e.path}: ${e.message}`); process.exit(1); }
    console.log(`✓ ${file} is valid`);
  }
  if (flag('--check')) return;
  let ownerPassword;
  const pwFile = join(keyDir, `bab-${cfg.id}.password`);
  if (flag('--new-password') || !existsSync(pwFile)) {
    ownerPassword = randomBytes(15).toString('base64url');
    mkdirSync(keyDir, { recursive: true });
    writeFileSync(pwFile, ownerPassword + '\n', { mode: 0o600 });
  }
  const r = await call('PUT', `/admin/tenants/${cfg.id}`, { config: cfg, ownerPassword });
  if (!r.ok) { console.error(`✗ upload failed (${r.status})`, JSON.stringify(r.j, null, 2)); process.exit(1); }
  console.log(`✓ ${cfg.business.name} is live (${cfg.id}).`);
  console.log(`\nPaste this just before </body> on ${cfg.allowedOrigins.join(' and ')}:\n`);
  console.log(`  <script src="${r.url}/widget.js" data-tenant="${cfg.id}" async></script>\n`);
  console.log(`Owner dashboard: ${r.url}/dashboard/${cfg.id}`);
  console.log(`Dashboard password: ${ownerPassword ? (flag('--show-password') ? ownerPassword : `saved to ${pwFile}`) : 'unchanged'}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
