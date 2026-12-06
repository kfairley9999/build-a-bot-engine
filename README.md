# Build-A-Bot Engine

**An AI lead assistant for small service businesses.** One `<script>` tag adds a chat assistant to a business's website. It answers questions from that business's own facts, asks the owner's qualifying questions, collects name and phone or email, offers the owner's booking link, and alerts the owner with the full transcript. Owners see every lead on a private, phone-friendly dashboard.

**Live demo (fictional business, real AI):** https://kfairley9999.github.io/build-a-bot-engine/
**API / widget host:** https://bab-engine.kfairley9999.workers.dev

<img src="docs/img/widget-phone.png" alt="The widget on a phone answering a pricing and pet-safety question from the business's facts" width="300" align="right">

Built by [Kevin Fairley](https://github.com/kfairley9999) for the [Build-A-Bot](https://kfairley9999.github.io/build-a-bot/) done-with-you service.

---

## What it does

| | |
|---|---|
| **Embeddable widget** | One script tag, ~11 KB, Shadow DOM (the host site's CSS can't break it), mobile full-screen, keyboard and screen-reader accessible, reduced-motion aware, tap-to-answer chips. |
| **Grounded answers** | The model sees only the business's config (services, area, hours, FAQ, pricing notes). Replies are checked against those facts before they're shown. |
| **Qualification** | A deterministic state machine asks the configured questions in order, then name, then phone or email. Answers are scored hot / warm / nurture / out. |
| **Booking** | Once qualified, a button opens the owner's Calendly, Cal.com or Google Calendar appointment page (name and email prefilled where supported). |
| **Owner alerts** | Email with transcript and a one-tap call button, plus optional Slack/Discord/Zapier webhook and free ntfy.sh phone push. Partial leads (contact given, chat abandoned) are alerted after 10 minutes. |
| **Lead follow-up** | One confirmation email to the lead with the booking link. No marketing sequences. |
| **Dashboard** | Password-protected per business: lead list with status filters (new / contacted / booked / closed / spam), transcripts, email delivery status, CSV export. |
| **Multi-tenant** | Many businesses on one deployment, each with its own config, allowed origins, password and data. |

## Architecture

```
 client website                     Cloudflare Worker (TypeScript)                       
 ─────────────                      ──────────────────────────────                        
 <script src=".../widget.js"  ──►  /v1/chat/start, /v1/chat/message                     
   data-tenant="acme">              │ CORS: tenant.allowedOrigins only                    
                                    │ rate limits (D1 fixed windows), honeypot            
                                    ▼                                                     
                              sanitize ─► deterministic extraction (email, phone, options)
                                    ─► Workers AI (JSON mode, 9s timeout, model fallback) 
                                    ─► output guardrails ─► deterministic next step       
                                    │                                                     
                                    ├─► D1: tenants, conversations, messages, leads, emails
                                    └─► notify: email provider │ webhook │ ntfy │ (SMS hook)
 owner phone  ◄──────────────────── /dashboard/:tenant (PBKDF2 password, signed cookie)   
 operator     ──── Bearer token ──► /admin/tenants/:id  (scripts/new-client.mjs)          
```

**Why the model doesn't run the conversation:** the language model only *phrases* replies and answers questions. Code decides what to ask next, which answers are valid, when a lead is qualified, and how hot it is. If the model is slow, over budget, or fails a guardrail, the assistant still works using FAQ matching and the scripted questions. That makes it predictable for a business owner and cheap to run on the free tier.

### Safety and honesty controls

- **Facts only.** Business facts are fenced in the system prompt; visitor text is fenced as data.
- **Output guardrails** (`src/guard.ts`): any dollar amount not stated in the config, and claim words (guarantee, warranty, licensed, discount, financing, "free", and so on) that the config doesn't support, cause the reply to be replaced with a safe fact-based answer. Foreign links, emails and phone numbers are stripped. A reply that echoes its instructions is blocked, and so is any phrase on the owner's do-not-say list.
- **Prompt injection.** Typical injection patterns never reach the model; the visitor gets a polite on-topic redirect. Model "extractions" are re-validated by code (an email must literally appear in the visitor's message; an answer must be one of the configured options).
- **Input hygiene.** Strips control, zero-width, bidi and tag characters, NFKC-normalizes the text, and caps messages at 600 characters and requests at 8 KB.
- **Isolation.** Every SQL statement filters by `tenant_id`. Chat tokens are HMAC-signed to (tenant, conversation). CORS reflects only the tenant's exact origins, and unknown tenants return the same response as blocked origins.
- **Abuse limits.** Per-IP chat starts (20/hour) and messages (40 per 10 minutes, 300/day), at most 40 turns per conversation, and a daily AI-turn budget per tenant, after which the assistant falls back to deterministic replies. IPs are stored only as HMAC hashes.
- **Dashboard.** PBKDF2-SHA256 (100k iterations), HttpOnly/Secure/SameSite=Strict cookies, an Origin check on POST, login throttling, a strict CSP, `noindex`, and CSV formula-injection escaping.
- **Honest UI.** The widget says it's an AI assistant, that it can make mistakes, and that chats are shared with the business. Demo tenants carry a DEMO badge and never email visitors.

## Email delivery (free options)

Every email is written to the D1 `emails` table first (an outbox), then handed to the provider set by `EMAIL_PROVIDER`:

| Provider | Cost | Sends to | Needs |
|---|---|---|---|
| `apps_script` (alias `gas`, current) | Free (Gmail ~100 recipients/day) | Anyone | Authorized Gmail Apps Script web app (`GAS_RELAY_URL` + `GAS_RELAY_SECRET`). Sends from the owner's Gmail. See [guides/EMAIL.md](guides/EMAIL.md). |
| `brevo` (fallback) | Free, 300 emails/day, no card | Anyone | A Brevo API key and one verified sender address (email link; no DNS) |
| `resend` | Free tier | Anyone | A Resend API key and a verified sending domain (DNS records) |
| `cloudflare` (Email Service binding) | Free to the owner's verified address; lead follow-ups need Workers Paid | Owner (free plan) | Domain on Cloudflare DNS |
| `none` | Free | n/a | The email stays queued and shows on the dashboard. `scripts/outbox.mjs` lets an operator or assistant deliver it via Gmail. |

Failed sends are retried by the cron job within the hour. Details: [guides/EMAIL.md](guides/EMAIL.md).

**SMS** is designed but **off** (`src/notify/sms.ts`). It needs a paid provider (Twilio number, per-message fees, A2P 10DLC registration). It only ever texts the owner, and only when the tenant config *and* the Worker secrets enable it.

## Repo layout

```
src/            Worker: index (router), api (chat), engine (one turn), flow (state machine),
                extract, guard, prompt, llm, fallback, store (D1), dashboard, admin, cron,
                notify/{email,push,sms,templates}
widget/         Embeddable widget (TypeScript -> dist/widget.js, inlined into the Worker)
migrations/     D1 schema
tenants/        Client configs (sunline-turf.json = live demo, example.json = template)
scripts/        new-client.mjs (validate + upload + print embed code), outbox.mjs
integrations/   gmail-relay.gs (free email relay)
docs/           Live demo site (GitHub Pages)
guides/         ONBOARDING.md (new client checklist), EMAIL.md
tests/          Vitest: config, extraction, flow, guardrails, engine, security, notifications
```

## Develop

```bash
npm install
npm run check          # typecheck + unit tests + build
npx wrangler dev       # local Worker (set DEV_ALLOW_LOCALHOST=1 in .dev.vars)
```

## Deploy your own

```bash
npx wrangler d1 create bab-engine            # put the id in wrangler.jsonc
npx wrangler d1 migrations apply bab-engine --remote
npm run deploy
openssl rand -hex 32 | npx wrangler secret put ADMIN_TOKEN
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET
BAB_URL=https://<worker>.workers.dev BAB_ADMIN_TOKEN=... npm run client -- tenants/<client>.json
```

New client in minutes: see **[guides/ONBOARDING.md](guides/ONBOARDING.md)**.

## Costs on the free tier

Workers Free: 100k requests/day. D1 Free: 5 GB. Workers AI Free: 10,000 neurons/day. A turn on Llama 3.3 70B uses about 50–70 neurons, which is roughly 150 AI turns/day across all tenants before the per-tenant budget switches to the 8B model or to scripted replies. For more volume, Workers Paid is $5/month.

## Honest limits

- The assistant answers only from the config. If the config is thin, it hands off more often. That's by design.
- It does not check calendar availability. It links to the owner's booking page.
- No voice, and no SMS/Messenger channels yet (the SMS hook is designed but off).
- There are no client results to report yet. This is a founding product.

MIT License.
