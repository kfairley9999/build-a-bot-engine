/** Email bodies. Plain, factual, no promises. Every value is HTML-escaped. */
import type { TenantConfig } from '../config';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface LeadView {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  answers: Record<string, string>;
  temperature: string;
  handoff: boolean;
  qualified: boolean;
  page?: string | null;
  created_at: string;
  transcript: { role: string; content: string }[];
}

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

const shell = (brand: string, body: string) =>
  `<!doctype html><html><body style="margin:0;background:#f4f4f5;font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#18181b"><div style="max-width:560px;margin:0 auto;padding:20px"><div style="background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e4e4e7"><div style="height:6px;background:${esc(brand)}"></div><div style="padding:22px">${body}</div></div></div></body></html>`;

export function ownerAlert(cfg: TenantConfig, lead: LeadView, dashboardUrl: string): Rendered {
  const tag = lead.temperature.toUpperCase();
  const demo = cfg.demo ? '[DEMO] ' : '';
  const subject = `${demo}New ${lead.qualified ? '' : 'partial '}lead: ${lead.name}${lead.handoff ? ' (wants a person)' : ''} [${tag}]`;
  const rows: [string, string][] = [
    ['Name', lead.name],
    ['Phone', lead.phone || '—'],
    ['Email', lead.email || '—'],
    ...cfg.qualifyingQuestions.map((q) => [q.label, lead.answers[q.id] || '—'] as [string, string]),
    ['Lead type', tag],
    ['Wants a person', lead.handoff ? 'Yes' : 'No'],
  ];
  const tr = lead.transcript.map((m) => `${m.role === 'user' ? 'Visitor' : 'Assistant'}: ${m.content}`).join('\n');
  const text = `${demo}New lead for ${cfg.business.name}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nOpen in dashboard: ${dashboardUrl}\n\nTranscript:\n${tr}\n`;
  const html = shell(
    cfg.brand.primary,
    `<p style="margin:0 0 4px;color:#71717a;font-size:13px">${esc(demo)}${esc(cfg.business.name)} · website assistant</p><h1 style="margin:0 0 14px;font-size:20px">New lead: ${esc(lead.name)}</h1>
<table style="width:100%;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:6px 0;color:#71717a;width:40%">${esc(k)}</td><td style="padding:6px 0;font-weight:600">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:18px 0">${lead.phone ? `<a href="tel:${esc(lead.phone.replace(/[^0-9+]/g, ''))}" style="display:inline-block;background:${esc(cfg.brand.primary)};color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600;margin-right:8px">Call ${esc(lead.name.split(' ')[0])}</a>` : ''}<a href="${esc(dashboardUrl)}" style="display:inline-block;padding:10px 16px;border-radius:10px;border:1px solid #d4d4d8;color:#18181b;text-decoration:none;font-weight:600">Open dashboard</a></p>
<details open><summary style="cursor:pointer;color:#71717a">Transcript</summary>${lead.transcript.map((m) => `<p style="margin:8px 0"><b>${m.role === 'user' ? 'Visitor' : 'Assistant'}:</b> ${esc(m.content)}</p>`).join('')}</details>`,
  );
  return { subject, text, html };
}

export function leadFollowUp(cfg: TenantConfig, lead: LeadView, bookingUrl: string | null): Rendered {
  const first = lead.name.split(' ')[0];
  const subject = `Thanks, ${first} — ${cfg.business.name} got your request`;
  const lines = [
    `Hi ${first},`,
    `Thanks for reaching out to ${cfg.business.name}. We received your details and ${cfg.assistant.humanTitle} will follow up with you.`,
    bookingUrl ? `If you'd like to pick a time now, you can book your ${cfg.booking.label} here: ${bookingUrl}` : '',
    cfg.business.phone ? `Prefer to talk? Call ${cfg.business.phone} (${cfg.business.hours}).` : '',
    `You can reply to this email with any questions.`,
    `— ${cfg.business.name}`,
    `You're receiving this one-time message because you shared your email with ${cfg.business.name}'s website assistant.`,
  ].filter(Boolean);
  const html = shell(
    cfg.brand.primary,
    `<p>Hi ${esc(first)},</p><p>Thanks for reaching out to <b>${esc(cfg.business.name)}</b>. We received your details and ${esc(cfg.assistant.humanTitle)} will follow up with you.</p>
${bookingUrl ? `<p style="margin:18px 0"><a href="${esc(bookingUrl)}" style="display:inline-block;background:${esc(cfg.brand.primary)};color:#fff;padding:11px 18px;border-radius:10px;text-decoration:none;font-weight:600">Book your ${esc(cfg.booking.label)}</a></p>` : ''}
${cfg.business.phone ? `<p>Prefer to talk? Call <a href="tel:${esc(cfg.business.phone.replace(/[^0-9+]/g, ''))}">${esc(cfg.business.phone)}</a> (${esc(cfg.business.hours)}).</p>` : ''}
<p>You can reply to this email with any questions.</p><p>— ${esc(cfg.business.name)}</p>
<p style="color:#a1a1aa;font-size:12px;margin-top:20px">You're receiving this one-time message because you shared your email with ${esc(cfg.business.name)}'s website assistant.</p>`,
  );
  return { subject, text: lines.join('\n\n'), html };
}
