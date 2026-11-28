// Searches Reddit (RSS, which works without an API key) and Hacker News for people
// asking for exactly what you sell.
const cfg = $('Config').first().json;
const subs = cfg.REDDIT_SUBREDDITS;

const QUERIES = [
  '(n8n OR zapier OR "make.com") AND (hiring OR "looking for" OR "need someone" OR help OR freelancer)',
  '("voice agent" OR "AI receptionist" OR "answering service" OR "virtual receptionist") AND (clinic OR dental OR spa OR business)',
  '("whatsapp bot" OR "whatsapp automation" OR "whatsapp chatbot")',
  '(dental OR dentist OR "med spa" OR clinic) AND ("missed calls" OR receptionist OR chatbot OR automation OR "front desk")',
];

const since = Math.floor(Date.now() / 1000) - 2 * 86400;
const reddit = QUERIES.map(q => ({
  json: {
    source: 'reddit',
    url: `https://www.reddit.com/r/${subs}/search.rss?q=${encodeURIComponent(q)}&restrict_sr=1&sort=new&t=week&limit=50`,
  },
}));
const hn = ['n8n', 'AI receptionist', 'whatsapp automation'].map(q => ({
  json: {
    source: 'hn',
    url: `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=(story,comment)&hitsPerPage=30&numericFilters=created_at_i>${since}`,
  },
}));

return [...reddit, ...hn];
