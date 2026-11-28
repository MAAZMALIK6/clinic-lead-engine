// Leads whose Gmail thread still needs watching: drafted, sent or mid-sequence.
const ACTIVE = /^(drafted|sent|fu[1-3]_(drafted|sent))$/;
return $input.all()
  .map(i => i.json)
  .filter(r => r.thread_id && ACTIVE.test(r.status))
  .map(json => ({ json }));
