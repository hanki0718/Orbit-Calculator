'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate } = require('../src/engine/calculate');
const {
  HISTORY_KEY,
  HISTORY_VIEW_KEY,
  MAX_HISTORY,
  normalizeHistoryView,
  loadHistoryView,
  saveHistoryView,
  makeHistoryEntry,
  addHistoryEntry,
  clearHistoryEntries,
  getHistorySnapshot,
  isHistoryEntry,
  loadHistory,
  saveHistory,
} = require('../src/engine/history');
const { assertCleanText, assertCleanTeX } = require('./helpers');

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map); },
  };
}

const DERIVATIVE_REQUEST = { mode: 'calculus', operation: 'derivative', input: 'atan(2x/(1-x^2))', variable: 'x', order: 1 };

test('History: entries store both snapshots and immutable operation metadata', () => {
  const result = calculate(DERIVATIVE_REQUEST);
  assert.equal(result.ok, true);
  const entry = makeHistoryEntry(result, 1700000000000);

  assert.equal(Object.isFrozen(entry), true);
  assert.equal(Object.isFrozen(entry.raw_steps), true);
  assert.equal(Object.isFrozen(entry.simplified_steps), true);
  assert.equal(Object.isFrozen(entry.previews), true);

  assert.equal(entry.operation, 'derivative');
  assert.equal(entry.operationLabel, 'Derivative');
  assert.equal(entry.order, 1);
  assert.equal(entry.bounds, null);
  assert.equal(entry.input, 'atan(2x/(1-x^2))');
  assert.equal(entry.variable, 'x');

  assert.equal(entry.raw_result, result.raw_result);
  assert.equal(entry.simplified_result, result.simplified_result);
  assert.notEqual(entry.raw_result, entry.simplified_result);
  assert.equal(entry.raw_tex, result.raw_tex);
  assert.equal(entry.simplified_tex, result.simplified_tex);
  assert.equal(entry.raw_text, result.raw_text);
  assert.equal(entry.simplified_text, result.simplified_text);
  assert.deepEqual(entry.raw_steps, result.raw_steps);
  assert.deepEqual(entry.simplified_steps, result.simplified_steps);
});

