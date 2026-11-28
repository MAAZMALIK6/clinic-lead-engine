// Emails you straight away when someone is clearly looking to hire.
const cfg = $('Config').first().json;
const hot = $input.all().map(i => i.json).filter(p => Number(p.intent_score) >= 80);
if (!hot.length) return [];

const body = hot
  .map(p => `• [${p.source}${p.subreddit ? ' r/' + p.subreddit : ''}] ${p.title}\n  ${p.url}\n\n  Suggested reply:\n  ${String(p.suggested_reply).replace(/\n/g, '\n  ')}`)
  .join('\n\n----\n\n');

return [{
  json: {
    request: {
      raw: buildRaw({
        to: cfg.ALERT_EMAIL,
        subject: `${hot.length} people asking for automation help`,
        body: `Reply early. The first helpful answer usually gets the DM.\n\n${body}`,
      }),
    },
  },
}];
