// Attaches the drafted reply to each post for the Community tab.
const posts = $('Build Reply Prompts').all().map(i => i.json);

return $input.all().map((item, i) => {
  const { gemini_body, ...post } = posts[i];
  const parts = item.json.candidates?.[0]?.content?.parts || [];
  post.suggested_reply = (parts.find(p => p.text && !p.thought) || {}).text || '';
  return { json: post };
});