test('History: entries keep bounds, order, and input for calculus results', () => {
  const integral = calculate({ mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x', lower: '0', upper: '3' });
  const integralEntry = makeHistoryEntry(integral, 1);
  assert.deepEqual(integralEntry.bounds, { lower: '0', upper: '3' });
  assert.equal(Object.isFrozen(integralEntry.bounds), true);
  assert.equal(integralEntry.order, null);
  assert.equal(integralEntry.operation, 'integral');

  const derivative = calculate({ mode: 'calculus', operation: 'derivative', input: 'x^3*e^x', variable: 'x', order: 2 });
  const derivativeEntry = makeHistoryEntry(derivative, 2);
  assert.equal(derivativeEntry.order, 2);
  assert.equal(derivativeEntry.bounds, null);
  assert.notEqual(derivativeEntry.raw_result, derivativeEntry.simplified_result);

  const limit = calculate({ mode: 'calculus', operation: 'limit', input: 'sqrt(4x^2+5x)-2x', variable: 'x', target: '∞', direction: 'auto' });
  const limitEntry = makeHistoryEntry(limit, 3);
  assert.equal(limitEntry.target, '∞');
  assert.equal(limitEntry.direction, 'auto');
  assert.equal(limitEntry.simplified_result, '5/4');
});

test('History: changing the view reads the stored snapshot and never mutates the entry', () => {
  const result = calculate(DERIVATIVE_REQUEST);
  const entry = makeHistoryEntry(result, 1700000000000);
  const before = JSON.stringify(entry);

  const simplifiedA = getHistorySnapshot(entry, 'simplified');
  assert.equal(simplifiedA.result, entry.simplified_result);
  assert.equal(simplifiedA.tex, entry.simplified_tex);
  assert.equal(simplifiedA.text, entry.simplified_text);
  assert.equal(simplifiedA.steps, entry.simplified_steps);

  const raw = getHistorySnapshot(entry, 'raw');
  assert.equal(raw.result, entry.raw_result);
  assert.equal(raw.tex, entry.raw_tex);
  assert.equal(raw.text, entry.raw_text);
  assert.equal(raw.steps, entry.raw_steps);
  assert.notEqual(raw.tex, simplifiedA.tex);
  assert.notEqual(raw.result, simplifiedA.result);

  // Toggle back and forth several times, including invalid view values.
  for (const view of ['raw', 'simplified', 'bogus', null, undefined, 'raw', 'simplified']) {
    const snapshot = getHistorySnapshot(entry, view);
    const expected = normalizeHistoryView(view);
    assert.equal(snapshot.view, expected);
    assert.equal(snapshot.result, expected === 'raw' ? entry.raw_result : entry.simplified_result);
  }

  const simplifiedB = getHistorySnapshot(entry, 'simplified');
  assert.deepEqual(simplifiedB, simplifiedA);
  assert.equal(JSON.stringify(entry), before, 'entry must be byte-identical after view switches');
  assert.throws(() => { entry.raw_result = 'changed'; }, TypeError);
  assert.throws(() => { entry.simplified_text = 'changed'; }, TypeError);
});

test('History: switching the view does not mix results from different entries', () => {
  const atan = makeHistoryEntry(calculate(DERIVATIVE_REQUEST), 10);
  const integral = makeHistoryEntry(calculate({ mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x' }), 11);
  const linear = makeHistoryEntry(calculate({ mode: 'algebra', operation: 'solve', input: '2x+3=7' }), 12);
  const entries = [atan, integral, linear];

  const before = JSON.stringify(entries);
  const rawViews = entries.map((entry) => getHistorySnapshot(entry, 'raw'));
  const simpViews = entries.map((entry) => getHistorySnapshot(entry, 'simplified'));

  assert.equal(rawViews[0].result, atan.raw_result);
  assert.equal(simpViews[0].result, atan.simplified_result);
  assert.match(rawViews[0].tex, /4 \\cdot x\^\{2\}/);
  assert.match(rawViews[0].tex, /-x\^\{2\}\+1/);
  assert.equal(simpViews[0].tex, '\\frac{2}{x^{2}+1}');

  assert.equal(simpViews[1].tex, '\\frac{x^{3}}{3} + C');
  assert.match(simpViews[1].text, /\+ C$/);

  assert.equal(simpViews[2].text, 'x = 2');

  // Interleave views and confirm each snapshot still matches its own entry.
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    for (const view of ['raw', 'simplified']) {
      const snapshot = getHistorySnapshot(entry, view);
      const other = getHistorySnapshot(entries[(i + 1) % entries.length], view);
      assert.notEqual(snapshot.result, other.result);
      assertCleanText(snapshot.text, 'history snapshot text');
      assertCleanTeX(snapshot.tex, 'history snapshot TeX');
    }
  }
  assert.equal(JSON.stringify(entries), before);
});

test('History: add, cap, clear, and preserve newest-first order', () => {
  let entries = clearHistoryEntries();
  assert.deepEqual(entries, []);
  assert.equal(Object.isFrozen(entries), true);

  const result = calculate({ mode: 'standard', input: '1+1' });
  for (let i = 0; i < MAX_HISTORY + 5; i += 1) {
    entries = addHistoryEntry(entries, makeHistoryEntry(result, 1000 + i));
  }
  assert.equal(entries.length, MAX_HISTORY);
  assert.equal(entries[0].createdAt, 1000 + MAX_HISTORY + 4);
  assert.equal(entries.at(-1).createdAt, 1000 + 5);
  assert.equal(Object.isFrozen(entries), true);
  assert.ok(entries.every(isHistoryEntry));
});

test('History: view preference persists and defaults to Simplified', () => {
  const storage = memoryStorage();
  assert.equal(loadHistoryView(storage), 'simplified');
  assert.equal(loadHistoryView(null), 'simplified');
  assert.equal(loadHistoryView({ getItem() { throw new Error('blocked'); } }), 'simplified');

  assert.equal(saveHistoryView(storage, 'raw'), true);
  assert.equal(storage.dump()[HISTORY_VIEW_KEY], 'raw');
  assert.equal(loadHistoryView(storage), 'raw');

  assert.equal(saveHistoryView(storage, 'simplified'), true);
  assert.equal(loadHistoryView(storage), 'simplified');

  assert.equal(saveHistoryView(storage, 'nonsense'), true);
  assert.equal(loadHistoryView(storage), 'simplified');
  assert.equal(normalizeHistoryView('RAW'), 'simplified');

  const blocked = { getItem() { return 'raw'; }, setItem() { throw new Error('full'); } };
  assert.equal(saveHistoryView(blocked, 'simplified'), false);
});

test('History: entries persist across reload with both snapshots intact', () => {
  const storage = memoryStorage();
  const result = calculate({ mode: 'calculus', operation: 'limit', input: 'sqrt(4x^2+5x)-2x', variable: 'x', target: '∞', direction: 'auto' });
  const entry = makeHistoryEntry(result, 5000);

  assert.equal(saveHistory(storage, [entry]), true);
  assert.ok(storage.getItem(HISTORY_KEY));

  const loaded = loadHistory(storage);
  assert.equal(loaded.length, 1);
  assert.equal(Object.isFrozen(loaded[0]), true);
  assert.equal(loaded[0].raw_result, entry.raw_result);
  assert.equal(loaded[0].simplified_result, entry.simplified_result);
  assert.equal(loaded[0].simplified_result, '5/4');
  assert.equal(loaded[0].bounds, null);
  assert.equal(loaded[0].target, '∞');
  assert.deepEqual(getHistorySnapshot(loaded[0], 'simplified').steps, getHistorySnapshot(entry, 'simplified').steps);
  assert.equal(getHistorySnapshot(loaded[0], 'raw').tex, entry.raw_tex);
  assert.equal(getHistorySnapshot(loaded[0], 'simplified').tex, entry.simplified_tex);
  assert.equal(entry.raw_tex, entry.simplified_tex, 'this limit has the same raw and simplified value');
  assert.equal(entry.raw_text, entry.simplified_text);
  assert.equal(JSON.stringify(loaded[0]), JSON.stringify(entry));

  // A reloaded entry with distinct snapshots keeps both views separate.
  const derivative = makeHistoryEntry(calculate(DERIVATIVE_REQUEST), 5001);
  saveHistory(storage, [derivative, entry]);
  const reloaded = loadHistory(storage);
  assert.equal(reloaded.length, 2);
  assert.equal(getHistorySnapshot(reloaded[0], 'raw').tex, derivative.raw_tex);
  assert.equal(getHistorySnapshot(reloaded[0], 'simplified').tex, derivative.simplified_tex);
  assert.notEqual(getHistorySnapshot(reloaded[0], 'raw').tex, getHistorySnapshot(reloaded[0], 'simplified').tex);
  assert.equal(JSON.stringify(reloaded[0]), JSON.stringify(derivative));
  assert.equal(JSON.stringify(reloaded[1]), JSON.stringify(entry));
});

test('History: corrupt or invalid stored entries are discarded safely', () => {
  assert.deepEqual(loadHistory(memoryStorage({ [HISTORY_KEY]: 'not json' })), []);
  assert.deepEqual(loadHistory(memoryStorage({ [HISTORY_KEY]: '{"a":1}' })), []);
  assert.deepEqual(loadHistory(null), []);

  const good = makeHistoryEntry(calculate({ mode: 'standard', input: '2+2' }), 42);
  const bad = { ...good, id: 5 };
  const missing = { ...good, raw_steps: 'nope' };
  const stored = JSON.stringify([good, bad, missing, null]);
  const loaded = loadHistory(memoryStorage({ [HISTORY_KEY]: stored }));
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, good.id);

  // A stored entry with a missing snapshot field must not load.
  const noRaw = { ...good };
  delete noRaw.raw_result;
  assert.equal(isHistoryEntry(noRaw), false);
  assert.equal(loadHistory(memoryStorage({ [HISTORY_KEY]: JSON.stringify([noRaw]) })).length, 0);
});

test('History: failed calculations cannot become history entries', () => {
  const failed = calculate({ mode: 'standard', input: '1/0' });
  assert.equal(failed.ok, false);
  assert.throws(() => makeHistoryEntry(failed), /failed calculation/);
  assert.throws(() => makeHistoryEntry(null), /failed calculation/);
});

test('History: recalled metadata keeps bounds, target, direction, and order, and new engine cases stay clean', () => {
  const reversed = makeHistoryEntry(calculate({ mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x', lower: '3', upper: '0' }), 20);
  assert.deepEqual({ ...reversed.bounds }, { lower: '3', upper: '0' });
  assert.equal(reversed.operation, 'integral');
  assert.equal(reversed.simplified_result, '-9');
  assert.equal(getHistorySnapshot(reversed, 'raw').result, '-9');
  assert.equal(getHistorySnapshot(reversed, 'simplified').result, '-9');

  const oneSided = makeHistoryEntry(calculate({ mode: 'calculus', operation: 'limit', input: '1/x', variable: 'x', target: '0', direction: '+' }), 21);
  assert.equal(oneSided.target, '0');
  assert.equal(oneSided.direction, 'plus');
  assert.equal(oneSided.simplified_result, 'Inf');
  assert.equal(oneSided.simplified_text, '∞');
  assert.equal(oneSided.bounds, null);

  const derivative = makeHistoryEntry(calculate({ mode: 'calculus', operation: 'derivative', input: 'x^3*e^x', variable: 'x', order: 2 }), 22);
  assert.equal(derivative.order, 2);
  assert.equal(derivative.bounds, null);
  assert.equal(derivative.target, null);
  assert.equal(derivative.direction, null);
  const raw = getHistorySnapshot(derivative, 'raw');
  const simp = getHistorySnapshot(derivative, 'simplified');
  assert.notEqual(raw.result, simp.result);
  assertCleanTeX(raw.tex, 'raw 2nd derivative tex');
  assertCleanTeX(simp.tex, 'simplified 2nd derivative tex');

  const cubic = makeHistoryEntry(calculate({ mode: 'algebra', operation: 'solve', input: 'x^3 - 6x^2 + 11x - 6 = 0', variable: 'x' }), 23);
  assert.equal(cubic.variable, 'x');
  assert.equal(cubic.simplified_text, 'x = 1, 2, 3');

  // A failed limit never becomes a history entry.
  assert.equal(calculate({ mode: 'calculus', operation: 'limit', input: 'abs(x)/x', variable: 'x', target: '0', direction: 'auto' }).ok, false);
});
