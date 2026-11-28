// Reads each Gmail thread and works out where the lead stands from the thread itself:
// still a draft, sent and waiting, replied, opted out, bounced, or due a follow-up.
const cfg = $('Config').first().json;
const autoSend = isTrue(cfg.AUTO_SEND);
const days = String(cfg.FOLLOWUP_DAYS || '3,4,7').split(',').map(Number);
const leads = $('Select Active').all().map(i => i.json);
const now = new Date();

const OPT_OUT = /^\s*no\b|unsubscribe|remove me|\bstop\b|not interested|no,? thanks|no thank you|don'?t (email|contact)|take me off/i;
const BOUNCE_FROM = /mailer-daemon|postmaster/i;
const BOUNCE_SUBJECT = /delivery status notification|undeliverable|delivery has failed|returned mail|failure notice/i;

const ANGLE_LINE = {
  voice_receptionist: 'In short: an AI receptionist that picks up when your front desk can\'t (after hours, lunch, busy mornings), answers the common questions and books the appointment or takes a callback request.',
  whatsapp_bot: 'In short: a WhatsApp assistant that replies to patient messages straight away, answers price, hours and treatment questions, books consultations and hands anything tricky to your team.',
  lead_crm: 'In short: every enquiry from your website, forms and ads gets an instant reply, gets qualified, and lands in your CRM with a follow-up, so nobody slips through.',
};

const followUpBody = (step, lead) => {
  const niche = lead.niche === 'med spa' ? 'clinic' : 'practice';
  const sig = signature(cfg);
  if (step === 1) {
    return `${greeting(lead)}\n\nJust bumping my note below in case it got buried.\n\n${ANGLE_LINE[lead.angle] || ANGLE_LINE.voice_receptionist}\n\nI can send a 90-second demo so you can see it handle a real patient. Want me to?\n\n${sig}`;
  }
  if (step === 2) {
    return `${greeting(lead)}\n\nI'm building my first few clinic case studies, so I'm offering one ${niche} in ${lead.city} a free 7-day pilot: I set it up on your real number/inbox, you watch how it handles patients, and you only pay if you want to keep it.\n\nWould a 15-minute call this week be worth it?\n\n${sig}`;
  }
  return `${greeting(lead)}\n\nI'll stop here so I don't clutter your inbox. If missed calls or slow replies ever become a headache, just reply to this email and I'll send the demo over.\n\nAll the best to you and the team.\n\n${sig}`;
};

const header = (m, name) =>
  ((m.payload && m.payload.headers) || []).find(h => h.name.toLowerCase() === name.toLowerCase())?.value || '';
const byDate = (a, b) => Number(a.internalDate) - Number(b.internalDate);

return $input.all().map((item, i) => {
  const lead = leads[i];
  const t = item.json;
  const row = { id: lead.id, updated_at: now.toISOString() };

  if (t.error || !Array.isArray(t.messages)) {
    // A drafted lead whose draft you deleted means you chose not to send it.
    if (lead.status === 'drafted') Object.assign(row, { status: 'skipped', notes: 'draft deleted in Gmail' });
    else row.notes = 'thread not found: ' + JSON.stringify(t.error || '').slice(0, 200);
    return { json: row };
  }

  const msgs = [...t.messages].sort(byDate);
  const has = (m, label) => (m.labelIds || []).includes(label);
  const sent = msgs.filter(m => has(m, 'SENT'));
  const drafts = msgs.filter(m => has(m, 'DRAFT'));
  const inbound = msgs.filter(m => !has(m, 'SENT') && !has(m, 'DRAFT'));
  const lastSent = sent[sent.length - 1];

  row.sent_count = sent.length;
  if (lastSent) {
    row.last_touch = isoDate(Number(lastSent.internalDate));
    row.last_message_id = header(lastSent, 'Message-ID');
  }

  const isBounce = (m) => BOUNCE_FROM.test(header(m, 'From')) || BOUNCE_SUBJECT.test(header(m, 'Subject'));
  const human = inbound.filter(m => !isBounce(m));
  if (human.length) {
    const reply = human[human.length - 1];
    row.status = human.some(m => OPT_OUT.test(m.snippet || '')) ? 'opt_out' : 'replied';
    row.notes = 'Reply: ' + String(reply.snippet || '').slice(0, 250);
    row.next_touch = '';
    row._alert = row.status === 'replied';
    return { json: row };
  }
  if (inbound.length) {
    Object.assign(row, { status: 'bounced', next_touch: '', notes: 'email bounced, try contact page or phone' });
    return { json: row };
  }

  if (drafts.length || !sent.length) {
    row.status = sent.length ? `fu${sent.length}_drafted` : 'drafted';
    return { json: row };
  }

  row.status = sent.length === 1 ? 'sent' : `fu${sent.length - 1}_sent`;
  const wait = days[sent.length - 1];
  if (wait === undefined) {
    Object.assign(row, { status: 'no_reply', next_touch: '' });
    return { json: row };
  }

  const due = addDays(Number(lastSent.internalDate), wait);
  row.next_touch = isoDate(due);
  if (due > now) return { json: row };

  const step = sent.length;
  const subject = 'Re: ' + header(sent[0], 'Subject').replace(/^(re:\s*)+/i, '');
  const raw = buildRaw({
    to: lead.email,
    subject,
    body: followUpBody(step, lead),
    inReplyTo: row.last_message_id,
  });
  row._action = 'followup';
  row._step = step;
  row._endpoint = autoSend ? `${GMAIL}/messages/send` : `${GMAIL}/drafts`;
  row._request = autoSend ? { raw, threadId: lead.thread_id } : { message: { raw, threadId: lead.thread_id } };
  return { json: row };
});
