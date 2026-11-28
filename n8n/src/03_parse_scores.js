// Blends the website/review score with the AI score and keeps only leads worth emailing.
const cfg = $('Config').first().json;
const minScore = Number(cfg.MIN_SCORE) || 60;
const leads = $('Build Prompts').all().map(i => i.json);
const now = new Date().toISOString();

// Use the main model's answer, or the fallback model's answer where the main one failed.
const retried = $('Retry Failed').all().map(i => i.json);
const fallback = $input.all();
const answers = $('Gemini').all().map(i => i.json);
retried.forEach((r, k) => {
  if (!r.skip && fallback[k] && !fallback[k].json.error) answers[r.index] = fallback[k].json;
});
const clamp = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

return answers.map((answer, i) => {
  const lead = leads[i];
  const item = { json: answer };
  const parts = item.json.candidates?.[0]?.content?.parts || [];
  const text = (parts.find(p => p.text && !p.thought) || {}).text;

  let ai;
  try {
    ai = JSON.parse(text);
  } catch (e) {
    const reason = item.json.error ? JSON.stringify(item.json.error).slice(0, 300) : 'unparseable model output';
    return { json: { id: lead.id, status: 'ai_error', notes: reason, updated_at: now } };
  }

  const score = clamp(0.5 * clamp(lead.rule_score) + 0.5 * clamp(ai.llm_score));
  const searchQuery = `"${lead.business}" ${lead.city} (owner OR "practice manager" OR founder) site:linkedin.com/in`;

  return {
    json: {
      id: lead.id,
      score,
      angle: ai.angle,
      score_reason: ai.score_reason,
      first_line: firstPerson(ai.first_line),
      email_subject: firstPerson(ai.email_subject),
      email_body: firstPerson(ai.email_body),
      linkedin_note: firstPerson(ai.linkedin_note),
      linkedin_search_url: 'https://www.google.com/search?q=' + encodeURIComponent(searchQuery),
      loom_script: firstPerson(ai.loom_script),
      status: score >= minScore ? 'qualified' : 'low_score',
      updated_at: now,
    },
  };
});
