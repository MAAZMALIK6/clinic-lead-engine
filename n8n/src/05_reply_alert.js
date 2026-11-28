// One email to you listing every new reply, so nothing waits until tomorrow's digest.
const cfg = $('Config').first().json;
const leads = Object.fromEntries($('Select Active').all().map(i => [i.json.id, i.json]));
const replies = $input.all().map(i => i.json).filter(r => r._alert);
if (!replies.length) return [];

const lines = replies.map(r => {
  const l = leads[r.id] || {};
  return `• ${l.business} (${l.city}) — ${r.status.toUpperCase()}\n  ${l.email}\n  ${r.notes || ''}\n  https://mail.google.com/mail/u/0/#all/${l.thread_id}`;
});
const body = `You have ${replies.length} new repl${replies.length === 1 ? 'y' : 'ies'}. Answer within the hour if you can — speed wins first clients.\n\n${lines.join('\n\n')}`;

return [{ json: { request: { raw: buildRaw({ to: cfg.ALERT_EMAIL, subject: `🔥 ${replies.length} new lead repl${replies.length === 1 ? 'y' : 'ies'}`, body }) } } }];
