// Tests every Code node against fake Places results, web pages and Gmail threads.
// Run after editing n8n/src:  python tools/build_workflows.py && node tools/tests/test_code_nodes.js
const assert = require('assert');
const { run } = require('./harness');
const fs = require('fs');
const path = require('path');
const cfgFile = ['config.json', 'config.example.json'].map((f) => path.join(__dirname, '..', '..', f)).find(fs.existsSync);
const cfg = require(cfgFile);
cfg.ALERT_EMAIL = 'me@test.dev';
const decode = (raw) => {
  const txt = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const [head, body] = txt.split('\r\n\r\n');
  return { head, body: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8') };
};
const ok = (m) => console.log('  ✓ ' + m);

(async () => {
  // ---------- 01 ----------
  console.log('01 source');
  const targets = [
    { query: 'dental clinic in Austin TX', niche: 'dental', city: 'Austin TX', country: 'United States', region: 'US/CA', active: 'yes', last_run: '2026-10-20' },
    { query: 'med spa in Austin TX', niche: 'med spa', city: 'Austin TX', country: 'United States', region: 'US/CA', active: 'yes', last_run: '' },
    { query: 'x', active: 'no' },
  ];
  const picked = await run('01_source_leads.json', 'Pick Targets', { input: targets, nodes: { Config: [{ ...cfg, TARGETS_PER_RUN: 1 }] } });
  assert.equal(picked.length, 1); assert.equal(picked[0].query, 'med spa in Austin TX'); ok('picks never-run target first, skips inactive');

  const osmEls = [
    { type: 'node', id: 1, tags: { name: 'Bright Smile Dental', website: 'www.brightsmile.com', phone: '+1 512 555 0100', 'addr:housenumber': '12', 'addr:street': 'Main St', 'addr:city': 'Austin' } },
    { type: 'way', id: 2, tags: { name: 'Aspen Dental', website: 'https://www.aspendental.com/x' } },
    { type: 'node', id: 3, tags: { name: 'No Site No Email Dental' } },
    { type: 'node', id: 4, tags: { website: 'https://noname.com' } },
    { type: 'node', id: 5, tags: { name: 'Dup by domain', website: 'https://brightsmile.com/austin' } },
    { type: 'node', id: 6, tags: { name: 'Already have', website: 'https://known.com' } },
    { type: 'node', id: 7, tags: { name: 'Email Only Dental', 'contact:email': 'Hello@EmailOnly.com; other@x.com' } },
  ];
  const spaEls = [
    { type: 'node', id: 20, tags: { name: 'Beverly Nail Salon', website: 'https://bevnails.com' } },
    { type: 'node', id: 21, tags: { name: 'Glow Aesthetics & Laser Clinic', website: 'https://glowaesthetics.com' } },
    { type: 'node', id: 22, tags: { name: 'Skin Clinic & Lash Bar', website: 'https://skinlash.com' } },
    { type: 'node', id: 23, tags: { name: 'Austin Cosmetic Dentistry', website: 'https://austincosmetic.com' } },
  ];
  const geo = [{ data: JSON.stringify([{ boundingbox: ['30.1', '30.5', '-97.9', '-97.5'] }]) }, { data: '[]' }];
  const ovq = await run('01_source_leads.json', 'Build Overpass Query', { input: geo, nodes: { 'Pick Targets': [targets[0], targets[1]] } });
  assert.match(ovq[0].overpass_query, /nwr\["amenity"="dentist"\]\(30\.1,-97\.9,30\.5,-97\.5\)/);
  assert.equal(ovq[1].overpass_query, ''); assert.match(ovq[1].error, /could not find/);
  ok('bbox -> Overpass query per niche; unknown city flagged');

  const places = { data: JSON.stringify({ elements: osmEls }) };
  const norm = await run('01_source_leads.json', 'Normalize Leads', {
    input: [places, { error: { message: 'busy' } }],
    nodes: { 'Pick Targets': [targets[0], targets[1]], 'Read Leads': [{ id: 'old', website: 'https://known.com' }, {}] },
  });
  assert.deepEqual(norm.map(n => n.id), ['osm_node_1', 'osm_node_7']);
  assert.equal(norm[0].website, 'https://www.brightsmile.com'); assert.equal(norm[0].address, '12 Main St, Austin');
  assert.equal(norm[0].city, 'Austin TX'); assert.equal(norm[1].email, 'hello@emailonly.com'); assert.equal(norm[1].website, '');
  ok('adds https, dedupes, drops chains/unnamed/no-contact, keeps email-only listings');
  const spa = await run('01_source_leads.json', 'Normalize Leads', {
    input: [{ data: JSON.stringify({ elements: spaEls }) }], nodes: { 'Pick Targets': [targets[1]], 'Read Leads': [{}] },
  });
  assert.deepEqual(spa.map(n => n.business), ['Glow Aesthetics & Laser Clinic', 'Skin Clinic & Lash Bar', 'Austin Cosmetic Dentistry']);
  assert.deepEqual(spa.map(n => n.niche), ['med spa', 'med spa', 'dental']);
  ok('med spa search drops salons, keeps clinics, labels dentists as dental');
  const stats = await run('01_source_leads.json', 'Target Stats', { input: [places, { error: { message: 'busy' } }], nodes: { 'Pick Targets': [targets[0], targets[1]] } });
  assert.equal(stats[0].last_results, 7); assert.match(stats[1].last_results, /^error/);
  assert.notEqual(stats[0].last_run, ''); assert.equal(stats[1].last_run, targets[1].last_run || '');
  ok('target stats; failed city keeps old last_run so it is retried');

  // ---------- 02 ----------
  console.log('02 enrich');
  const pagesHtml = {
    'https://www.brightsmile.com': `<html><a href="/contact-us">Contact</a><a href="/about">About</a><script src="https://widget.tawk.to/x.js"></script>
      <img src="logo@2x.png"> <a href="mailto:dr.smith@gmail.com">x</a> frontdesk [at] brightsmile [dot] com</html>`,
    'https://www.brightsmile.com/contact-us': `<a href="/cdn-cgi/l/email-protection" data-cfemail="${cf('info@brightsmile.com')}">[email protected]</a> sentry@sentry.io <a href="https://wa.me/1512">WhatsApp</a>`,
    'https://www.brightsmile.com/about': '<p>Our team</p>',
  };
  function cf(email) { const key = 0x5a; return key.toString(16) + [...email].map(c => (c.charCodeAt(0) ^ key).toString(16).padStart(2, '0')).join(''); }
  const http = async ({ url }) => { if (!(url in pagesHtml)) throw new Error('404 ' + url); return pagesHtml[url]; };
  const enr = await run('02_enrich_leads.json', 'Scrape & Detect', {
    input: [
      { ...norm[0], reviews_snippet: 'Nobody answers the phone, went to voicemail 3 times.', review_count: 210 },
      { id: 'down', status: 'new', website: 'https://dead.example.org/' },
      { ...norm[1] },
      { id: 'skip', status: 'enriched', website: 'https://x.com' },
    ],
    nodes: { Config: [cfg] }, http,
  });
  assert.equal(enr.length, 3);
  const e = enr[0];
  assert.equal(e.email, 'info@brightsmile.com', 'email ranking ' + e.email);
  assert.match(e.alt_emails, /frontdesk@brightsmile\.com/); assert.match(e.alt_emails, /dr\.smith@gmail\.com/);
  assert.doesNotMatch(e.alt_emails, /sentry|png/);
  assert.equal(e.has_chat_widget, 'yes'); assert.equal(e.chat_tool, 'Tawk.to'); assert.equal(e.has_whatsapp_link, 'yes');
  assert.equal(e.has_online_booking, 'no'); assert.equal(e.pain_signals, 'missed_calls'); assert.equal(e.status, 'enriched');
  assert.equal(e.contact_page, 'https://www.brightsmile.com/contact-us');
  assert.equal(enr[1].status, 'site_down');
  assert.equal(enr[2].status, 'enriched'); assert.equal(enr[2].email, 'hello@emailonly.com'); assert.equal(enr[2].rule_score, 40);
  ok(`cf-decoded + obfuscated emails, junk filtered, detection ok (rule_score ${e.rule_score})`);

  // ---------- 03 ----------
  console.log('03 qualify');
  const lead = { ...norm[0], review_count: 210, reviews_snippet: 'Nobody answers', ...e };
  const prompts = await run('03_qualify_personalize.json', 'Build Prompts', { input: [lead, { id: 'n', status: 'no_email' }, { ...lead, id: 'retry', status: 'ai_error' }], nodes: { Config: [cfg] } });
  assert.deepEqual(prompts.map(p => p.id), [lead.id, 'retry']); assert.match(prompts[0].gemini_body.contents[0].parts[0].text, /American spelling/);
  assert.equal(prompts[0].gemini_body.generationConfig.responseSchema.required.length, 8);
  ok('prompt built with JSON schema');
  const ai = { llm_score: 80, angle: 'voice_receptionist', score_reason: 'r', first_line: 'Saw a few patients mention calls going to voicemail.', email_subject: 'calls after hours', email_body: 'I set up AI receptionists ... Want me to send a 90-second demo?', linkedin_note: 'Hi', loom_script: '[0:00] hi' };
  const gem = { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: JSON.stringify(ai) }] } }] };
  const busy = { error: { message: '503 high demand' } };
  const retry = await run('03_qualify_personalize.json', 'Retry Failed', { input: [gem, busy, busy], nodes: { 'Build Prompts': [prompts[0], { ...prompts[0], id: 'y' }, { ...prompts[0], id: 'z' }] } });
  assert.deepEqual(retry.map(r => r.index), [1, 2]); assert.ok(retry[0].gemini_body);
  const noRetry = await run('03_qualify_personalize.json', 'Retry Failed', { input: [gem], nodes: { 'Build Prompts': [lead] } });
  assert.deepEqual(noRetry, [{ skip: true }]);
  const scored = await run('03_qualify_personalize.json', 'Score & Gate', {
    input: [gem, { error: { message: '429' } }],                       // fallback: lead y recovered, lead z still failing
    nodes: { Config: [cfg], 'Build Prompts': [lead, { ...lead, id: 'y' }, { id: 'z' }], Gemini: [gem, busy, busy], 'Retry Failed': retry },
  });
  assert.equal(scored[0].status, 'qualified'); assert.equal(scored[0].score, Math.round(0.5 * e.rule_score + 40));
  assert.match(scored[0].linkedin_search_url, /^https:\/\/www\.google\.com\/search\?q=/);
  assert.equal(scored[1].status, 'qualified', 'fallback answer used');
  assert.equal(scored[2].status, 'ai_error'); assert.match(scored[2].notes, /503/);
  const scored2 = await run('03_qualify_personalize.json', 'Score & Gate', { input: [{}], nodes: { Config: [cfg], 'Build Prompts': [lead], Gemini: [gem], 'Retry Failed': [{ skip: true }] } });
  assert.equal(scored2[0].status, 'qualified');
  ok(`blended score ${scored[0].score}; failed calls retried on fallback model; still-failing flagged ai_error`);

  // ---------- 04 ----------
  console.log('04 drafts');
  const q = { ...lead, ...scored[0], business: 'Bright Smile Dental - Dr. Jane Smith, DDS' };
  const many = Array.from({ length: 30 }, (_, i) => ({ ...q, id: 'q' + i, score: i }));
  const built = await run('04_outreach_drafts.json', 'Build Emails', { input: [...many, { ...q, id: 'noemail', email: '' }], nodes: { Config: [cfg] } });
  assert.equal(built.length, 25); assert.equal(built[0].id, 'q29'); assert.match(built[0].endpoint, /\/drafts$/);
  const msg = decode(built[0].request.message.raw);
  assert.match(msg.head, /To: info@brightsmile\.com/); assert.match(msg.head, /Subject: calls after hours/);
  assert.match(msg.body, /^Hi Bright Smile Dental team,\n\nSaw a few patients/); assert.match(msg.body, /reply "no"/);
  ok('cap 25, highest score first, clean greeting, signature with opt-out');
  const weLead = { ...q, id: 'we', score: 99, email_subject: 'How we help', first_line: 'We noticed your site has no chat.',
    email_body: "We build AI receptionists. We're happy to share our demo, so let us know. We have a short video." };
  const weBuilt = await run('04_outreach_drafts.json', 'Build Emails', { input: [weLead], nodes: { Config: [cfg] } });
  const weMsg = decode(weBuilt[0].request.message.raw);
  assert.match(weMsg.head, /Subject: How I help/);
  assert.match(weMsg.body, /I noticed your site has no chat\.\n\nI build AI receptionists\. I'm happy to share my demo, so let me know\. I have a short video\./);
  assert.doesNotMatch(weMsg.body.split('If this')[0], /\b(we|our|us)\b/i);
  ok('"we/our/us" rewritten to "I/my/me" at draft time');
  const sendCfg = { ...cfg, AUTO_SEND: true };
  const builtSend = await run('04_outreach_drafts.json', 'Build Emails', { input: [q], nodes: { Config: [sendCfg] } });
  assert.ok(builtSend[0].request.raw && /messages\/send$/.test(builtSend[0].endpoint)); ok('AUTO_SEND switches endpoint/body');
  const marked = await run('04_outreach_drafts.json', 'Mark Drafted', { input: [{ id: 'd1', message: { id: 'm', threadId: 't1' } }, { error: { message: 'auth' } }], nodes: { Config: [cfg], 'Build Emails': built.slice(0, 2) } });
  assert.equal(marked[0].status, 'drafted'); assert.equal(marked[0].thread_id, 't1'); assert.equal(marked[1].status, undefined);
  ok('thread id saved; failed draft leaves lead qualified');

  // ---------- 05 ----------
  console.log('05 follow-ups');
  const day = 864e5, now = Date.now();
  const m = (labels, daysAgo, from = 'Maaz <me@x.com>', snippet = '', subject = 'calls after hours') => ({
    labelIds: labels, internalDate: String(now - daysAgo * day), snippet,
    payload: { headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, { name: 'Message-ID', value: `<id${daysAgo}@mail.gmail.com>` }] },
  });
  const base = { ...q, angle: 'voice_receptionist', city: 'Austin TX' };
  const active = [
    { ...base, id: 'a', status: 'drafted', thread_id: 'ta' },     // still draft
    { ...base, id: 'b', status: 'drafted', thread_id: 'tb' },     // sent 4 days ago -> fu1 due
    { ...base, id: 'c', status: 'sent', thread_id: 'tc' },        // sent 1 day ago -> wait
    { ...base, id: 'd', status: 'sent', thread_id: 'td' },        // replied
    { ...base, id: 'e', status: 'fu1_sent', thread_id: 'te' },    // opt out
    { ...base, id: 'f', status: 'sent', thread_id: 'tf' },        // bounced
    { ...base, id: 'g', status: 'fu3_sent', thread_id: 'tg' },    // finished
    { ...base, id: 'h', status: 'drafted', thread_id: 'th' },     // draft deleted
    { ...base, id: 'i', status: 'fu1_drafted', thread_id: 'ti' }, // fu1 sent 8 days ago -> fu2 due
  ];
  const threads = [
    { messages: [m(['DRAFT'], 0)] },
    { messages: [m(['SENT'], 4)] },
    { messages: [m(['SENT'], 1)] },
    { messages: [m(['SENT'], 5), m(['INBOX', 'UNREAD'], 1, 'Dr Jane <jane@brightsmile.com>', 'Yes please send the demo')] },
    { messages: [m(['SENT'], 9), m(['SENT'], 5), m(['INBOX'], 1, 'Jane <j@b.com>', 'No thanks, we are fine')] },
    { messages: [m(['SENT'], 2), m(['INBOX'], 2, 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 'Address not found', 'Delivery Status Notification (Failure)')] },
    { messages: [m(['SENT'], 30), m(['SENT'], 27), m(['SENT'], 23), m(['SENT'], 8)] },
    { error: { message: '404' } },
    { messages: [m(['SENT'], 12), m(['SENT'], 8)] },
  ];
  const sel = await run('05_followups_replies.json', 'Select Active', { input: [...active, { id: 'x', status: 'replied', thread_id: 'tx' }, { id: 'y', status: 'qualified' }] });
  assert.equal(sel.length, active.length); ok('select active statuses only');
  const an = await run('05_followups_replies.json', 'Analyze Threads', { input: threads, nodes: { Config: [cfg], 'Select Active': active } });
  const by = Object.fromEntries(an.map(r => [r.id, r]));
  assert.equal(by.a.status, 'drafted');
  assert.equal(by.b.status, 'sent'); assert.equal(by.b._action, 'followup'); assert.equal(by.b._step, 1);
  const fu = decode(by.b._request.message.raw);
  assert.equal(by.b._request.message.threadId, 'tb'); assert.match(fu.head, /Subject: Re: calls after hours/); assert.match(fu.head, /In-Reply-To: <id4@mail\.gmail\.com>/);
  assert.match(fu.body, /AI receptionist/);
  assert.equal(by.c.status, 'sent'); assert.equal(by.c._action, undefined);
  assert.equal(by.d.status, 'replied'); assert.equal(by.d._alert, true);
  assert.equal(by.e.status, 'opt_out'); assert.ok(!by.e._alert);
  assert.equal(by.f.status, 'bounced');
  assert.equal(by.g.status, 'no_reply');
  assert.equal(by.h.status, 'skipped');
  assert.equal(by.i.status, 'fu1_sent'); assert.equal(by.i._step, 2); assert.match(decode(by.i._request.message.raw).body, /free 7-day pilot/);
  ok('draft/sent/followup/replied/opt-out/bounce/no-reply/deleted all classified');

  const fOnly = await run('05_followups_replies.json', 'Follow-ups Only', { input: an });
  assert.deepEqual(fOnly.map(r => r.id), ['b', 'i']);
  const sOnly = await run('05_followups_replies.json', 'Status Only', { input: an });
  assert.equal(sOnly.length, active.length - 2); assert.ok(sOnly.every(r => !Object.keys(r).some(k => k.startsWith('_'))));
  const merged = await run('05_followups_replies.json', 'Merge Follow-ups', { input: [{ id: 'dr', message: { threadId: 'tb' } }, { error: 'x' }], nodes: { Config: [cfg], 'Follow-ups Only': fOnly, 'Analyze Threads': an } });
  assert.equal(merged[0].status, 'fu1_drafted'); assert.equal(merged[0].sent_count, 1); assert.equal(merged[1].status, undefined);
  ok('branch split + merge');
  const alert = await run('05_followups_replies.json', 'Reply Alert', { input: an, nodes: { Config: [cfg], 'Select Active': active } });
  assert.equal(alert.length, 1); const al = decode(alert[0].request.raw);
  assert.match(al.head, /To: me@test\.dev/); assert.match(al.head, /Subject: =\?UTF-8\?B\?/); assert.match(al.body, /send the demo/);
  const noAlert = await run('05_followups_replies.json', 'Reply Alert', { input: [by.a], nodes: { Config: [cfg], 'Select Active': active } });
  assert.equal(noAlert.length, 0); ok('reply alert only when there are replies');

  // ---------- 06 ----------
  console.log('06 community');
  const reqs = await run('06_community_monitor.json', 'Build Requests', { input: [{}], nodes: { Config: [cfg] } });
  assert.equal(reqs.length, 7); assert.match(reqs[0].url, /reddit\.com\/r\/n8n\+automation/);
  const entry = (id, sub, title, body) => `<entry><author><name>/u/doc</name><uri>https://www.reddit.com/user/doc</uri></author><category term="${sub}" label="r/${sub}"/><content type="html">&lt;div class=&quot;md&quot;&gt;&lt;p&gt;${body}&lt;/p&gt;&lt;/div&gt; submitted by &lt;a href=&quot;x&quot;&gt; /u/doc &lt;/a&gt;</content><id>t3_${id}</id><link href="https://www.reddit.com/r/${sub}/comments/${id}/x/" /><updated>2026-10-25T10:00:00+00:00</updated><published>2026-10-25T09:00:00+00:00</published><title>${title}</title></entry>`;
  const reddit = { data: `<?xml version="1.0"?><feed><title>x</title>${[
    entry('r1', 'forhire', '[Hiring] Need someone to build a WhatsApp bot for my dental clinic', 'budget $500 &amp; quick start'),
    entry('r2', 'forhire', '[For Hire] I will build n8n automations', ''),
    entry('r3', 'x', 'Cool weather today', ''),
    entry('r4', 'n8n', 'Looking for a n8n expert', ''),
  ].join('')}</feed>` };
  const hn = { data: JSON.stringify({ hits: [{ objectID: '9', comment_text: 'Anyone recommend an AI receptionist for a small <i>practice</i>?', author: 'h', created_at_i: now / 1000 }] }) };
  const posts = await run('06_community_monitor.json', 'Normalize Posts', {
    input: [reddit, { error: 'blocked' }, { data: '<feed></feed>' }, { data: '' }, hn, { data: '{"hits":[]}' }, { error: 'x' }],
    nodes: { 'Build Requests': reqs, 'Read Community': [{ id: 'reddit_r4' }] },
  });
  assert.deepEqual(posts.map(p => p.id), ['reddit_r1', 'hn_9']); assert.equal(posts[0].intent_score, 100);
  assert.equal(posts[0].subreddit, 'forhire'); assert.equal(posts[0].author, 'doc'); assert.match(posts[0].url, /comments\/r1/);
  assert.equal(posts[0].snippet, 'budget $500 & quick start'); assert.equal(posts[0].posted_at, '2026-10-25T09:00:00+00:00');
  ok('keeps buyers, drops sellers/noise/already-seen, ranks by intent');
  const rp = await run('06_community_monitor.json', 'Build Reply Prompts', { input: posts, nodes: { Config: [cfg] } });
  const fin = await run('06_community_monitor.json', 'Finalize Posts', { input: [{ candidates: [{ content: { parts: [{ text: 'Here is how...' }] } }] }, { error: 'x' }], nodes: { 'Build Reply Prompts': rp } });
  assert.equal(fin[0].suggested_reply, 'Here is how...'); assert.equal(fin[1].suggested_reply, ''); assert.equal(fin[0].gemini_body, undefined);
  const hot = await run('06_community_monitor.json', 'Hot Post Alert', { input: fin, nodes: { Config: [cfg] } });
  assert.equal(hot.length, 1); ok('reply drafts attached, hot-post alert');

  // ---------- 07 ----------
  console.log('07 digest');
  const sheet = [
    { ...base, id: '1', status: 'replied', notes: 'Reply: yes <b>please</b>', thread_id: 't', sent_count: 1 },
    { ...base, id: '2', status: 'drafted', score: 85, sent_count: 0 },
    { ...base, id: '3', status: 'sent', score: 90, sent_count: 1, loom_done: '' },
    { ...base, id: '4', status: 'fu1_drafted', score: 70, sent_count: 1, linkedin_done: 'yes' },
    { id: '5', status: 'opt_out', sent_count: 2 },
    {},
  ];
  const dig = await run('07_daily_digest.json', 'Build Digest', { input: [], nodes: { Config: [cfg], 'Read Leads': sheet, 'Read Community': [{ id: 'reddit_r1', title: 'Need bot', url: 'u', found_at: new Date().toISOString(), intent_score: 100, source: 'reddit', subreddit: 'forhire', suggested_reply: 'hi' }] } });
  const d = decode(dig[0].request.raw);
  assert.match(d.head, /text\/html/); assert.match(d.head, /1 replies, 2 drafts/);
  assert.match(d.body, /yes &lt;b&gt;please/); assert.match(d.body, /reply rate <b>25%<\/b>/);
  ok('digest renders, escapes HTML, funnel math right');

  console.log('\nALL TESTS PASSED');
})().catch(e => { console.error('FAIL:', e.message); console.error(e.stack.split('\n').slice(1, 4).join('\n')); process.exit(1); });
