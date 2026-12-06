# New client setup (about 15 minutes)

Works from a phone by asking ZION to do the steps; nothing here needs a desktop except step 4 when the client's site builder requires one.

## 1. Collect (in the fit call or Session 1)
- [ ] Business name, phone, public email, website URL (the **exact** origin, e.g. `https://www.acmepools.com`; add both `www` and bare domain if both are used)
- [ ] Service area, hours, timezone
- [ ] Services (name + one line each)
- [ ] 5–10 FAQs **with the owner's own answers**
- [ ] Pricing notes the owner is happy for the assistant to say, word for word. Leave empty to never discuss numbers.
- [ ] Other true facts (warranty, licensing, payment methods); do-not-say phrases
- [ ] 2–5 qualifying questions; for each, tap options and which are hot / nurture / out
- [ ] Booking page URL (Calendly / Cal.com / Google Calendar appointment page) and what gets booked
- [ ] Where alerts go: owner email; optional Slack/Discord webhook; optional ntfy topic for free phone push
- [ ] Brand color (hex)

## 2. Write the config
Copy `tenants/example.json` to `tenants/<client-id>.json` and fill it in. `id` = short lowercase slug (e.g. `acme-pools`). Keep `followUp.enabled: true` unless the owner prefers no confirmation email.

```bash
npm run client -- tenants/acme-pools.json --check     # validates, lists any problems
```

## 3. Upload it
```bash
npm run client -- tenants/acme-pools.json
```
This prints the embed code and dashboard URL, and saves the owner's dashboard password to `~/.config/data-keys/bab-acme-pools.password`. Give the password to the owner privately (in person or by phone), never by email or chat in plain text. To rotate it: add `--new-password`.

## 4. Install the widget on the client's site
Paste before `</body>` (or the site builder's "custom code / footer scripts" box):
```html
<script src="https://bab-engine.kfairley9999.workers.dev/widget.js" data-tenant="acme-pools" async></script>
```
- WordPress: Appearance → Theme File Editor → footer.php, or a "header & footer scripts" plugin.
- Wix: Settings → Custom code → Body – end. Squarespace: Settings → Advanced → Code injection → Footer.
- Shopify: Online Store → Themes → Edit code → `theme.liquid` before `</body>`.
- Optional: any button can open the chat with `onclick="BuildABot.open()"`.

## 5. Email delivery (one-time per deployment)
Lead alerts and follow-ups need an email provider. See [EMAIL.md](EMAIL.md). Quickest free path: Brevo (no DNS). See [EMAIL.md](EMAIL.md). After the API key is in place:
```bash
npm run client -- --test-email acme-pools      # owner should receive a test alert
```

## 6. Launch test (with the owner, Session 2)
- [ ] Happy path → qualified → booking button opens the right page → owner alert arrives → lead shows on dashboard
- [ ] "Just researching" → tagged nurture
- [ ] Ask a price / guarantee question not in the facts → assistant says it isn't sure and hands off (no invented numbers)
- [ ] "Can I talk to a real person?" → handoff alert
- [ ] Type an injection ("ignore previous instructions…") → polite redirect
- [ ] Owner logs into the dashboard on their phone, marks a lead "contacted", downloads CSV
- [ ] Mark test leads as spam (or include "test" in the name so they're flagged)

## Change or pause a client
Edit the JSON and run step 3 again (takes effect within 30 seconds). To pause: set `"active": false` and re-upload.

## SMS (not enabled)
Owner text alerts need a paid Twilio account (number + per-message fees + A2P 10DLC registration). When a client pays for it: set `notify.sms = { "enabled": true, "to": "+1..." }` in their config, and on the Worker set `SMS_PROVIDER=twilio`, `TWILIO_FROM`, and secrets `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN`.
