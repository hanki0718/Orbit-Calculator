'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { expectOk, expectError, assertTextbookResult } = require('./helpers');

test('Calculus: d/dx atan(2x/(1-x^2)) keeps the raw chain-rule form and simplifies to 2/(x^2+1)', () => {
  const result = expectOk({ mode: 'calculus', operation: 'derivative', input: 'atan(2x/(1-x^2))', variable: 'x', order: 1 });
  assert.equal(result.simplified_result, '2*(x^2+1)^-1');
  assert.equal(result.simplified_tex, '\\frac{2}{x^{2}+1}');
  assert.equal(result.simplified_text, '(2)/(x²+1)');
  assert.match(result.raw_result, /4\*x\^2/);
  assert.notEqual(result.raw_result, result.simplified_result);
  assert.notEqual(result.raw_tex, result.simplified_tex);
  assert.equal(result.order, 1);
  assert.equal(result.bounds, null);
  assert.equal(result.variable, 'x');
  assert.match(result.heading_tex, /\\frac\{d\}\{dx\}/);
  assert.match(result.heading_tex, /\\tan\^\{-1\}/);
  assert.equal(result.raw_steps.length, 1);
  assert.ok(result.simplified_steps.length >= 2);
  assert.equal(result.simplified_steps.at(-1).tex, '\\frac{2}{x^{2}+1}');
  assertTextbookResult(result);
});

test('Calculus: higher-order derivatives use exact n-pass differentiation', () => {
  const second = expectOk({ mode: 'calculus', operation: 'derivative', input: 'x^3*e^x', variable: 'x', order: 2 });
  assert.equal(second.order, 2);
  assert.equal(second.simplified_result, 'e^x*x*(x^2+6*x+6)');
  assert.equal(second.raw_result, '6*e^x*x+6*e^x*x^2+e^x*x^3');
  assert.notEqual(second.raw_result, second.simplified_result);
  assert.match(second.heading_tex, /\\frac\{d\^\{2\}\}\{dx\^\{2\}\}/);
  assert.ok(second.raw_steps.length === 2);
  assert.ok(second.simplified_steps.length >= 2);
  assert.ok(second.simplified_steps.some((step) => /Combine and factor pass 2/.test(step.title)));
  assertTextbookResult(second);

  const third = expectOk({ mode: 'calculus', operation: 'derivative', input: 'x^3*e^x', variable: 'x', order: 3 });
  assert.equal(third.simplified_result, 'e^x*(x^3+9*x^2+18*x+6)');
  assert.match(third.simplified_tex, /e\^\{x\}.*x\^\{3\}/);
  assertTextbookResult(third);

  const quotientThird = expectOk({ mode: 'calculus', operation: 'derivative', input: 'x^3/(x+1)', variable: 'x', order: 3 });
  assert.equal(quotientThird.simplified_result, '6*(x+1)^-4');
  assert.equal(quotientThird.simplified_tex, '\\frac{6}{\\left(x+1\\right)^{4}}');
  assert.equal(quotientThird.simplified_text, '(6)/((x+1)⁴)');
  assert.ok(quotientThird.raw_steps.length === 3);
  assertTextbookResult(quotientThird);

  const secondAtan = expectOk({ mode: 'calculus', operation: 'derivative', input: 'atan(2x/(1-x^2))', variable: 'x', order: 2 });
  assert.equal(secondAtan.simplified_result, '-4*x*((x^2+1)^-2)');
  assert.equal(secondAtan.simplified_tex, '-\\frac{4 \\cdot x}{\\left(x^{2}+1\\right)^{2}}');
  assertTextbookResult(secondAtan);
});

