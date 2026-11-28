// Visits each clinic's website to find an email and spot what they already use
// (online booking, chat, WhatsApp), then reads their reviews for front-desk pain.
const cfg = $('Config').first().json;
const batch = Number(cfg.ENRICH_BATCH) || 40;
const leads = $input.all().map(i => i.json).filter(r => r.id && r.status === 'new').slice(0, batch);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const fetchPage = async (url) => {
  try {
    const res = await this.helpers.httpRequest({
      method: 'GET',
      url,
      timeout: 15000,
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
    });
    return typeof res === 'string' ? res : JSON.stringify(res);
  } catch (e) {
    return '';
  }
};

const domainOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
};

// Cloudflare hides emails as hex with the first byte as an XOR key.
const decodeCf = (hex) => {
  const key = parseInt(hex.slice(0, 2), 16);
  let s = '';
  for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return s;
};

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
const JUNK_EMAIL = /\.(png|jpe?g|gif|svg|webp|css|js)$|sentry|wixpress|example\.|domain\.com|@email\.com|yourname|yourdomain|godaddy|noreply|no-reply|donotreply|webmaster@|privacy@|u00/i;

const extractEmails = (html) => {
  const found = new Set();
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) found.add(decodeCf(m[1]));
  for (const m of html.matchAll(/email-protection#([0-9a-f]+)/gi)) found.add(decodeCf(m[1]));
  const text = html
    .replace(/&#64;|&#x40;|%40|\\u0040/gi, '@')
    .replace(/\s*[\[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[\[(]\s*dot\s*[\])]\s*/gi, '.');
  for (const m of text.match(EMAIL_RE) || []) found.add(m);
  return [...found]
    .map(e => e.toLowerCase().replace(/^mailto:/, '').replace(/[.,;:]+$/, ''))
    .filter(e => !JUNK_EMAIL.test(e) && e.length < 80);
};

// Same-domain inboxes that a front desk or owner actually reads come first.
const PREFERRED = ['info', 'hello', 'contact', 'reception', 'office', 'appointments', 'bookings', 'enquiries', 'admin', 'frontdesk'];
const rankEmails = (emails, domain) => {
  const score = (e) => {
    const [local, host] = e.split('@');
    let s = 0;
    if (host === domain || host.endsWith('.' + domain) || domain.endsWith('.' + host)) s += 10;
    const p = PREFERRED.indexOf(local);
    if (p >= 0) s += 5 - p * 0.1;
    if (/^(dr|doctor)/.test(local)) s += 3;
    return s;
  };
  return [...new Set(emails)].sort((a, b) => score(b) - score(a));
};

const SUBPAGE_RE = /href=["']([^"'#]*(contact|about|book|appointment|location|team)[^"'#]*)["']/gi;
const findSubpages = (html, base) => {
  const urls = new Set();
  for (const m of html.matchAll(SUBPAGE_RE)) {
    try {
      const u = new URL(m[1], base);
      if (domainOf(u.href) === domainOf(base)) urls.add(u.href.split('?')[0]);
    } catch (e) { /* ignore bad links */ }
  }
  return [...urls].sort((a, b) => (/contact/i.test(b) ? 1 : 0) - (/contact/i.test(a) ? 1 : 0)).slice(0, 2);
};

const detect = (html, table) => table.filter(([, re]) => re.test(html)).map(([name]) => name);

const BOOKING = [
  ['NexHealth', /nexhealth/], ['Zocdoc', /zocdoc/], ['LocalMed', /localmed/], ['Calendly', /calendly\.com/],
  ['Acuity', /acuityscheduling/], ['Fresha', /fresha\.com/], ['Vagaro', /vagaro/], ['Mindbody', /mindbody|healcode/],
  ['Boulevard', /joinblvd|boulevard\.io/], ['Jane', /janeapp/], ['Setmore', /setmore/], ['Square Appointments', /squareup\.com\/appointments|square\.site\/book/],
  ['Dentally', /dentally/], ['CareStack', /carestack/], ['Phorest', /phorest/], ['Pabau', /pabau/], ['Treatwell', /treatwell/],
  ['Doctolib', /doctolib/], ['HotDoc', /hotdoc/], ['HealthEngine', /healthengine/], ['Practo', /practo/], ['Okadoc', /okadoc/],
  ['Generic online booking', /book (an )?(appointment )?online|online booking|schedule online|request an appointment/],
];
const CHAT = [
  ['Intercom', /intercom/], ['Drift', /drift\.com|js\.driftt/], ['Tawk.to', /tawk\.to/], ['LiveChat', /livechatinc/],
  ['Crisp', /crisp\.chat/], ['Tidio', /tidio/], ['HubSpot chat', /usemessages\.com|hs-scripts/], ['Zendesk', /zopim|zdassets/],
  ['Podium', /podium\.com/], ['Birdeye', /birdeye/], ['Weave', /getweave/], ['Freshchat', /freshchat|wchat\.freshchat/],
  ['Olark', /olark/], ['Smartsupp', /smartsupp/], ['ManyChat', /manychat/], ['Botpress', /botpress/], ['Voiceflow', /voiceflow/],
  ['GoHighLevel chat', /leadconnectorhq|msgsndr/],
];
const TECH = [
  ['HubSpot', /hs-scripts|hubspot/], ['GoHighLevel', /leadconnectorhq|msgsndr|gohighlevel/], ['Mailchimp', /mailchimp|list-manage/],
  ['WordPress', /wp-content/], ['Wix', /wixstatic|wix\.com/], ['Squarespace', /squarespace/], ['Google Ads', /googleadservices|gtag\/js\?id=aw-/],
  ['Meta Pixel', /connect\.facebook\.net\/.*fbevents/],
];
const WHATSAPP = /wa\.me\/|api\.whatsapp\.com|whatsapp:\/\/|web\.whatsapp\.com/;

const PAIN = [
  ['missed_calls', /(no ?one|nobody) (ever )?(answer|answers|answered|picks? up|picked up)|could ?n[o']?t get through|never answer|did ?n[o']?t answer|voicemail|on hold|kept calling|hard to reach|always busy|unreachable|phone (just )?rings/],
  ['slow_response', /never (got|heard) back|no (response|reply)|did ?n[o']?t (call|get) back|never called back|slow to (respond|reply)|took (days|forever) to (respond|reply|get back)|still waiting/],
  ['booking_friction', /hard to (book|schedule|get an appointment)|could ?n[o']?t (book|schedule)|double.?booked|wait(ed)? (weeks|months) for an appointment|no appointments available/],
  ['front_desk', /(front desk|receptionist|reception|staff on the phone)[^.]{0,30}(rude|unhelpful|unprofessional|overwhelmed|disorganized|disorganised)/],
];

const ruleScore = (lead, r) => {
  let s = 30;
  if (r.has_online_booking === 'no') s += 15;
  if (r.has_chat_widget === 'no') s += 15;
  const pains = r.pain_signals.split(', ');
  if (pains.includes('missed_calls')) s += 25;
  if (pains.includes('slow_response')) s += 15;
  if (pains.includes('booking_friction')) s += 10;
  if (pains.includes('front_desk')) s += 10;
  const reviews = Number(lead.review_count) || 0;
  if (lead.review_count === '' || lead.review_count == null) s += 10; // no review data: stay neutral
  else if (reviews >= 40 && reviews <= 1200) s += 10;
  else if (reviews > 2500) s -= 15;
  if (lead.region === 'GCC' && r.has_whatsapp_link === 'no') s += 5;
  return Math.max(0, Math.min(100, s));
};

const enrichOne = async (lead) => {
  const now = new Date().toISOString();
  if (!lead.website) {
    // Map listing had an email but no website: nothing to scan, still worth emailing.
    const result = { id: lead.id, email: lead.email || '', has_online_booking: 'unknown', has_chat_widget: 'unknown', has_whatsapp_link: 'unknown', pain_signals: '', updated_at: now };
    result.rule_score = ruleScore(lead, result);
    result.status = result.email ? 'enriched' : 'no_email';
    return result;
  }
  const home = await fetchPage(lead.website);
  if (!home) {
    return lead.email
      ? { id: lead.id, status: 'enriched', has_online_booking: 'unknown', has_chat_widget: 'unknown', has_whatsapp_link: 'unknown', pain_signals: '', rule_score: 40, updated_at: now }
      : { id: lead.id, status: 'site_down', updated_at: now };
  }

  const subpages = findSubpages(home, lead.website);
  const extra = await Promise.all(subpages.map(fetchPage));
  const all = [home, ...extra].join('\n');
  const html = all.toLowerCase();

  const emails = rankEmails([...extractEmails(all), ...(lead.email ? [lead.email] : [])], domainOf(lead.website));
  const booking = detect(html, BOOKING);
  const chat = detect(html, CHAT);
  const pains = detect(String(lead.reviews_snippet || '').toLowerCase(), PAIN);

  const result = {
    id: lead.id,
    email: emails[0] || '',
    alt_emails: emails.slice(1, 4).join(', '),
    contact_page: subpages.find(u => /contact/i.test(u)) || subpages[0] || '',
    has_online_booking: booking.length ? 'yes' : 'no',
    booking_tool: booking.join(', '),
    has_chat_widget: chat.length ? 'yes' : 'no',
    chat_tool: chat.join(', '),
    has_whatsapp_link: WHATSAPP.test(html) ? 'yes' : 'no',
    tech_signals: detect(html, TECH).join(', '),
    pain_signals: pains.join(', '),
    updated_at: now,
  };
  result.rule_score = ruleScore(lead, result);
  result.status = result.email ? 'enriched' : 'no_email';
  return result;
};

const out = [];
// 8 sites at a time keeps a 40-lead batch well inside n8n's 5-minute Code-node limit.
for (let i = 0; i < leads.length; i += 8) {
  const chunk = await Promise.all(leads.slice(i, i + 8).map(enrichOne));
  out.push(...chunk);
}
return out.map(json => ({ json }));
