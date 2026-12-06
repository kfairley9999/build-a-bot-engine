# Email delivery

The Worker never loses an email: each one is saved to the `emails` table, then sent by the provider in `vars.EMAIL_PROVIDER`.

## Option A: Gmail relay (free, recommended to start)
Sends from a Gmail or Google Workspace account (e.g. the owner's or Kevin's business Gmail). Limits: about 100 recipients/day on Gmail, 1,500 on Workspace.
1. Follow the steps at the top of [`integrations/gmail-relay.gs`](../integrations/gmail-relay.gs).
2. `npx wrangler secret put GAS_RELAY_URL` and `npx wrangler secret put GAS_RELAY_SECRET`
3. Set `"EMAIL_PROVIDER": "gas"` in `wrangler.jsonc`, then `npm run deploy`.
4. `npm run client -- --test-email <tenant>`

## Option B: Resend (free tier)
1. Create a Resend account and verify a sending domain (adds DNS records).
2. `npx wrangler secret put RESEND_API_KEY`. Set `EMAIL_PROVIDER=resend` and `EMAIL_FROM=leads@yourdomain.com`.

## Option C: Cloudflare Email Service
Requires the sending domain to use Cloudflare DNS. On Workers Free it can only send to verified destination addresses (fine for owner alerts). Lead follow-ups need Workers Paid ($5/mo, 3,000 emails included).
Add `"send_email": [{ "name": "EMAIL" }]` to `wrangler.jsonc` and set `EMAIL_PROVIDER=cloudflare`, `EMAIL_FROM=leads@yourdomain.com`.

## Option D: outbox only (`none`)
Emails stay `queued` and appear on each lead's dashboard page. An operator or assistant can deliver them by hand:
```bash
node scripts/outbox.mjs list          # to / subject / text / html of each pending email
node scripts/outbox.mjs sent <id>     # after sending it from Gmail
```
Owner pings via webhook (Slack/Discord) or ntfy push work without any email provider.
