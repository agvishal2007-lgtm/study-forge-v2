const { test } = require('node:test');
const assert = require('node:assert/strict');

const rules = () => import('../src/data/timeBudgetRules.ts');
const item = (id, estimateHours) => ({ id, estimateHours });

test('valid minutes are whole and bounded; estimates never round real fractions down', async () => {
  const { parseTimeBudget, estimateMinutes, buildTimeBudgetPlan } = await rules();
  for (const value of ['', '0', '481', '-10', '25.5', '1e2', '2 5']) assert.equal(parseTimeBudget(value), null, value);
  assert.equal(parseTimeBudget(' 25 '), 25);
  assert.equal(parseTimeBudget('480'), 480);
  assert.equal(estimateMinutes(null), null);
  assert.equal(estimateMinutes(0), null);
  assert.equal(estimateMinutes(-2), null);
  assert.equal(estimateMinutes(NaN), null);
  assert.equal(estimateMinutes(Infinity), null);
  assert.equal(estimateMinutes(0.42), 26);
  assert.equal(estimateMinutes(11 / 60), 11);
  assert.equal(estimateMinutes(1 / 500), 1);
  assert.throws(() => buildTimeBudgetPlan([], NaN), RangeError);
});

test('25 minutes fits only full known estimates and explains every skipped item in priority order', async () => {
  const { buildTimeBudgetPlan } = await rules();
  const stack = [item('large', 1), item('unestimated', null), item('first', 0.25), item('too-much-left', 0.2), item('second', 10 / 60), item('repeat', null), item('repeat', 0.25)];
  const results = buildTimeBudgetPlan(stack, 25);
  assert.deepEqual(results.scheduled.map(({ item, start, end }) => [item.id, start, end]), [['first', 0, 15], ['second', 15, 25]]);
  assert.deepEqual(results.deferred.map(({ item, kind }) => [item.id, kind]),
    [['large', 'too-long'], ['unestimated', 'needs-estimate'], ['too-much-left', 'not-enough-left'], ['repeat', 'needs-estimate']]);
  assert.equal(results.used, 25);
  assert.equal(results.unused, 0);
  assert.equal(stack[3].estimateHours, 0.2, 'no work is rewritten or shortened');
});

test('unused time stays unallocated rather than inventing work, estimates, or a partial completion', async () => {
  const { buildTimeBudgetPlan } = await rules();
  const results = buildTimeBudgetPlan([item('unknown', null), item('longer', 2), item('brief', 0.05)], 25);
  assert.equal(results.used, 3);
  assert.equal(results.unused, 22);
  assert.equal(results.scheduled.length, 1);
  assert.equal(buildTimeBudgetPlan([], 25).unused, 25);
});
