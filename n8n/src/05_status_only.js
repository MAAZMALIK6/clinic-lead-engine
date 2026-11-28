// Every other lead: just write its new status back to the sheet.
return $input.all()
  .filter(i => i.json._action !== 'followup')
  .map(i => {
    const row = { ...i.json };
    for (const k of Object.keys(row)) if (k.startsWith('_')) delete row[k];
    return { json: row };
  });
