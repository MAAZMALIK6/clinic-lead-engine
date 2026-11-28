// Only the leads due a follow-up today.
return $input.all()
  .filter(i => i.json._action === 'followup')
  .map(i => ({ json: { id: i.json.id, step: i.json._step, endpoint: i.json._endpoint, request: i.json._request } }));
