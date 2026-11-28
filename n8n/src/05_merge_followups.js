// Records that follow-up N was drafted (or sent, with AUTO_SEND) in the lead's thread.
const cfg = $('Config').first().json;
const autoSend = isTrue(cfg.AUTO_SEND);
const days = String(cfg.FOLLOWUP_DAYS || '3,4,7').split(',').map(Number);
const queued = $('Follow-ups Only').all().map(i => i.json);
const analyzed = Object.fromEntries($('Analyze Threads').all().map(i => [i.json.id, i.json]));
const now = new Date();

return $input.all().map((item, i) => {
  const q = queued[i];
  const prev = analyzed[q.id] || {};
  const row = { id: q.id, updated_at: now.toISOString() };
  if (item.json.error) {
    row.notes = `follow-up ${q.step} failed: ` + JSON.stringify(item.json.error).slice(0, 300);
    return { json: row };
  }
  if (autoSend) {
    row.status = `fu${q.step}_sent`;
    row.sent_count = Number(prev.sent_count || 0) + 1;
    row.last_touch = isoDate(now);
    row.next_touch = days[q.step] !== undefined ? isoDate(addDays(now, days[q.step])) : '';
  } else {
    row.status = `fu${q.step}_drafted`;
    row.sent_count = prev.sent_count;
    row.last_touch = prev.last_touch;
    row.next_touch = '';
  }
  return { json: row };
});
