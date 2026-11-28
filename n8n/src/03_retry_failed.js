// Re-sends any request the main model rejected (usually "high demand") to the fallback model.
// Always outputs at least one item so the workflow continues; a {skip: true} item is ignored later.
const prompts = $('Build Prompts').all().map(i => i.json);
const failed = $input.all()
  .map((item, i) => ({ item, i }))
  .filter(({ item }) => item.json.error || !item.json.candidates)
  .map(({ i }) => ({ json: { index: i, gemini_body: prompts[i].gemini_body } }));

return failed.length ? failed : [{ json: { skip: true } }];
