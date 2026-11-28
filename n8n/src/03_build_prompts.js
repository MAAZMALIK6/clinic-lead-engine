// Builds one Gemini request per enriched lead. The model scores the lead, picks
// which demo to lead with, and writes the email, LinkedIn message and Loom script.
// Leads that hit a temporary Gemini error last time (ai_error) are retried.
const cfg = $('Config').first().json;
const batch = Number(cfg.QUALIFY_BATCH) || 25;
const leads = $input.all().map(i => i.json).filter(r => r.id && ['enriched', 'ai_error'].includes(r.status)).slice(0, batch);

const SYSTEM = `You write cold outreach for ${cfg.SENDER_NAME}, a freelance AI automation developer who builds:
- AI voice receptionists that answer calls after hours or when the front desk is busy, answer FAQs and book or capture callbacks
- WhatsApp AI assistants that reply to patient messages instantly, answer treatment/price/hours questions and book consultations
- Lead and CRM automation (n8n + HubSpot or similar) that replies to every web/ads enquiry instantly, qualifies it and schedules follow-ups

${cfg.SENDER_NAME} has working demos of all three but no clinic clients yet, so NEVER claim or imply past clients, results, case studies or statistics.
${cfg.SENDER_NAME} works alone: always write in the first person singular ("I", "my", "me"), never "we", "our", "us" or "my team".
Write like a real person writing to one clinic: plain, specific, short, calm. Use only the facts provided about the clinic; never invent details.
Banned: revolutionize, game-changer, cutting-edge, leverage, unlock, seamless, elevate, supercharge, transform, "I hope this finds you well", emojis, exclamation marks, links.`;

const angleRules = `Choose angle:
- "voice_receptionist": reviews mention missed calls, voicemail, hold times, slow callbacks or an overwhelmed front desk; also the default for dental clinics outside the GCC.
- "whatsapp_bot": region is GCC, or the site links to WhatsApp but has no chat tool, or the clinic clearly takes enquiries by message.
- "lead_crm": med spa / aesthetics clinics that run ads or consultation forms, or already use HubSpot/GoHighLevel, where enquiry follow-up matters most.`;

const buildPrompt = (lead) => {
  const facts = {
    business: lead.business, niche: lead.niche, city: lead.city, country: lead.country, region: lead.region,
    rating: lead.rating, review_count: lead.review_count,
    has_online_booking: lead.has_online_booking, booking_tool: lead.booking_tool,
    has_chat_widget: lead.has_chat_widget, chat_tool: lead.chat_tool, has_whatsapp_link: lead.has_whatsapp_link,
    tech_signals: lead.tech_signals, pain_signals_from_reviews: lead.pain_signals,
    review_excerpts: String(lead.reviews_snippet || '').slice(0, 1500),
  };
  const spelling = ['UK/IE/EU', 'ANZ'].includes(lead.region) ? 'Use British spelling.' : 'Use American spelling.';

  return `Clinic data (JSON):
${JSON.stringify(facts, null, 2)}

${angleRules}

Write:
- llm_score (0-100): how likely this clinic has the problem the angle solves AND is an independent practice that could say yes to a small freelancer. Big chains, corporate groups or clinics that already run a chatbot/AI phone tool score low.
- score_reason: one sentence, factual.
- first_line: one sentence that opens the email by referencing ONE specific, observed detail (a review theme, no online booking, no chat on the site, WhatsApp link with no assistant). Never quote a negative review word for word; paraphrase gently and never sound accusatory.
- email_subject: 2-5 plain words, lowercase is fine, no clickbait, no question marks.
- email_body: 50-90 words that continue AFTER first_line (do not repeat it, no greeting, no sign-off). Say what you would set up for them in one or two sentences, mention you have a short demo, and end with a low-pressure yes/no question such as offering to send a 90-second demo video. No links.
- linkedin_note: a LinkedIn DM under 450 characters for the owner or practice manager, sent after they accept a connection. Friendly, specific, no pitch-slap, ends with a question.
- loom_script: a 60-90 second Loom script with timestamps: [0:00] personal hello + what you noticed on their site/reviews, [0:15] the gap and what it costs them, [0:30] show the matching demo video, [1:00] what a free 7-day pilot would look like, [1:15] simple ask.
${spelling}`;
};

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    llm_score: { type: 'INTEGER' },
    angle: { type: 'STRING', enum: ['voice_receptionist', 'whatsapp_bot', 'lead_crm'] },
    score_reason: { type: 'STRING' },
    first_line: { type: 'STRING' },
    email_subject: { type: 'STRING' },
    email_body: { type: 'STRING' },
    linkedin_note: { type: 'STRING' },
    loom_script: { type: 'STRING' },
  },
  required: ['llm_score', 'angle', 'score_reason', 'first_line', 'email_subject', 'email_body', 'linkedin_note', 'loom_script'],
};

return leads.map(lead => ({
  json: {
    ...lead,
    gemini_body: {
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: buildPrompt(lead) }] }],
      generationConfig: { temperature: 0.7, responseMimeType: 'application/json', responseSchema: SCHEMA },
    },
  },
}));
