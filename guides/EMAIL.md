# Email delivery

The Worker never loses an email: each one is saved to the `emails` table, then sent by the provider in `vars.EMAIL_PROVIDER`. Replies go to the tenant's owner (or the business email) via `replyTo`, not to the shared sending address.

**Current:** the Gmail Apps Script relay (`apps_script`, alias `gas`). Mail is sent as the authorized Gmail account. **Fallback (kept in code, not active):** Brevo transactional API.

## Option A: Gmail Apps Script relay (current)

The Worker POSTs JSON `{secret, to, subject, text, html, name, replyTo}` to a Google Apps Script web app (`integrations/gmail-relay.gs`) that sends mail with `MailApp` as the authorized Gmail account. The script rejects the request unless Script Property `RELAY_SECRET` (24+ characters) matches `body.secret`. Success returns `{ok:true, remaining}` (remaining daily Gmail quota, about 100 recipients/day on free Gmail). Apps Script web apps respond with a 302 to `script.googleusercontent.com`; the Worker follows that as a GET to read the JSON.

Worker secrets: `GAS_RELAY_URL` (the `/exec` web app URL) and `GAS_RELAY_SECRET` (same value as `RELAY_SECRET`). Set `EMAIL_PROVIDER` to `apps_script` (or the alias `gas`) in `wrangler.jsonc`.

```bash
npx wrangler secret put GAS_RELAY_URL
npx wrangler secret put GAS_RELAY_SECRET   # paste the secret; never print it or commit it
# EMAIL_PROVIDER is already "apps_script" in wrangler.jsonc
npm run deploy
npm run client -- --test-email sunline-turf    # owner (or the test inbox) should receive a test alert
```

The relay secret lives only in `~/.config/data-keys/bab-gas-relay.secret` (mode 600) and the Worker secret. Do not put it in chat, email, or the repo.

## Option A2: Brevo transactional API (fallback, kept in code)

Free plan: 300 emails/day, no credit card, no time limit. Transactional REST API is included. Sending uses **one verified sender address** (`EMAIL_FROM`); Brevo emails a confirmation code/link to that inbox. No domain DNS records are required to start.

We send as `kfairley9999-8h3zwh@mail.grokbot.com` (the agent inbox). Owner alerts and lead follow-ups set `replyTo` to the business owner's email, so replies go to the client, not the agent inbox.

### After a key exists (operator, not Kevin)

```bash
npx wrangler secret put BREVO_API_KEY          # paste the key; never print it or commit it
# EMAIL_FROM is already set in wrangler.jsonc
# Then set "EMAIL_PROVIDER": "brevo" in wrangler.jsonc and:
npm run deploy
npm run client -- --test-email sunline-turf    # owner (or the test inbox) should receive a test alert
```

Store a copy of the key only in `~/.config/data-keys/bab-engine.env` as `BREVO_API_KEY=...` (mode 600). Do not put it in chat, email, or the repo.

Signup, sender verification, API key creation, and IP-allowlist steps for a browser agent are in the sitrep that added this provider (and summarized below).

### Browser-agent setup (no Kevin action)

1. Open **https://app.brevo.com/account/register** (or https://www.brevo.com → **Sign Up Free**).
2. Sign up with **email** `kfairley9999-8h3zwh@mail.grokbot.com`. Create a strong password and store it only in `~/.config/data-keys/` (never in chat). No credit card. Prefer email+password; do not use Google/Apple sign-in (that would require Kevin's Google 2-step).
3. Confirm the account from the verification email in that inbox (a teammate can read it and open the link).
4. Complete the profile if asked: first name **Kevin**, last name **Fairley**, company **Build-A-Bot**, website **https://kfairley9999.github.io/build-a-bot/**, country **United States**. Choose the **Free** plan. Skip any paid upgrade, SMS add-on, or card prompt.
5. **If Brevo demands a phone/SMS code, stop and report.** Do not text Kevin. Some new accounts are asked; it is not always required.
6. Add the sender: **Settings → Senders, Domains & IPs → Senders → Add a sender**.
   - From name: `Build-A-Bot`
   - From email: `kfairley9999-8h3zwh@mail.grokbot.com`
   - Save. A 6-digit code (or confirm link) is emailed to that inbox; enter it and click **Verify sender**. Do **not** add or authenticate a domain (no DNS).
7. Create the API key: **Settings → SMTP & API → API Keys & MCP → Generate API key**.
   - If it asks for an identity code, use the email OTP sent to the same inbox (not SMS, if you can choose).
   - Name: `bab-engine`
   - Expiry: **no expiration**
   - Access: **Restricted**, with **Transactional emails = Read/write** (or **All** on that resource). Do not create an MCP key.
   - Copy the key (shown once). Save it only to `~/.config/data-keys/bab-engine.env` as `BREVO_API_KEY`. Then `wrangler secret put BREVO_API_KEY`.
8. **IP allowlist (required for Cloudflare Workers):** go to **Settings → Security → Authorized IPs**. Under **Blocking unauthorized IP addresses**, make sure blocking is **Deactivated** for API keys (and SMTP). Cloudflare Worker egress IPs change, so an allowlist will silently block sends. Do not authorize a single IP and do not turn blocking on. (Brevo may auto-activate blocking after 30 days with no new IPs — leave a reminder to keep it off, or traffic from new Worker IPs will fail.)
9. Do not enable 2FA on this account (Kevin cannot complete SMS/app prompts).
10. Hand back so `EMAIL_PROVIDER` can be switched to `brevo` and a test email sent.

### Deliverability note

`mail.grokbot.com` has `v=DMARC1; p=reject`. Single-sender mail is not DKIM-aligned with that domain, so some inboxes (especially Gmail/Yahoo) may reject or spam the first messages. If a test send is accepted by Brevo but never arrives, the next step is to authenticate a domain we control (for example after `botsdontsleep.com` mail is settled) — that *does* need DNS, and is a separate task.

SMTP2GO was not used because it **refuses** single-sender verification when the domain has DMARC, which this inbox does.

## Option B: outbox only (`none`)

Emails stay `queued` and appear on each lead's dashboard page. An operator or assistant can deliver them by hand:

```bash
node scripts/outbox.mjs list          # to / subject / text / html of each pending email
node scripts/outbox.mjs sent <id>     # after sending it from Gmail
```

Owner pings via webhook (Slack/Discord) or ntfy push work without any email provider.

## Option C: Resend (free tier, needs DNS)

1. Create a Resend account and verify a sending domain (adds DNS records).
2. `npx wrangler secret put RESEND_API_KEY`. Set `EMAIL_PROVIDER=resend` and `EMAIL_FROM` to an address on that domain.

## Option D: Cloudflare Email Service

Requires the sending domain to use Cloudflare DNS. On Workers Free it can only send to verified destination addresses (fine for owner alerts). Lead follow-ups need Workers Paid ($5/mo, 3,000 emails included).
Add `"send_email": [{ "name": "EMAIL" }]` to `wrangler.jsonc` and set `EMAIL_PROVIDER=cloudflare`, `EMAIL_FROM=leads@yourdomain.com`.

## Fallback notes

Brevo support remains in `src/notify/email.ts`. To switch later, set `BREVO_API_KEY` as a Worker secret, change `EMAIL_PROVIDER` to `brevo`, and deploy. Do not pursue a new Brevo signup unless the Gmail relay fails.