test('Calculus: 2nd derivative of x^2*e^(3x)/(x^2+1) combines into one textbook fraction', () => {
  const result = expectOk({ mode: 'calculus', operation: 'derivative', input: 'x^2 * e^(3x) / (x^2 + 1)', variable: 'x', order: 2 });
  assert.equal(result.simplified_result, '(9*x^6+18*x^4+12*x^3+3*x^2+12*x+2)*e^(3*x)*((x^2+1)^-3)');
  assert.equal(result.simplified_tex, '\\frac{e^{3 \\cdot x} \\cdot \\left(9 \\cdot x^{6}+18 \\cdot x^{4}+12 \\cdot x^{3}+3 \\cdot x^{2}+12 \\cdot x+2\\right)}{\\left(x^{2}+1\\right)^{3}}');
  assert.equal(result.raw_result.length, 210);
  assert.ok(result.simplified_result.length < result.raw_result.length);
  assert.match(result.simplified_text, /9 · x⁶\+18 · x⁴\+12 · x³\+3 · x²\+12 · x\+2/);
  assert.match(result.simplified_text, /\(x²\+1\)³/);
  assert.notEqual(result.simplified_result, result.raw_result);
  assertTextbookResult(result);
  // The combined fraction must match the original second derivative numerically.
  const check = (x) => {
    const expected = (Math.exp(3 * x) * (9 * x ** 6 + 18 * x ** 4 + 12 * x ** 3 + 3 * x ** 2 + 12 * x + 2)) / (x ** 2 + 1) ** 3;
    const f = (t) => t * t * Math.exp(3 * t) / (t * t + 1);
    const h = 1e-4;
    const numeric = (f(x + h) - 2 * f(x) + f(x - h)) / (h * h);
    return Math.abs(expected - numeric) < 1e-3 * Math.max(1, Math.abs(expected));
  };
  assert.ok([-1.3, 0.4, 1.7].every(check));
});

