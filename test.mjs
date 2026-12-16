import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compare, decision, check } from './rank.mjs';

// These deliberately edited cases are unit tests of the host logic only.
// replay.mjs independently checks the unmodified cards through Knolo.
function fixture(edit = () => {}) {
  const names = ['pricing', 'scope'];
  const original = names.map(name => {
    const text = readFileSync(new URL('bids/' + name + '/SKILL.md', import.meta.url), 'utf8');
    return JSON.parse(text.trim().split('\n').at(-1));
  });
  edit(...original);
  return original.map((card, i) => {
    const excerpt = 'source: bids/' + names[i] + '/SKILL.md\n' + JSON.stringify(card);
    return { excerpt, start:0, end:Buffer.byteLength(excerpt) };
  });
}

test('reordering offers and search hits leaves the bands unchanged', () => {
  const swap = fixture(tab => tab.rows.reverse()).reverse();
  assert.deepEqual(compare(swap), compare(fixture()));
});

test('a tied low price holds for review without a name-based tiebreaker', () => {
  const table = compare(fixture(tab => tab.rows[0][2]--));
  const answer = decision(table,1095000,'test');
  assert.equal(answer.status, 'HOLD_TIE');
  assert.deepEqual(answer.leaders, ['Alder','Birch']);
  assert.equal(answer.runnerUp, answer.low);
  assert.equal(answer.runnerUpFits, true);
});

test('free additions deepen the common scope immediately', () => {
  const table = compare(fixture(tab => tab.rows[0] = ['Alder',0,0,0]));
  assert.equal(table.bands.length, 1);
  assert.deepEqual(decision(table,0,'test').scope,['base','shade','seating']);
});

test('a cheaper late alternate cannot be purchased by skipping the earlier one', () => {
  const answer = decision(compare(fixture()),1010300,'test');
  assert.deepEqual(answer.scope,['base']);
});

test('hold on missing, duplicate, or truncated sources and mismatched project or revision', () => {
  const [price,scope] = fixture();
  for (const hits of [[price],[scope],[price,price,scope],[{...price,end:price.end - 1},scope],
    fixture(tab => tab.revision--), fixture(tab => tab.project = 'other'), fixture(tab => tab.columns.reverse()),
    fixture((tab,rule) => rule.inclusive = false)]) {
    assert.throws(() => compare(hits));
  }
});

test('hold on omitted or duplicate bidders and incomplete prices', () => {
  for (const edit of [tab => tab.rows.pop(), tab => tab.rows[0][0] = 'Birch', tab => tab.rows[0].pop()]) {
    assert.throws(() => compare(fixture(edit)));
  }
});

test('negative, fractional, absent, unsafe and string amounts cannot be silently coerced', () => {
  for (const bad of [-1, 0.5, null, Number.MAX_SAFE_INTEGER+1, '100', false]) {
    assert.throws(() => compare(fixture(tab => tab.rows[1][1] = bad)));
    assert.throws(() => decision(compare(fixture()),bad,'test'));
  }
  assert.throws(() => compare(fixture(tab => tab.rows[1][1] = Number.MAX_SAFE_INTEGER)));
});

test('compare against the caller’s cap, project, revision and verified citation even inside one band', () => {
  const hits = fixture();
  const request = { project:'CT08', revision:2, cap:1095000 };
  const answer = decision(compare(hits), request.cap, 'test');
  check(answer, hits, request, 'test');
  for (const change of [{ project:'other' },{ revision:1 },{ cap:1095001 }]) {
    assert.throws(() => check(answer,hits,{...request,...change},'test'));
  }
  assert.throws(() => check(answer,hits,request,'other'));
});

test('all two-bid schedules with 0, 1 or 2 cent increments agree with a direct search', () => {
  // 3^6 tables cover all patterns of ties, exact fits and zero-cost alternates
  // within this small domain. No assumption about strictly increasing totals.
  for (let i = 0; i < 729; i++) {
    const [a,b,c,d,e,f] = i.toString(3).padStart(6,'0').split('').map(Number);
    const table = compare(fixture(tab => tab.rows = [['Alder', a,b,c], ['Birch',d,e,f]]));
    const scenarios = [[a,d], [a+b,d+e], [a+b+c,d+e+f]];
    for (let cap = 0; cap <= 6; cap++) {
      let depth = 0, low = null, leaders = [], next = null;
      for (const [k,[left,right]] of scenarios.entries()) {
        if (left > cap && right > cap) continue;
        depth = k+1;
        low = Math.min(left,right);
        next = Math.max(left,right);
        leaders = left === right ? ['Alder','Birch'] : [left < right ? 'Alder' : 'Birch'];
      }
      const answer = decision(table, cap, 'test');
      assert.equal(answer.scope.length, depth);
      assert.deepEqual(answer.leaders, leaders);
      assert.equal(answer.low, low);
      assert.equal(answer.runnerUp, next);
      assert.equal(answer.runnerUpFits, next !== null && next <= cap);
      assert.equal(answer.status, ['NO_AFFORDABLE_SCOPE','PRICE_LEADER','HOLD_TIE'][leaders.length]);
    }
  }
});
