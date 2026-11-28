// Runs Code-node JS from the built workflow JSON with stubbed n8n globals.
const fs = require('fs');
const path = require('path');
const WF = path.join(__dirname, '..', '..', 'n8n', 'workflows');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function nodeCode(file, name) {
  const wf = JSON.parse(fs.readFileSync(path.join(WF, file), 'utf8'));
  const n = wf.nodes.find(n => n.name === name);
  if (!n) throw new Error('no node ' + name);
  return n.parameters.jsCode;
}

const items = (arr) => arr.map(json => ({ json }));

async function run(file, name, { input = [], nodes = {}, http } = {}) {
  const code = nodeCode(file, name);
  const $input = { all: () => items(input), first: () => items(input)[0] };
  const $ = (n) => {
    if (!(n in nodes)) throw new Error('missing $(' + n + ')');
    const data = items(nodes[n]);
    return { all: () => data, first: () => data[0] };
  };
  const ctx = { helpers: { httpRequest: http || (async () => { throw new Error('no http'); }) } };
  const fn = new AsyncFunction('$input', '$', code);
  return (await fn.call(ctx, $input, $)).map(i => i.json);
}

module.exports = { run, nodeCode };
