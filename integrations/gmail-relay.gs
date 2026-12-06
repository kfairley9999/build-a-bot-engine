/**
 * Build-A-Bot Gmail relay (free). Lets the Worker send lead alerts and follow-ups FROM a Gmail or
 * Google Workspace account. Limits: ~100 recipients/day on free Gmail, ~1,500 on Workspace.
 *
 * Setup (about 5 minutes, in the Google account that should send the mail):
 *  1. Go to https://script.google.com -> New project. Paste this whole file. Name it "Build-A-Bot relay".
 *  2. Project Settings (gear) -> Script properties -> Add property:
 *       RELAY_SECRET = <a long random string; the same value goes into the Worker secret GAS_RELAY_SECRET>
 *  3. Deploy -> New deployment -> type "Web app". Execute as: Me. Who has access: Anyone. Deploy.
 *     Approve the permission prompt (it asks to "send email as you").
 *  4. Copy the Web app URL (https://script.google.com/macros/s/.../exec).
 *  5. In the Worker:  wrangler secret put GAS_RELAY_URL   (paste the URL)
 *                     wrangler secret put GAS_RELAY_SECRET (paste the secret)
 *     and set vars.EMAIL_PROVIDER = "apps_script" (or "gas") in wrangler.jsonc, then deploy.
 *  6. Test:  npm run client -- --test-email <tenant-id>
 */
function doPost(e) {
  var out = function (o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); };
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('RELAY_SECRET');
    var b = JSON.parse(e.postData.contents);
    if (!secret || secret.length < 24 || b.secret !== secret) return out({ ok: false, error: 'unauthorized' });
    var to = String(b.to || '').split(',').map(function (s) { return s.trim(); }).filter(function (s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); });
    if (!to.length || to.length > 5) return out({ ok: false, error: 'bad recipients' });
    var opts = { htmlBody: String(b.html || ''), name: String(b.name || 'Website assistant').slice(0, 80) };
    if (b.replyTo) opts.replyTo = String(b.replyTo);
    MailApp.sendEmail(to.join(','), String(b.subject || '').slice(0, 200), String(b.text || ''), opts);
    return out({ ok: true, remaining: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return out({ ok: false, error: String(err).slice(0, 200) });
  }
}
