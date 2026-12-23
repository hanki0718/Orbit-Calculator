'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanTeX,
  texToText,
  cleanCanonical,
  formatApprox,
  evaluateDecimal,
  nerdamer,
} = require('../src/engine/core');
const { prettifyInput, normalizeTarget, normalizeDirection } = require('../src/engine/normalize');
const { compactReadable } = require('../src/engine/preview');
const { calculate } = require('../src/engine/calculate');
const { assertCleanText, assertCleanTeX, assertTextbookResult } = require('./helpers');

test('Format: texToText uses textbook symbols and never coding syntax', () => {
  assert.equal(texToText('\\frac{1}{3}'), '(1)/(3)');
  assert.equal(texToText('\\sqrt{2}'), '√(2)');
  assert.equal(texToText('\\sqrt[3]{2}'), '∛(2)');
  assert.equal(texToText('\\sqrt{9+16}'), '√(9+16)');
  assert.equal(texToText('5 \\cdot \\sqrt{2}'), '5 · √(2)');
  assert.equal(texToText('e^{x}'), 'eˣ');
  assert.equal(texToText('\\tan^{-1}\\left(x\\right)'), 'tan⁻¹(x)');
  assert.equal(texToText('\\sin^{-1}\\left(x\\right)'), 'sin⁻¹(x)');
  assert.equal(texToText('\\cos^{-1}\\left(x\\right)'), 'cos⁻¹(x)');
  assert.equal(texToText('\\infty'), '∞');
  assert.equal(texToText('-\\infty'), '-∞');
  assert.equal(texToText('\\frac{\\pi}{4}'), '(π)/(4)');
  assert.equal(texToText('2 \\times 10^{3}'), '2 × 10³');

  for (const tex of ['\\frac{1}{3}', '\\sqrt{2}', '\\sqrt[3]{2}', '\\tan^{-1}\\left(x\\right)', 'e^{x}', '\\infty', '\\frac{\\pi}{4}']) {
    assertCleanText(texToText(tex), `texToText(${tex})`);
    assert.doesNotMatch(texToText(tex), /\*\*|\\frac|\\sqrt/);
  }
});

test('Format: cleanTeX forces textbook macros and strips noise', () => {
  assert.equal(cleanTeX('\\arctan\\left(x\\right)'), '\\tan^{-1}\\left(x\\right)');
  assert.equal(cleanTeX('\\arcsin\\left(x\\right)'), '\\sin^{-1}\\left(x\\right)');
  assert.equal(cleanTeX('\\arccos\\left(x\\right)'), '\\cos^{-1}\\left(x\\right)');
  assert.equal(cleanTeX('\\mathrm{log}\\left(x\\right)'), '\\ln\\left(x\\right)');
  assert.equal(cleanTeX('\\frac{\\ln\\left(x\\right)}{\\ln\\left(10\\right)}'), '\\log_{10}\\left(x\\right)');
  assert.equal(cleanTeX('3 \\cdot 10^{8}'), '3 \\times 10^{8}');
  assert.equal(cleanTeX('3 \\cdot 10^8'), '3 \\times 10^{8}');
  assert.equal(cleanTeX('3 \\cdot 10'), '3 \\times 10');
  assert.equal(cleanTeX('\\text{Infinity}'), '\\infty');
  assert.equal(cleanTeX('\\mathrm{Inf}'), '\\infty');
  assert.equal(cleanTeX('\\displaystyle \\frac{1}{3}'), '\\frac{1}{3}');
  assert.doesNotMatch(cleanTeX('\\arctan\\left(x\\right) + \\text{Infinity}'), /\\arctan|Infinity/);
});

