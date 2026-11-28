// Records when each target was searched so the next run moves on to other cities.
// A failed search keeps its old last_run, so that city is retried first next time.
const now = new Date().toISOString();
const targets = $('Pick Targets').all().map(i => i.json);

const countOf = (item) => {
  try {
    const parsed = JSON.parse(item.json.data);
    return Array.isArray(parsed.elements) ? parsed.elements.length : 'error';
  } catch (e) {
    return 'error: ' + JSON.stringify(item.json.error || 'no data').slice(0, 100);
  }
};

return $input.all().map((item, i) => {
  const results = countOf(item);
  const failed = typeof results === 'string';
  return { json: { query: targets[i].query, last_run: failed ? (targets[i].last_run || '') : now, last_results: results } };
});
