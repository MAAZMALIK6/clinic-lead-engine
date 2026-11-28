// Morning email: what needs you today, in the order that wins clients fastest.
const cfg = $('Config').first().json;
const leads = $('Read Leads').all().map(i => i.json).filter(r => r.id);
const posts = $('Read Community').all().map(i => i.json).filter(r => r.id);
const now = Date.now();

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const count = (pred) => leads.filter(pred).length;
const st = (re) => (r) => re.test(r.status || '');
const byScore = (a, b) => Number(b.score) - Number(a.score);
const recent = (iso, hours) => iso && now - new Date(iso).getTime() < hours * 3600e3;

const funnel = [
  ['Found', leads.length],
  ['Email found', count(r => r.email)],
  ['Qualified (not yet emailed)', count(st(/^qualified$/))],
  ['Draft waiting for you', count(st(/_?drafted$/))],
  ['Contacted', count(r => Number(r.sent_count) > 0)],
  ['Replied', count(st(/^(replied|call|won|lost)$/))],
  ['Calls booked', count(st(/^(call|won)$/))],
  ['Won', count(st(/^won$/))],
  ['Opted out / bounced', count(st(/^(opt_out|bounced)$/))],
];
const contacted = funnel[4][1];
const replyRate = contacted ? Math.round((funnel[5][1] / contacted) * 100) : 0;

const replies = leads.filter(st(/^replied$/));
const drafts = leads.filter(st(/_?drafted$/));
const inSequence = leads.filter(st(/^(drafted|sent|fu[1-3]_(drafted|sent))$/));
const linkedin = inSequence.filter(r => !r.linkedin_done).sort(byScore).slice(0, 10);
const looms = inSequence.filter(r => Number(r.score) >= 80 && !r.loom_done).sort(byScore).slice(0, 3);
const community = posts.filter(p => recent(p.found_at, 24) && p.status !== 'done').sort((a, b) => b.intent_score - a.intent_score).slice(0, 8);

const section = (title, inner) => `<h2 style="font:600 16px sans-serif;margin:28px 0 8px">${title}</h2>${inner}`;
const empty = (msg) => `<p style="color:#666;margin:0">${msg}</p>`;
const link = (url, text) => `<a href="${esc(url)}">${esc(text)}</a>`;

let html = `<div style="font:14px/1.5 sans-serif;color:#222;max-width:680px">`;
html += `<p>Contacted <b>${contacted}</b> clinics so far · reply rate <b>${replyRate}%</b>. Target: 25 emails, 10 LinkedIn touches and 2-3 Looms a day.</p>`;

html += section(`1. Reply to these first (${replies.length})`, replies.length
  ? '<ul>' + replies.map(r => `<li><b>${esc(r.business)}</b> (${esc(r.city)}) – ${esc(r.email)}<br><i>${esc(r.notes)}</i><br>${link('https://mail.google.com/mail/u/0/#all/' + r.thread_id, 'Open thread')}</li>`).join('') + '</ul>'
  : empty('No open replies.'));

html += section(`2. Review and send Gmail drafts (${drafts.length})`, drafts.length
  ? `<p>${link('https://mail.google.com/mail/u/0/#drafts', 'Open Drafts')} — read each one, fix anything off, hit send. Top ones: ${drafts.sort(byScore).slice(0, 5).map(r => esc(r.business)).join(', ')}.</p>`
  : empty('No drafts waiting.'));

html += section(`3. LinkedIn touches (${linkedin.length})`, linkedin.length
  ? '<ol>' + linkedin.map(r => `<li><b>${esc(r.business)}</b>, ${esc(r.city)} – ${link(r.linkedin_search_url, 'find owner')}<br><span style="color:#444">${esc(firstPerson(r.linkedin_note))}</span></li>`).join('') + '</ol><p style="color:#666">Connect without a note, send the message once they accept, then put "yes" in linkedin_done.</p>'
  : empty('Nothing to do on LinkedIn today.'));

html += section(`4. Loom video audits (${looms.length})`, looms.length
  ? looms.map(r => `<p><b>${esc(r.business)}</b> – ${link(r.website, r.website)} · angle: ${esc(r.angle)}<br><pre style="white-space:pre-wrap;background:#f6f6f6;padding:8px">${esc(firstPerson(r.loom_script))}</pre></p>`).join('') + '<p style="color:#666">Reply to their email thread with the Loom link, then put "yes" in loom_done.</p>'
  : empty('No leads at 80+ waiting for a Loom.'));

html += section(`5. Community threads (${community.length})`, community.length
  ? community.map(p => `<p>${link(p.url, p.title)} <span style="color:#666">(${esc(p.source)}${p.subreddit ? ' r/' + esc(p.subreddit) : ''}, intent ${esc(p.intent_score)})</span><br><span style="color:#444">${esc(String(p.suggested_reply).slice(0, 600))}</span></p>`).join('')
  : empty('No new threads in the last 24h.'));

html += section('Funnel', '<table cellpadding="4" style="border-collapse:collapse">' +
  funnel.map(([k, v]) => `<tr><td style="border-bottom:1px solid #eee">${k}</td><td style="border-bottom:1px solid #eee;text-align:right"><b>${v}</b></td></tr>`).join('') + '</table>');
html += '</div>';

const subject = `Lead engine: ${replies.length} replies, ${drafts.length} drafts, ${linkedin.length} LinkedIn, ${community.length} threads`;
return [{ json: { request: { raw: buildRaw({ to: cfg.ALERT_EMAIL, subject, body: html, html: true }) } } }];