test('Format: cleanCanonical removes floating-point dust and padded decimals', () => {
  assert.equal(cleanCanonical('2.00000000000000+1.2e-16'), '2');
  assert.equal(cleanCanonical('2.00000000000000'), '2');
  assert.equal(cleanCanonical('1.2e-16+x'), 'x');
  assert.equal(cleanCanonical('x+1.2e-16'), 'x');
  assert.equal(cleanCanonical('x+0'), 'x');
  assert.equal(cleanCanonical('0+x'), 'x');
  assert.equal(cleanCanonical('x-0'), 'x');
  assert.equal(cleanCanonical('-0'), '0');
  assert.equal(cleanCanonical('0'), '0');
  assert.equal(cleanCanonical(''), '0');
  // Real scientific values must survive.
  assert.equal(cleanCanonical('2.5e-3'), '2.5e-3');
  assert.equal(cleanCanonical('e^x*(x^2+6*x+6)'), 'e^x*(x^2+6*x+6)');
  assert.doesNotMatch(cleanCanonical('2.00000000000000+1.2e-16'), /\.0{8}|e-16/);
});

test('Format: formatApprox keeps clean significant digits and handles extremes', () => {
  assert.equal(formatApprox(1 / 3), '0.333333333333');
  assert.equal(formatApprox(9), '9');
  assert.equal(formatApprox(-0), '0');
  assert.equal(formatApprox(1e-15), '0');
  assert.equal(formatApprox(1.25), '1.25');
  assert.equal(formatApprox(Number.POSITIVE_INFINITY), '∞');
  assert.equal(formatApprox(Number.NEGATIVE_INFINITY), '-∞');
  assert.equal(formatApprox(Number.NaN), null);
  assert.equal(formatApprox(5e20), '5 × 10^20');
  assert.equal(formatApprox(1.234e-7), '1.234 × 10^-7');
  assert.equal(formatApprox(0.0001234), '0.0001234');
  for (const value of [1 / 3, 9, 1.25, 5e20, 1.234e-7]) {
    assert.doesNotMatch(formatApprox(value), /\.0{8}|e[+-]\d{2,}/);
  }
});

test('Format: evaluateDecimal gives S<=>D data without noise', () => {
  const nine = evaluateDecimal('9');
  assert.equal(nine.display, '9.0');
  assert.equal(nine.approx, '9');
  assert.equal(nine.tex, '9.0');
  assert.equal(nine.value, 9);

  const third = evaluateDecimal('1/3');
  assert.equal(third.display, '0.333333333333');
  assert.equal(third.tex, '0.333333333333');

  const piOver4 = evaluateDecimal('(1/4)*pi');
  assert.equal(piOver4.display, '0.785398163397');
  assert.equal(piOver4.approx, '0.785398163397');

  assert.equal(evaluateDecimal('x+1'), null);
  assert.equal(evaluateDecimal('Inf'), null);
  assert.equal(evaluateDecimal(''), null);
  assert.equal(evaluateDecimal('2^(1/2)').display, '1.41421356237');
});

test('Format: prettifyInput makes labels readable', () => {
  assert.equal(prettifyInput('sqrt(9)'), '√(9)');
  assert.equal(prettifyInput('cbrt(8)'), '∛(8)');
  assert.equal(prettifyInput('atan(x)'), 'tan⁻¹(x)');
  assert.equal(prettifyInput('2*pi'), '2·π');
  assert.equal(prettifyInput('x^2-1'), 'x²−1');
  assert.equal(prettifyInput('x^(1/2)'), 'x^(1/2)');
  assert.equal(prettifyInput('Infinity'), '∞');
  assert.equal(prettifyInput('abs(-3)'), 'Abs(−3)');
  assert.equal(prettifyInput('ln(e)'), 'ln(e)');
});

test('Format: target and direction normalization accept infinity symbols', () => {
  assert.equal(normalizeTarget('∞'), 'Infinity');
  assert.equal(normalizeTarget('-∞'), '-Infinity');
  assert.equal(normalizeTarget('+∞'), '+Infinity');
  assert.equal(normalizeTarget('0'), '0');
  assert.equal(normalizeDirection('+'), 'plus');
  assert.equal(normalizeDirection('-'), 'minus');
  assert.equal(normalizeDirection('auto'), 'auto');
  assert.equal(normalizeDirection('right'), 'plus');
  assert.equal(normalizeDirection('left'), 'minus');
  assert.equal(normalizeDirection(''), 'auto');
});

