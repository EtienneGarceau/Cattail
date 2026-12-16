// Generate the offline field guide from the same fixture checked by replay.mjs.
// The page illustrates the snapshots. The CLI is the independent verifier.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const path = f => new URL(f, import.meta.url);
const read = f => readFileSync(path(f), 'utf8');
const json = f => JSON.parse(read('proof/' + f + '.json'));
const source = JSON.parse(read('bids/pricing/SKILL.md').trim().split('\n').at(-1));
const atlas = json('atlas');
const receipt = json('complete.verify');
const pin = json('pin');
assert.equal(receipt.ok, true);
assert.equal(receipt.byteSha256, pin.sha256);
assert.equal(pin.sha256, createHash('sha256').update(readFileSync(path('proof/skills.v5'))).digest('hex'));
assert.equal(receipt.stateRoot, pin.stateRoot);
assert.equal(source.revision, atlas.revision);
assert.equal(source.project, atlas.project);
const template = read('guide.template');
const data = JSON.stringify({ atlas, source, receipt }).replaceAll('<','\\u003c');
const html = template.replace('/*case-data*/', () => data);
assert(html.includes(data));
if (process.argv.includes('--check')) {
  assert(read('lab.html') === html, 'lab.html is stale. Run node lab.mjs after reviewing changes.');
  console.log('Offline guide matches the archived case.');
} else writeFileSync(path('lab.html'), html);
