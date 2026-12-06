/** Instant owner pings that need no email provider: Slack/Discord/any JSON webhook, and ntfy.sh push. */
import type { TenantConfig } from '../config';
import type { LeadView } from './templates';

export function pingText(cfg: TenantConfig, lead: LeadView): string {
  const ans = cfg.qualifyingQuestions.filter((q) => lead.answers[q.id]).map((q) => `${q.label}: ${lead.answers[q.id]}`);
  return [`${cfg.demo ? '[DEMO] ' : ''}New ${lead.temperature} lead for ${cfg.business.name}: ${lead.name}`, lead.phone ? `Phone: ${lead.phone}` : '', lead.email ? `Email: ${lead.email}` : '', ...ans, lead.handoff ? 'Asked for a person' : '']
    .filter(Boolean)
    .join('\n');
}

export async function sendPings(cfg: TenantConfig, lead: LeadView, dashboardUrl: string, fetcher: typeof fetch = fetch): Promise<string[]> {
  const log: string[] = [];
  const text = pingText(cfg, lead);
  const jobs: Promise<void>[] = [];
  if (cfg.notify.webhookUrl) {
    jobs.push(
      fetcher(cfg.notify.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // `text` for Slack, `content` for Discord, `lead` for Zapier/Make/n8n.
        body: JSON.stringify({ text: `${text}\n${dashboardUrl}`, content: `${text}\n${dashboardUrl}`, lead: { ...lead, transcript: undefined } }),
      }).then(
        (r) => void log.push(`webhook ${r.status}`),
        (e) => void log.push(`webhook error ${String(e).slice(0, 80)}`),
      ),
    );
  }
  if (cfg.notify.ntfyTopic) {
    jobs.push(
      fetcher(`https://ntfy.sh/${cfg.notify.ntfyTopic}`, {
        method: 'POST',
        headers: { Title: `New lead: ${lead.name}`.replace(/[^\x20-\x7E]/g, ''), Tags: 'bell', Click: dashboardUrl, Priority: lead.temperature === 'hot' ? '5' : '4' },
        body: text,
      }).then(
        (r) => void log.push(`ntfy ${r.status}`),
        (e) => void log.push(`ntfy error ${String(e).slice(0, 80)}`),
      ),
    );
  }
  await Promise.all(jobs);
  return log;
}