test('Format: compactReadable gives short preview labels', () => {
  assert.equal(compactReadable('(1)/(3)'), '1/3');
  assert.equal(compactReadable('(π)/(4)'), 'π/4');
  assert.equal(compactReadable('5 · √(2)'), '5√(2)');
  assert.equal(compactReadable('2 · ∛(2)'), '2∛(2)');
  assert.equal(compactReadable('(5)/(4)'), '5/4');
});

test('Format: a sweep of results shows no coding syntax in any display field', () => {
  const requests = [
    { mode: 'standard', input: '1/(√(9+16) - ∛(8))' },
    { mode: 'standard', input: '√(50)' },
    { mode: 'standard', input: '∛(16)' },
    { mode: 'standard', input: 'nCr(10,3)' },
    { mode: 'standard', input: '2.5×10^3' },
    { mode: 'standard', input: 'log10(1000)+ln(e)+Abs(-2)' },
    { mode: 'standard', input: '0.1+0.2' },
    { mode: 'algebra', operation: 'simplify', input: '(x^4-16)/(x^2-4)' },
    { mode: 'algebra', operation: 'solve', input: 'x^3-6x^2+11x-6=0' },
    { mode: 'algebra', operation: 'solve', input: 'x^2+2x+5=0' },
    { mode: 'algebra', operation: 'factor', input: 'x^4-16' },
    { mode: 'algebra', operation: 'expand', input: '(x+2)^3' },
    { mode: 'algebra', operation: 'substitute', input: 'x^2+3x+1', variable: 'x', replacement: 'y-1' },
    { mode: 'calculus', operation: 'derivative', input: 'atan(2x/(1-x^2))', variable: 'x', order: 1 },
    { mode: 'calculus', operation: 'derivative', input: 'x^3*e^x', variable: 'x', order: 2 },
    { mode: 'calculus', operation: 'derivative', input: 'x^3/(x+1)', variable: 'x', order: 3 },
    { mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x' },
    { mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x', lower: '0', upper: '3' },
    { mode: 'calculus', operation: 'integral', input: '1/(1+x^2)', variable: 'x', lower: '0', upper: '1' },
    { mode: 'calculus', operation: 'limit', input: 'sqrt(4x^2+5x)-2x', variable: 'x', target: '∞', direction: 'auto' },
    { mode: 'calculus', operation: 'limit', input: '1/x', variable: 'x', target: '0', direction: '-' },
  ];
  for (const request of requests) {
    const result = calculate(request);
    assert.equal(result.ok, true, `failed: ${JSON.stringify(request)} -> ${result.error}`);
    assertTextbookResult(result);
    for (const view of ['raw', 'simplified']) {
      const tex = result[`${view}_tex`];
      const text = result[`${view}_text`];
      assert.doesNotMatch(tex, /\*\*|\\arctan|\\arcsin|\\arccos/, `${view}_tex: ${tex}`);
      assert.doesNotMatch(text, /\*\*|\bsqrt\b|\bcbrt\b|\bInf\b|\bInfinity\b/, `${view}_text: ${text}`);
      // Display output must not contain a raw exponent operator from coding.
      assert.doesNotMatch(tex, /\^\{?1\/2\}?.*\^\{?1\/2\}?/);
      assertCleanTeX(tex, `${view}_tex`);
      assertCleanText(text, `${view}_text`);
    }
  }
});

test('Format: engine TeX for e^x, roots, and inverse tan is textbook style', () => {
  assert.equal(cleanTeX(nerdamer('e^x').toTeX()), 'e^{x}');
  assert.equal(cleanTeX(nerdamer('sqrt(2)').toTeX()), '\\sqrt{2}');
  assert.equal(cleanTeX(nerdamer('2^(1/3)').toTeX()), '\\sqrt[3]{2}');
  assert.equal(cleanTeX(nerdamer('atan(x)').toTeX()), '\\tan^{-1}\\left(x\\right)');

  const exp = calculate({ mode: 'calculus', operation: 'derivative', input: 'e^x', variable: 'x', order: 1 });
  assert.equal(exp.simplified_tex, 'e^{x}');
  assert.equal(exp.simplified_text, 'eˣ');
  assert.doesNotMatch(exp.simplified_text, /e\^/);
  assertTextbookResult(exp);
});
