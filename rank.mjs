// The caller verifies the retrieval first. A valid search can be insufficient.
import assert from 'node:assert/strict';

function cents(x) {
  assert(Number.isSafeInteger(x) && x >= 0, 'missing or unsafe price/cap');
  return x;
}

function card(hits, name) {
  const [hit, extra] = hits.filter(h => h.excerpt.startsWith('source: bids/' + name + '/SKILL.md\n'));
  assert(hit && !extra, 'need exactly one ' + name + ' card');
  assert.equal(Buffer.byteLength(hit.excerpt), hit.end - hit.start, 'truncated card');
  return JSON.parse(hit.excerpt.trim().split('\n').at(-1));
}

// Bind the input universe to an independent roster. A missing bidder is not a zero.
export function compare(hits) {
  const rule = card(hits, 'scope');
  const tab = card(hits, 'pricing');
  assert.equal(hits.length, 2);
  assert.equal(rule.rule, 'longest-affordable-prefix-v1');
  assert.equal(rule.inclusive, true);
  assert.equal(tab.unit, 'cent');
  assert(typeof rule.project === 'string' && rule.project.trim());
  assert(Number.isSafeInteger(rule.revision) && rule.revision > 0);
  assert.equal(tab.project, rule.project);
  assert.equal(tab.revision, rule.revision);
  assert.deepEqual(tab.columns, rule.columns);
  assert.equal(tab.columns[0], 'base');
  for (const name of [...rule.bidders, ...tab.columns]) {
    assert(typeof name === 'string' && name.trim().length > 0);
  }
  assert(tab.columns.length > 0 && new Set(tab.columns).size === tab.columns.length);
  assert(rule.bidders.length > 0 && new Set(rule.bidders).size === rule.bidders.length);
  assert.deepEqual(tab.rows.map(row => row[0]).sort(), [...rule.bidders].sort());

  const rows = tab.rows.map(([name, ...prices]) => {
    assert.equal(prices.length, rule.columns.length, 'missing price');
    let total = 0;
    return { name, totals: prices.map(p => total = cents(total + cents(p))) };
  });

  // Each interval ends just before a deeper common scope becomes affordable.
  // Nonnegative additions make the thresholds monotone. Collapse zero-width states.
  const bands = [{ from: 0, scope: [], low: null, leaders: [], other: null }];
  for (const [i] of rule.columns.entries()) {
    const low = Math.min(...rows.map(r => r.totals[i]));
    const leaders = rows.filter(r => r.totals[i] === low).map(r => r.name).sort();
    const other = rows.filter(r => r.totals[i] > low).map(r => r.totals[i]).sort((a,b) => a-b)[0] ?? null;
    if (bands.at(-1).from === low) bands.pop();
    bands.push({ from: low, scope: rule.columns.slice(0, i + 1), low, leaders, other });
  }
  for (const [i, band] of bands.entries()) {
    band.to = i + 1 < bands.length ? bands[i+1].from - 1 : null;
  }
  return { project: rule.project, revision: rule.revision, bands };
}

export function decision(table, cap, citation) {
  cents(cap);
  const { from, to, scope, low, leaders, other } = table.bands.findLast(b => b.from <= cap);
  const status = leaders.length === 0 ? 'NO_AFFORDABLE_SCOPE' : leaders.length === 1 ? 'PRICE_LEADER' : 'HOLD_TIE';
  return { citation, project: table.project, revision: table.revision, cap, status, scope, low, leaders,
    runnerUp: leaders.length > 1 ? low : other,
    runnerUpFits: leaders.length > 1 || (other !== null && other <= cap),
    scopeAndLeaderInterval: [from, to] };
}

// A receipt binds the search, not the host's cap or the model's arithmetic.
export function check(candidate, hits, request, verifiedCitation) {
  const table = compare(hits);
  assert.equal(table.project, request.project, 'wrong project');
  assert.equal(table.revision, request.revision, 'wrong revision');
  assert.deepEqual(candidate, decision(table, request.cap, verifiedCitation));
}
