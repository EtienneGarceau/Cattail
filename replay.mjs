// Rebuild the image from the two public cards in an isolated home, replay
// the archived queries against MCP, then judge claims independently.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { compare, decision, check } from './rank.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'cattail-'));
const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH, ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) };
const opts = { env, cwd: home };
const record = process.argv[2] === '--record';
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const proof = f => join(root, 'proof', f);
const bin = (pkg, command) => join(root, 'node_modules', '@knolo', pkg, 'bin', command + '.mjs');
const run = (file, ...args) => execFileSync(process.execPath, [file, ...args], { ...opts, encoding: 'utf8', timeout: 30000 });
const box = (...args) => run(bin('box', 'knolo-box'), ...args);
const cli = (...args) => run(bin('cli', 'knolo'), ...args);
const sha = data => createHash('sha256').update(data).digest('hex');

function snapshot(file, actual) {
  if (record) writeFileSync(proof(file), JSON.stringify(actual, null, 2) + '\n', { flag: 'wx' });
  assert.deepEqual(actual, read(proof(file)), 'fixture differs: ' + file);
}

// Wait for each response instead of closing stdin on a timer.
async function withServer(config, work) {
  const child = spawn(process.execPath, [bin('mcp','knolo-mcp'), '--config', config], { ...opts, stdio: ['pipe','pipe','inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const watchdog = setTimeout(() => child.kill(), 30000);
  let serial = 0;
  async function call(method, params) {
    const id = ++serial;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    for (;;) {
      const line = await lines.next();
      assert(!line.done, 'MCP stopped before answering ' + method);
      const message = JSON.parse(line.value);
      if (message.id !== id) continue;
      assert(!message.error && !message.result.isError, line.value);
      return message.result;
    }
  }
  try {
    await call('initialize', { protocolVersion:'2025-11-25', capabilities:{}, clientInfo:{ name:'cattail', version:'1' } });
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    await work(async query => {
      const result = await call('tools/call', { name:'knolo_search', arguments:{ query } });
      return JSON.parse(result.content[0].text);
    });
  } finally {
    clearTimeout(watchdog);
    child.stdin.end();
    child.kill();
  }
}

function build() {
  const config = join(home, 'box.json');
  const output = join(home, '.knolo', 'box');
  const managed = join(home, 'managed');
  mkdirSync(managed);
  box('init','--config', config,'--skills',join(root,'bids'),'--managed-skills',managed,'--agent','publisher');
  box('build', '--config', config);
  const pins = read(join(output, 'pins.json'));
  assert.deepEqual(Object.keys(pins.scopes), ['skills']);
  assert.deepEqual(pins.skipped, []);
  const { sha256, stateRoot } = pins.scopes.skills;
  snapshot('pin.json', { sha256, stateRoot });
  snapshot('policy.json', read(join(output, 'policy.json')));
  const image = readFileSync(join(output, 'skills.v5'));
  if (record) writeFileSync(proof('skills.v5'), image, {flag:'wx'});
  assert.equal(sha(image), sha256);
  assert(image.equals(readFileSync(proof('skills.v5'))), 'local rebuild differs from supplied image');
  cli('verify',proof('skills.v5'));
  const mount = join(home, 'mcp.json');
  const audit = join(home,'audit');
  mkdirSync(audit);
  cli('mount','add','sha256:' + sha256,'--path',proof('skills.v5'),'--policy',proof('policy.json'),
    '--config',mount,'--id','skills','--agent','reviewer','--audit-dir',audit);
  return mount;
}

function verify(label, query, result, mount) {
  const { hits, receipts } = result;
  assert.equal(receipts.length, 1);
  const fresh = join(home, label + '.json');
  cli('receipt','export',receipts[0].receiptId,'--config',mount,'--redact','--out',fresh);
  const file = proof(label + '.receipt.json');
  if (record) writeFileSync(file, readFileSync(fresh), {flag:'wx'});
  const attest = (verb, f) => JSON.parse(cli('receipt',verb,f,'--pack',proof('skills.v5')));
  const validated = attest('verify', file);
  assert.equal(validated.ok, true);
  assert.equal(validated.integrity, 'record-and-replay');
  assert.equal(validated.decision, 'allow');
  assert.equal(attest('verify',fresh).ok, true);
  const cite = attest('cite', file);
  snapshot(label + '.verify.json', validated);
  snapshot(label + '.cite.json', cite);
  assert.equal(cite.bundleSha256, 'sha256-' + sha(readFileSync(file)));
  const saved = read(file).receipt;
  assert.equal(saved.query, query);
  assert.deepEqual(saved.queryResult, read(fresh).receipt.queryResult);
  assert.deepEqual(saved.returned, hits.map(({ objectId, start, end }) => ({objectId, start, end})));
  for (const hit of hits) {
    assert.equal(hit.stateRoot, cite.pack.stateRoot);
    assert.equal(hit.resultRoot, saved.queryResult.resultRoot);
    assert.equal(hit.start, 0);
    const source = /^source: bids\/(pricing|scope)\/SKILL\.md\n/.exec(hit.excerpt)?.[1];
    assert(source);
    const full = readFileSync(join(root,'bids',source,'SKILL.md'), 'utf8').trim();
    assert.equal(hit.excerpt.split('\n\n').slice(1).join('\n\n'), full);
  }
  console.log(label + ': receipt verified and cited, ' + hits.length + ' matching cards');
  return cite.bundleSha256;
}

try {
  const mount = build();
  await withServer(mount, async search => {
    for (const [label,query] of [['pricing','additions'],['scope','Addendum'],['complete','Cattail']]) {
      const result = await search(query);
      const citation = verify(label, query, result, mount);
      if (label !== 'complete') {
        assert.equal(result.hits.length, 1);
        assert.throws(() => compare(result.hits), /need exactly one/);
        console.log('  HOLD: valid retrieval, insufficient evidence');
        continue;
      }
      const table = compare(result.hits);
      const request = cap => ({ project:'CT08', revision:2, cap });
      const at = cap => decision(table, cap, citation);
      snapshot('atlas.json', table);
      const cases = [999999, 1000000, 1010300, 1094999, 1095000, 1095001, 1095100, 1095101, 1095300];
      for (const cap of cases) {
        const answer = at(cap);
        check(answer, result.hits, request(cap), citation);
        console.log('  ' + cap, answer.scope.join('+') || 'none', answer.leaders.join('=') || 'no leader', answer.low ?? '');
      }
      assert.deepEqual(at(1094999).leaders,['Alder']);
      assert.deepEqual(at(1095000).leaders,['Birch']);
      assert.deepEqual(at(1095100).leaders,['Birch']);
      assert.deepEqual(at(1095101).leaders,['Alder']);
      assert.deepEqual(at(1010300).scope,['base']);
      assert.equal(at(1095000).runnerUpFits, false);
      assert.equal(at(1095001).runnerUpFits, true);
      const stale = at(1094999);
      const skip = { ...at(1010300), scope:['base','seating'], low:1000100 };
      const wrong = { ...at(1095001), leaders:['Alder'], low:1095001 };
      for (const [candidate,cap] of [[stale,1095000],[{...stale,cap:1095000},1095000],[skip,1010300],[wrong,1095001]]) {
        assert.equal(candidate.citation, citation);
        assert.throws(() => check(candidate, result.hits, request(cap), citation), assert.AssertionError);
      }
      assert.throws(() => check(at(1095000), result.hits, { ...request(1095000), revision:3 }, citation), /wrong revision/);
      console.log('  Rejected four wrong claims and a stale revision carrying the very same valid citation.');
      if (process.argv[2] && !record) {
        assert(/^[0-9]+$/.test(process.argv[2]), 'supply cap as unsigned integer cents');
        console.log(JSON.stringify(at(Number(process.argv[2])),null,2));
      }
    }
  });
} finally {
  rmSync(home,{recursive:true,force:true});
}
