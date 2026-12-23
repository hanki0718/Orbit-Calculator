'use strict';

const assert = require('node:assert/strict');
const { calculate } = require('../src/engine/calculate');
const { cleanTeX, texToText } = require('../src/engine/core');

const TEXT_RULES = [
  [/\*\*/, 'raw exponent operator'],
  [/\bsqrt\s*\(/i, 'raw square-root call'],
  [/\bcbrt\s*\(/i, 'raw cube-root call'],
  [/\b(?:atan|asin|acos|arccos|arcsin|arctan)\s*\(/i, 'raw inverse-trig call'],
  [/\bInf(?:inity)?\b/, 'raw infinity token'],
  [/\bNaN\b|\bUndefined\b/, 'raw non-number token'],
  [/1\.2e-16|e[+-]\d{2,}/i, 'floating-point noise'],
  [/\.0{8,}\d*/, 'padded decimal noise'],
];

const TEX_RULES = [
  [/\*\*/, 'raw exponent operator'],
  [/\\(?:arctan|arcsin|arccos)\b/, 'raw inverse-trig macro'],
  [/(^|[^A-Za-z\\])(?:sqrt|cbrt|atan|asin|acos|limit|integrate|diff)\s*\(/, 'raw function call'],
  [/\b(?:Inf|Infinity)\b/, 'raw infinity token'],
  [/\bNaN\b|\bUndefined\b/, 'raw non-number token'],
  [/1\.2e-16|e[+-]\d{2,}/i, 'floating-point noise'],
  [/0\.0{8,}\d*/, 'padded decimal noise'],
];

function assertCleanText(text, label = 'text') {
  assert.equal(typeof text, 'string', `${label} must be a string`);
  for (const [rule, description] of TEXT_RULES) {
    assert.doesNotMatch(text, rule, `${label} exposes ${description}: ${text}`);
  }
}

function assertCleanTeX(tex, label = 'tex') {
  assert.equal(typeof tex, 'string', `${label} must be a string`);
  for (const [rule, description] of TEX_RULES) {
    assert.doesNotMatch(tex, rule, `${label} exposes ${description}: ${tex}`);
  }
}

function assertCleanSteps(steps, label) {
  assert.ok(Array.isArray(steps), `${label} must be an array`);
  for (const step of steps) {
    assert.ok(step.title && step.note !== undefined && step.tex && step.text, `${label} step is incomplete`);
    assertCleanText(step.text, `${label} step text`);
    assertCleanText(step.title, `${label} step title`);
    assertCleanTeX(step.tex, `${label} step TeX`);
  }
}

/** Check every display-facing snapshot while leaving internal raw_result untouched. */
function assertTextbookResult(result) {
  assert.equal(result.ok, true, result.error ? `calculation failed: ${result.error}` : 'calculation failed');
  assertCleanTeX(result.heading_tex ?? '', 'heading_tex');
  for (const view of ['raw', 'simplified']) {
    assertCleanTeX(result[`${view}_tex`], `${view}_tex`);
    assertCleanText(result[`${view}_text`], `${view}_text`);
    assertCleanSteps(result[`${view}_steps`], `${view}_steps`);
  }
  for (const preview of result.previews) {
    assertCleanText(preview.label, 'preview label');
    assertCleanText(preview.exactText, 'preview exactText');
    assertCleanText(preview.decimalText, 'preview decimalText');
    assertCleanTeX(preview.exactTeX, 'preview exactTeX');
    assertCleanTeX(preview.decimalTeX, 'preview decimalTeX');
  }
  if (result.decimal_result) {
    assertCleanText(result.decimal_result, 'decimal_result');
    assertCleanTeX(result.decimal_tex, 'decimal_tex');
  }
}

function expectOk(request) {
  const result = calculate(request);
  assert.equal(result.ok, true, result.error || `calculation failed for ${JSON.stringify(request)}`);
  return result;
}

function expectError(request, pattern) {
  const result = calculate(request);
  assert.equal(result.ok, false, `expected an error for ${JSON.stringify(request)}`);
  if (pattern) assert.match(result.error, pattern);
  return result;
}

module.exports = {
  assertCleanText,
  assertCleanTeX,
  assertCleanSteps,
  assertTextbookResult,
  expectOk,
  expectError,
  cleanTeX,
  texToText,
};
