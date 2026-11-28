// Takes the least-recently-searched active targets so every city gets a turn.
const cfg = $('Config').first().json;
const rows = $input.all()
  .map(i => i.json)
  .filter(r => r.query && String(r.active).trim().toLowerCase() !== 'no');

rows.sort((a, b) => String(a.last_run || '').localeCompare(String(b.last_run || '')));

return rows.slice(0, Number(cfg.TARGETS_PER_RUN) || 3).map(r => ({ json: r }));
