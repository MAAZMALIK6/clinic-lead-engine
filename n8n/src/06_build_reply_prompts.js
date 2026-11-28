// Asks Gemini for a genuinely helpful reply you can post (or adapt) under each thread.
const cfg = $('Config').first().json;

return $input.all().map(({ json: post }) => ({
  json: {
    ...post,
    gemini_body: {
      contents: [{
        role: 'user',
        parts: [{
          text: `You are ${cfg.SENDER_NAME}, a freelance n8n / AI automation developer (voice receptionists, WhatsApp AI bots, CRM automation).
Draft a reply to this ${post.source === 'reddit' ? 'Reddit' : 'Hacker News'} post. Rules:
- Lead with real, specific help: how you would approach their problem in 2-4 concrete steps (tools, n8n nodes, pitfalls).
- Only at the end, one soft line offering to help or share a demo if they want. No links, no hard sell, no emojis.
- Under 120 words. Sound like a helpful practitioner, not an ad.

Title: ${post.title}
Post: ${post.snippet}`,
        }],
      }],
      generationConfig: { temperature: 0.6 },
    },
  },
}));