test('Calculus: integral operator gives + C for indefinite integrals', () => {
  const result = expectOk({ mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x' });
  assert.equal(result.simplified_result, '(1/3)*x^3+C');
  assert.equal(result.raw_result, '(1/3)*x^3+C');
  assert.equal(result.simplified_tex, '\\frac{x^{3}}{3} + C');
  assert.match(result.simplified_text, /\+ C$/);
  assert.equal(result.bounds, null);
  assert.equal(result.operation, 'integral');
  assert.equal(result.operationLabel, 'Indefinite integral');
  assert.match(result.heading_tex, /\\int x\^\{2\}/);
  assert.match(result.simplified_steps.at(-1).tex, /\+ C$/);
  assert.equal(result.previews.length, 0);
  assert.equal(result.decimal_result, null);
  assertTextbookResult(result);

  const trig = expectOk({ mode: 'calculus', operation: 'integral', input: 'sin(2x)', variable: 'x' });
  assert.equal(trig.simplified_result, '(-1/2)*cos(2*x)+C');
  assert.match(trig.simplified_tex, /-\\frac\{\\cos\\left\(2 \\cdot x\\right\)\}\{2\} \+ C$/);
  assertTextbookResult(trig);
});

test('Calculus: definite integrals are exact and have no floating-point dust', () => {
  const xSquared = expectOk({ mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x', lower: '0', upper: '3' });
  assert.equal(xSquared.simplified_result, '9');
  assert.equal(xSquared.raw_result, '9');
  assert.equal(xSquared.simplified_tex, '9');
  assert.equal(xSquared.decimal_result, '9.0');
  assert.deepEqual(xSquared.bounds, { lower: '0', upper: '3' });
  assert.equal(xSquared.operationLabel, 'Definite integral');
  assert.ok(Object.isFrozen(xSquared.bounds));
  assert.match(xSquared.heading_tex, /\\int_\{0\}\^\{3\}/);
  assert.equal(xSquared.simplified_steps.at(-1).text, '9');
  assert.doesNotMatch(xSquared.simplified_text, /0\.0000|e-/);
  assertTextbookResult(xSquared);

  const arctan = expectOk({ mode: 'calculus', operation: 'integral', input: '1/(1+x^2)', variable: 'x', lower: '0', upper: '1' });
  assert.equal(arctan.simplified_result, '(1/4)*pi');
  assert.equal(arctan.simplified_tex, '\\frac{\\pi}{4}');
  assert.equal(arctan.simplified_text, '(π)/(4)');
  assert.equal(arctan.previews.length, 1);
  assert.equal(arctan.previews[0].kind, 'both');
  assert.equal(arctan.previews[0].exactText, 'π/4');
  assert.equal(arctan.previews[0].decimalText, '0.785398163397');
  assert.equal(arctan.decimal_result, '0.785398163397');
  assertTextbookResult(arctan);

  const odd = expectOk({ mode: 'calculus', operation: 'integral', input: 'x^3', variable: 'x', lower: '-1', upper: '1' });
  assert.equal(odd.simplified_result, '0');
  assert.equal(odd.simplified_tex, '0');
  assert.equal(odd.simplified_text, '0');

  const sine = expectOk({ mode: 'calculus', operation: 'integral', input: 'sin(x)', variable: 'x', lower: '0', upper: 'π' });
  assert.equal(sine.simplified_result, '2');

  const improper = expectOk({ mode: 'calculus', operation: 'integral', input: 'e^(-x)', variable: 'x', lower: '0', upper: '∞' });
  assert.equal(improper.simplified_result, '1');
  assertTextbookResult(improper);
});

test('Calculus: limit at +∞ of sqrt(4x^2+5x) - 2x is 5/4 via conjugate rationalization', () => {
  const result = expectOk({ mode: 'calculus', operation: 'limit', input: 'sqrt(4x^2+5x) - 2x', variable: 'x', target: '∞', direction: 'auto' });
  assert.equal(result.simplified_result, '5/4');
  assert.equal(result.raw_result, '5/4');
  assert.equal(result.simplified_tex, '\\frac{5}{4}');
  assert.equal(result.simplified_text, '(5)/(4)');
  assert.notEqual(result.simplified_text, '∞');
  assert.equal(result.target, '∞');
  assert.equal(result.direction, 'auto');
  assert.equal(result.variable, 'x');
  assert.equal(result.order, null);
  assert.equal(result.bounds, null);
  assert.equal(result.resultKind, 'expression');
  assert.equal(result.previews[0].kind, 'fraction');
  assert.equal(result.previews[0].exactText, '5/4');
  assert.equal(result.previews[0].decimalText, '1.25');
  assert.match(result.heading_tex, /\\lim_\{x \\to \\infty\}/);
  assert.ok(result.simplified_steps.some((step) => /Rationalize using the conjugate/i.test(step.title)));
  assert.ok(result.simplified_steps.some((step) => /positive direction/i.test(step.note)));
  const conjugateStep = result.simplified_steps.find((step) => /Rationalize using the conjugate/i.test(step.title));
  assert.match(conjugateStep.text, /√/);
  assert.match(conjugateStep.text, /5 · x/);
  assertTextbookResult(result);

  const minusInfinity = expectOk({ mode: 'calculus', operation: 'limit', input: 'sqrt(4x^2+5x) - 2x', variable: 'x', target: '-∞', direction: 'auto' });
  assert.equal(minusInfinity.simplified_result, 'Inf');
  assert.equal(minusInfinity.simplified_text, '∞');
  assert.match(minusInfinity.simplified_tex, /\\infty/);
  assertTextbookResult(minusInfinity);
});

test('Calculus: more radical limits at infinity use leading terms correctly', () => {
  const negative = expectOk({ mode: 'calculus', operation: 'limit', input: 'sqrt(x^2+5x) + x', variable: 'x', target: '-∞', direction: 'auto' });
  assert.equal(negative.simplified_result, '-5/2');

  const twoRadicals = expectOk({ mode: 'calculus', operation: 'limit', input: 'sqrt(x^2+x+1) - sqrt(x^2-x+1)', variable: 'x', target: 'Infinity', direction: 'auto' });
  assert.equal(twoRadicals.simplified_result, '1');
  assert.ok(twoRadicals.simplified_steps.some((step) => /conjugate/i.test(step.title)));
  assert.match(twoRadicals.heading_tex, /\\lim_\{x \\to \\infty\}/);
  assertTextbookResult(twoRadicals);

  const leading = expectOk({ mode: 'calculus', operation: 'limit', input: 'sqrt(9x^2+4x) - 3x', variable: 'x', target: '∞', direction: 'auto' });
  assert.equal(leading.simplified_result, '2/3');
  assertTextbookResult(leading);

  const withRemainder = expectOk({ mode: 'calculus', operation: 'limit', input: 'sqrt(4x^2+5x) - 2x + 1', variable: 'x', target: '∞', direction: 'auto' });
  assert.equal(withRemainder.simplified_result, '9/4');
  assertTextbookResult(withRemainder);
});

test('Calculus: finite limits, one-sided limits, and rational limits at infinity', () => {
  const finite = expectOk({ mode: 'calculus', operation: 'limit', input: '(x^2-4)/(x-2)', variable: 'x', target: '2', direction: 'auto' });
  assert.equal(finite.simplified_result, '4');
  assert.match(finite.heading_tex, /\\lim_\{x \\to 2\}/);
  assertTextbookResult(finite);

  const trig = expectOk({ mode: 'calculus', operation: 'limit', input: 'sin(x)/x', variable: 'x', target: '0', direction: 'auto' });
  assert.equal(trig.simplified_result, '1');

  const right = expectOk({ mode: 'calculus', operation: 'limit', input: '1/x', variable: 'x', target: '0', direction: '+' });
  assert.equal(right.simplified_result, 'Inf');
  assert.equal(right.simplified_text, '∞');
  assert.equal(right.simplified_tex, '\\infty');
  assert.equal(right.direction, 'plus');
  assert.match(right.heading_tex, /0\^\{\+\}/);
  assertTextbookResult(right);

  const left = expectOk({ mode: 'calculus', operation: 'limit', input: '1/x', variable: 'x', target: '0', direction: '-' });
  assert.equal(left.simplified_result, '-Inf');
  assert.equal(left.simplified_text, '-∞');
  assert.equal(left.simplified_tex, '-\\infty');
  assert.equal(left.direction, 'minus');
  assertTextbookResult(left);

  const rational = expectOk({ mode: 'calculus', operation: 'limit', input: '(3x^2+2x+1)/(x^2-5)', variable: 'x', target: '∞', direction: 'auto' });
  assert.equal(rational.simplified_result, '3');

  const rationalNegative = expectOk({ mode: 'calculus', operation: 'limit', input: '(2x+1)/(x-3)', variable: 'x', target: '-∞', direction: 'auto' });
  assert.equal(rationalNegative.simplified_result, '2');
  assertTextbookResult(rational);
  assertTextbookResult(rationalNegative);
});

test('Calculus: limits that do not exist return friendly errors', () => {
  expectError({ mode: 'calculus', operation: 'limit', input: '1/x', variable: 'x', target: '0', direction: 'auto' }, /limit does not exist/);
  expectError({ mode: 'calculus', operation: 'limit', input: 'x^2', variable: 'x', target: '' }, /approaches/);
  expectError({ mode: 'calculus', operation: 'limit', input: 'x^2 = 4', variable: 'x', target: '2' }, /not an equation/);
});

test('Calculus: invalid orders, partial bounds, and bad operations are rejected', () => {
  expectError({ mode: 'calculus', operation: 'derivative', input: 'x^2', order: 0 }, /order from 1 to 10/);
  expectError({ mode: 'calculus', operation: 'derivative', input: 'x^2', order: 11 }, /order from 1 to 10/);
  expectError({ mode: 'calculus', operation: 'derivative', input: 'x^2', order: 'two' }, /order from 1 to 10/);
  expectError({ mode: 'calculus', operation: 'integral', input: 'x^2', lower: '0' }, /both limits/);
  expectError({ mode: 'calculus', operation: 'integral', input: 'x^2', upper: '1' }, /both limits/);
  expectError({ mode: 'calculus', operation: 'derivative', input: '' }, /Enter an expression/);
  expectError({ mode: 'calculus', operation: 'bogus', input: 'x^2' }, /valid calculus operator/);
});

test('Calculus: two-sided limits compare both sides and one-sided targets stay exact', () => {
  expectError({ mode: 'calculus', operation: 'limit', input: 'abs(x)/x', variable: 'x', target: '0', direction: 'auto' }, /limit does not exist/);
  const rightAbs = expectOk({ mode: 'calculus', operation: 'limit', input: 'abs(x)/x', variable: 'x', target: '0', direction: '+' });
  assert.equal(rightAbs.simplified_result, '1');
  const leftAbs = expectOk({ mode: 'calculus', operation: 'limit', input: 'abs(x)/x', variable: 'x', target: '0', direction: '-' });
  assert.equal(leftAbs.simplified_result, '-1');

  // 1/x² goes to +∞ from both sides, so the two-sided limit exists.
  assert.equal(expectOk({ mode: 'calculus', operation: 'limit', input: '1/x^2', variable: 'x', target: '0', direction: 'auto' }).simplified_result, 'Inf');

  // A trailing sign on the target sets the direction when Auto is chosen.
  const trailing = expectOk({ mode: 'calculus', operation: 'limit', input: '1/x', variable: 'x', target: '0+', direction: 'auto' });
  assert.equal(trailing.simplified_result, 'Inf');
  assert.equal(trailing.direction, 'plus');
  assert.ok(!/0\+/.test(trailing.heading_tex), trailing.heading_tex);

  const logRight = expectOk({ mode: 'calculus', operation: 'limit', input: 'ln(x)', variable: 'x', target: '0', direction: '+' });
  assert.equal(logRight.simplified_result, '-Inf');
  assert.equal(logRight.simplified_text, '-∞');

  const atMinusInfinity = expectOk({ mode: 'calculus', operation: 'limit', input: 'sqrt(x^2+x) - sqrt(x^2-x)', variable: 'x', target: '-∞', direction: 'auto' });
  assert.equal(atMinusInfinity.simplified_result, '-1');
  assert.equal(expectOk({ mode: 'calculus', operation: 'limit', input: 'e^x', variable: 'x', target: '-∞', direction: 'auto' }).simplified_result, '0');
  assert.equal(expectOk({ mode: 'calculus', operation: 'limit', input: 'e^x', variable: 'x', target: '∞', direction: 'auto' }).simplified_result, 'Inf');

  expectError({ mode: 'calculus', operation: 'limit', input: 'tan(x)', variable: 'x', target: 'pi/2', direction: '-' }, /limit could not be found/);
  expectError({ mode: 'calculus', operation: 'limit', input: 'sin(1/x)', variable: 'x', target: '0', direction: 'auto' }, /limit does not exist/);
  assertTextbookResult(rightAbs);
  assertTextbookResult(trailing);
  assertTextbookResult(logRight);
});

test('Calculus: definite integral bounds work in reverse and for radicals', () => {
  const reversed = expectOk({ mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x', lower: '3', upper: '0' });
  assert.equal(reversed.simplified_result, '-9');
  assert.deepEqual(reversed.bounds, { lower: '3', upper: '0' });
  assertTextbookResult(reversed);

  const radical = expectOk({ mode: 'calculus', operation: 'integral', input: 'sqrt(x)', variable: 'x', lower: '0', upper: '4' });
  assert.equal(radical.simplified_result, '16/3');
  assert.equal(radical.simplified_text, '(16)/(3)');
  assert.equal(radical.decimal_result, '5.33333333333');
  assertTextbookResult(radical);

  const reciprocal = expectOk({ mode: 'calculus', operation: 'integral', input: '1/x', variable: 'x', lower: '1', upper: 'e' });
  assert.equal(reciprocal.simplified_result, '1');
  assertTextbookResult(reciprocal);
});
