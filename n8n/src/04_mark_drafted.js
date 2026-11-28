// Saves the Gmail thread id on each lead so workflow 05 can track sends and replies.
const cfg = $('Config').first().json;
const autoSend = isTrue(cfg.AUTO_SEND);
const days = String(cfg.FOLLOWUP_DAYS || '3,4,7').split(',').map(Number);
const built = $('Build Emails').all().map(i => i.json);
const now = new Date();

return $input.all().map((item, i) => {
  const lead = built[i];
  const r = item.json;
  if (r.error || !(r.threadId || r.message?.threadId)) {
    return { json: { id: lead.id, notes: 'gmail error: ' + JSON.stringify(r.error || r).slice(0, 300), updated_at: now.toISOString() } };
  }
  return {
    json: {
      id: lead.id,
      thread_id: r.threadId || r.message.threadId,
      status: autoSend ? 'sent' : 'drafted',
      sent_count: autoSend ? 1 : 0,
      last_touch: autoSend ? isoDate(now) : '',
      next_touch: autoSend ? isoDate(addDays(now, days[0])) : '',
      updated_at: now.toISOString(),
    },
  };
});
