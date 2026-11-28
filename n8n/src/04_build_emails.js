// Picks today's best qualified leads (up to DAILY_CAP) and turns each into a Gmail
// draft, or a sent email when AUTO_SEND is true.
const cfg = $('Config').first().json;
const cap = Number(cfg.DAILY_CAP) || 25;
const autoSend = isTrue(cfg.AUTO_SEND);

const leads = $input.all()
  .map(i => i.json)
  .filter(r => r.status === 'qualified' && r.email && r.email_body)
  .sort((a, b) => Number(b.score) - Number(a.score))
  .slice(0, cap);

return leads.map(lead => {
  const body = [greeting(lead), '', firstPerson(lead.first_line), '', firstPerson(lead.email_body), '', signature(cfg)].join('\n');
  const raw = buildRaw({ to: lead.email, subject: firstPerson(lead.email_subject), body });
  return {
    json: {
      id: lead.id,
      endpoint: autoSend ? `${GMAIL}/messages/send` : `${GMAIL}/drafts`,
      request: autoSend ? { raw } : { message: { raw } },
    },
  };
});
