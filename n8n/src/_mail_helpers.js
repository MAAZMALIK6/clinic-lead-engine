// --- shared mail helpers (prepended by tools/build_workflows.py) ---
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const b64url = (s) => b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const mimeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

// Builds a base64url RFC 2822 message for the Gmail API.
const buildRaw = ({ to, subject, body, html = false, inReplyTo = '' }) => {
  const headers = [
    `To: ${to}`,
    `Subject: ${mimeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: text/${html ? 'html' : 'plain'}; charset="UTF-8"`,
    'Content-Transfer-Encoding: base64',
  ];
  if (inReplyTo) headers.push(`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`);
  return b64url(headers.join('\r\n') + '\r\n\r\n' + b64(body).replace(/(.{76})/g, '$1\r\n'));
};

// "Bright Smile Dental - Dr. Jane Doe, DDS" -> "Bright Smile Dental"
const shortName = (business) =>
  String(business || '')
    .split(/\s+[-|–—:]\s+|\s*\|\s*/)[0]
    .replace(/,?\s+(llc|ltd|inc|pllc|pc|p\.c\.|dds|dmd)\.?$/i, '')
    .trim() || 'there';

const greeting = (lead) => `Hi ${shortName(lead.business)} team,`;

const signature = (cfg) =>
  [
    cfg.SENDER_NAME,
    `${cfg.SENDER_TITLE} · ${cfg.PORTFOLIO_URL}`,
    cfg.POSTAL_ADDRESS,
    '',
    "If this isn't relevant, just reply \"no\" and I won't follow up.",
  ].join('\n');

// Safety net for copy written before the "I, not we" rule (or if the model slips): solo-freelancer voice.
const FIRST_PERSON = [
  [/\bwe are\b/gi, 'I am'], [/\bwe're\b/gi, "I'm"], [/\bwe've\b/gi, "I've"], [/\bwe'll\b/gi, "I'll"], [/\bwe'd\b/gi, "I'd"],
  [/\bwe have\b/gi, 'I have'], [/\bwe\b/gi, 'I'], [/\bourselves\b/gi, 'myself'], [/\bours\b/gi, 'mine'], [/\bour\b/gi, 'my'],
  [/\b(with|for|to|from|let|contact|reach|tell|show|give|join) us\b/gi, '$1 me'],
];
const firstPerson = (text) => {
  let s = String(text || '');
  for (const [re, to] of FIRST_PERSON) {
    s = s.replace(re, (m, ...g) => {
      const out = to.replace('$1', typeof g[0] === 'string' ? g[0] : '');
      return m[0] === m[0].toUpperCase() ? out[0].toUpperCase() + out.slice(1) : out;
    });
  }
  return s;
};

const isoDate = (d) => new Date(d).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(d).getTime() + n * 864e5);
const isTrue = (v) => String(v).trim().toLowerCase() === 'true';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
// --- end shared mail helpers ---
