// Independent test for this fixed exercise. Enumerate each allowed offer at
// each cap without using the threshold algorithm to compute the expectation.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { decision } from './rank.mjs';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8').trim();
const tab = JSON.parse(read('bids/pricing/SKILL.md').split('\n').at(-1));
const rule = JSON.parse(read('bids/scope/SKILL.md').split('\n').at(-1));
const data = JSON.parse(read('proof/atlas.json'));
const atlas = data.bands ? data : data.table;
assert.equal(rule.rule, 'longest-affordable-prefix-v1');
assert.equal(rule.inclusive, true);
assert.deepEqual(tab.columns, ['base', 'shade', 'seating']);
assert.deepEqual(tab.columns, rule.columns);
assert.deepEqual(tab.rows.map(r => r[0]), rule.bidders);
assert.equal(tab.unit, 'cent');
assert.equal(tab.project, atlas.project);
assert.equal(tab.revision, atlas.revision);
const offers = tab.rows.flatMap(([bidder,base,shade,seating]) => [
  { bidder, depth: 1, total: base },
  { bidder, depth: 2, total: base + shade },
  { bidder, depth: 3, total: base + shade + seating }
]);
const max = Math.max(...offers.map(o => o.total));
assert.equal(max, 1095300);
const runs = [];
let mismatches = 0;
for (let cap = 0; cap <= max; cap++) {
  let best = null;
  for (const offer of offers) {
    if (offer.total > cap) continue;
    if (!best || offer.depth > best.depth ||
        (offer.depth === best.depth && offer.total < best.total)) best = offer;
  }
  // The fixed example has two distinct prices at each depth.
  const second = best ? offers.find(o => o.depth === best.depth && o.bidder !== best.bidder) : null;
  const depth = best?.depth ?? 0, lead = best?.bidder ?? null;
  const actual = decision(atlas, cap, 'test-only');
  if (actual.cap !== cap || actual.scope.length !== depth ||
      actual.status !== (best ? 'PRICE_LEADER' : 'NO_AFFORDABLE_SCOPE') ||
      actual.scope.some((item, i) => item !== tab.columns[i]) ||
      actual.leaders.length !== Number(best !== null) ||
      (actual.leaders[0] ?? null) !== lead || actual.low !== (best?.total ?? null) ||
      actual.runnerUp !== (second?.total ?? null) ||
      actual.runnerUpFits !== (!!second && second.total <= cap)) {
    if (!mismatches++) console.error({cap, best, second, actual});
  }
  const last = runs.at(-1);
  if (!last || last.lead !== lead || last.depth !== depth) runs.push({from:cap, lead, depth});
}
assert.equal(mismatches, 0);
assert.deepEqual(runs, atlas.bands.map(b => ({from:b.from, lead:b.leaders[0] ?? null, depth:b.scope.length})));
for (const [i, run] of runs.entries()) {
  assert.equal(atlas.bands[i].to, i + 1 === runs.length ? null : runs[i+1].from - 1);
}
assert.equal(runs[3].from - runs[2].from, 101);
assert.deepEqual(decision(atlas, Number.MAX_SAFE_INTEGER, 'test-only').leaders, ['Alder']);
console.log('Oracle checked', max+1, 'caps from zero through the largest offer. No mismatches.');
