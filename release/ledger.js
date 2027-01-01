'use strict';
// Run with --write only for an intentional, reviewed ledger revision.
const { readLedger } = require('../server/acceptance');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function generate(dir = __dirname, write = false) {
  const { items, legacy, version, legacyVersion } = readLedger(dir);
  const fields = Object.keys(items[0]).filter(key => !['route','destination'].includes(key));
  const pending = items.filter(item => item.status !== 'verified');
  const encode = s => /[",\r\n]/.test(s) ? '"' + s.replaceAll('"','""') + '"' : s;
  const lines = [fields, ...pending.map(row => fields.map(key => row[key]))];
  const snapshot = {schema:1, version, legacyVersion, legacyCount:legacy.length,
    statuses:Object.fromEntries(items.map(row => [row.id,row.status]))};
  for (const [file, content] of [
    ['open.csv','\uFEFF' + lines.map(line => line.map(encode).join(',')).join('\n')+'\n'],
    ['ledger-v1.json', JSON.stringify(snapshot,null,2)+'\n']
  ]) {
    const target = path.join(dir,file);
    if (write) fs.writeFileSync(target,content);
    else assert.ok(fs.readFileSync(target,'utf8')===content,'Stale '+file);
  }
  return snapshot;
}
if (require.main === module) generate(__dirname,process.argv.includes('--write'));
module.exports = generate;
