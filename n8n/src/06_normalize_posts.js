// Keeps posts where someone wants to buy help (not other freelancers advertising),
// skips ones already logged, and ranks them by buying intent.
const requests = $('Build Requests').all().map(i => i.json);
const seen = new Set($('Read Community').all().map(i => String(i.json.id || '')).filter(Boolean));
const now = new Date().toISOString();

const HIRE = /\[hiring\]|\[task\]|\bhiring\b|looking for (someone|a |an )|need (someone|help|a dev|a developer|an expert|a freelancer)|\bpaid\b|\bbudget\b|will pay|recommend (a|an|someone)|who can (build|set up|help)|anyone (built|know|recommend)/i;
const TOPIC = /n8n|zapier|make\.com|automat|chat ?bot|whatsapp|voice agent|ai receptionist|answering service|virtual receptionist|\bcrm\b|gohighlevel|hubspot|missed calls|vapi|retell|front desk/i;
const CLINIC = /dental|dentist|clinic|med ?spa|aesthetic|practice|patients?|salon|physio|chiropract/i;
const SELLER = /\[for hire\]|\[offer\]|i (will|can) build|dm me for|my agency|we build/i;

const decode = (s) => String(s || '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const strip = (html) => decode(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml, name) => (xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || '';

const posts = [];
$input.all().forEach((item, i) => {
  const src = requests[i] ? requests[i].source : '';
  const body = typeof item.json.data === 'string' ? item.json.data : '';
  if (src === 'reddit') {
    for (const entry of body.split('<entry>').slice(1)) {
      const id = tag(entry, 'id');
      if (!id.startsWith('t3_')) continue;
      posts.push({
        id: 'reddit_' + id.slice(3), source: 'reddit',
        subreddit: (entry.match(/<category term="([^"]+)"/) || [])[1] || '',
        title: decode(tag(entry, 'title')),
        url: (entry.match(/<link href="([^"]+)"/) || [])[1] || '',
        author: tag(tag(entry, 'author'), 'name').replace(/^\/u\//, ''),
        posted_at: tag(entry, 'published') || tag(entry, 'updated'),
        text: strip(tag(entry, 'content')).replace(/\s*submitted by .*$/, ''),
      });
    }
  } else if (src === 'hn') {
    let data = {};
    try { data = JSON.parse(body); } catch (e) { /* skip failed request */ }
    for (const h of data.hits || []) {
      posts.push({
        id: 'hn_' + h.objectID, source: 'hn', subreddit: '', title: h.title || h.story_title || '(comment)',
        url: `https://news.ycombinator.com/item?id=${h.objectID}`, author: h.author,
        posted_at: new Date(h.created_at_i * 1000).toISOString(),
        text: strip(h.comment_text || h.story_text || ''),
      });
    }
  }
});

const out = [];
for (const p of posts) {
  if (seen.has(p.id)) continue;
  seen.add(p.id);
  const all = `${p.title}\n${p.text}`;
  if (SELLER.test(all)) continue;
  const matched = [HIRE.test(all) && 'hiring', TOPIC.test(all) && 'topic', CLINIC.test(all) && 'clinic'].filter(Boolean);
  const intent = (matched.includes('hiring') ? 50 : 0) + (matched.includes('topic') ? 30 : 0) + (matched.includes('clinic') ? 20 : 0);
  if (intent < 50) continue;
  out.push({
    json: {
      id: p.id, source: p.source, subreddit: p.subreddit, title: p.title, url: p.url, author: p.author,
      posted_at: p.posted_at, snippet: p.text.replace(/\s+/g, ' ').slice(0, 500),
      intent_score: intent, matched_keywords: matched.join(', '), status: 'new', found_at: now,
    },
  });
}

out.sort((a, b) => b.json.intent_score - a.json.intent_score);
return out.slice(0, 15);
