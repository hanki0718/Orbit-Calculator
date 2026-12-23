'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { expectOk, expectError, assertTextbookResult, assertCleanText } = require('./helpers');
const { prettifyInput } = require('../src/engine/normalize');

test('Standard: rationalizing reciprocal with square and cube roots is exactly 1/3', () => {
  const result = expectOk({ mode: 'standard', input: '1/(√(9+16) - ∛(8))' });
  assert.equal(result.simplified_result, '1/3');
  assert.equal(result.raw_result, '1/3');
  assert.equal(result.simplified_tex, '\\frac{1}{3}');
  assert.equal(result.decimal_result, '0.333333333333');
  assert.equal(result.decimal_tex, '0.333333333333');
  assert.equal(result.previews.length, 1);
  assert.equal(result.previews[0].kind, 'fraction');
  assert.equal(result.previews[0].label, 'Fraction preview');
  assert.equal(result.previews[0].exactText, '1/3');
  assert.equal(result.previews[0].decimalText, '0.333333333333');
  assert.equal(result.operation, 'evaluate');
  assert.equal(result.order, null);
  assert.equal(result.bounds, null);
  assert.equal(result.input, '1/(√(9+16) - ∛(8))');
  assertTextbookResult(result);
});

test('Standard: ASCII root calls and spaced input give the same exact result', () => {
  const result = expectOk({ mode: 'standard', input: '1 / ( sqrt(9 + 16) - cbrt(8) )' });
  assert.equal(result.simplified_result, '1/3');
  assertTextbookResult(result);
  assert.equal(prettifyInput('1/(sqrt(9+16) - cbrt(8))'), '1/(√(9+16) − ∛(8))');
});

test('Standard: combinations and factorials are exact', () => {
  // Requested check: nCr(10,3) + 5!/(2!*3!) is 120 + 10 = 130.
  // 140 is arithmetically incorrect for this expression; see the nPr test below.
  const result = expectOk({ mode: 'standard', input: 'nCr(10,3) + 5!/(2!*3!)' });
  assert.equal(result.simplified_result, '130');
  assert.equal(expectOk({ mode: 'standard', input: 'nCr(10,3)' }).simplified_result, '120');
  assert.equal(expectOk({ mode: 'standard', input: '5!/(2!*3!)' }).simplified_result, '10');
  assert.equal(expectOk({ mode: 'standard', input: '5!' }).simplified_result, '120');

  // The requested numeric total of 140 is correct for nPr(5,2) + 5!: 20 + 120.
  const permutationResult = expectOk({ mode: 'standard', input: 'nPr(5,2) + 5!' });
  assert.equal(permutationResult.simplified_result, '140');
  assert.equal(expectOk({ mode: 'standard', input: 'nPr(5,2)' }).simplified_result, '20');
  assert.equal(expectOk({ mode: 'standard', input: 'nCr(5,7)' }).simplified_result, '0');
  assertTextbookResult(result);
  assertTextbookResult(permutationResult);
});

test('Standard: scientific notation multiplies exactly', () => {
  const result = expectOk({ mode: 'standard', input: '2.5×10^3' });
  assert.equal(result.simplified_result, '2500');
  assert.equal(result.simplified_tex, '2500');
  assert.equal(result.decimal_result, '2500.0');
  assertTextbookResult(result);

  const sum = expectOk({ mode: 'standard', input: '3×10^8 + 2×10^8' });
  assert.equal(sum.simplified_result, '500000000');
  assertTextbookResult(sum);
});

test('Standard: square roots and cube roots simplify exactly and show radical previews', () => {
  const root50 = expectOk({ mode: 'standard', input: '√(50)' });
  assert.equal(root50.simplified_result, '5*2^(1/2)');
  assert.equal(root50.simplified_tex, '5 \\cdot \\sqrt{2}');
  assert.equal(root50.previews.length, 1);
  assert.equal(root50.previews[0].kind, 'radical');
  assert.equal(root50.previews[0].label, 'Radical preview');
  assert.equal(root50.previews[0].exactText, '5√(2)');
  assert.equal(root50.previews[0].decimalText, '7.07106781187');
  assertTextbookResult(root50);

  const root16 = expectOk({ mode: 'standard', input: '∛(16)' });
  assert.equal(root16.simplified_result, '2*2^(1/3)');
  assert.equal(root16.simplified_tex, '2 \\cdot \\sqrt[3]{2}');
  assert.equal(root16.previews[0].exactText, '2∛(2)');
  assert.equal(root16.previews[0].decimalText, '2.51984209979');
  assertTextbookResult(root16);

  assert.equal(expectOk({ mode: 'standard', input: '√(12)+√(3)' }).simplified_result, '3*3^(1/2)');
  assert.equal(expectOk({ mode: 'standard', input: '∛(27)' }).simplified_result, '3');
});

test('Standard: reciprocals, logarithms, Abs, ln, and exact decimals', () => {
  assert.equal(expectOk({ mode: 'standard', input: '4^-1' }).simplified_result, '1/4');
  assert.equal(expectOk({ mode: 'standard', input: '(2/3)^-1' }).simplified_result, '3/2');
  assert.equal(expectOk({ mode: 'standard', input: 'Abs(-7)' }).simplified_result, '7');
  assert.equal(expectOk({ mode: 'standard', input: 'log10(1000) + ln(e) + Abs(-2)' }).simplified_result, '6');
  assert.equal(expectOk({ mode: 'standard', input: '0.1 + 0.2' }).simplified_result, '0.3');
  assert.equal(expectOk({ mode: 'standard', input: 'sin(pi/2)' }).simplified_result, '1');

  const threeTenths = expectOk({ mode: 'standard', input: '0.1 + 0.2' });
  assert.equal(threeTenths.simplified_tex, '\\frac{3}{10}');
  assert.equal(threeTenths.decimal_result, '0.3');
  assertTextbookResult(threeTenths);
});

test('Standard: decimal conversion data exists for S<=>D and is clean', () => {
  const half = expectOk({ mode: 'standard', input: '5/4' });
  assert.equal(half.simplified_result, '5/4');
  assert.equal(half.decimal_result, '1.25');
  assert.equal(half.decimal_tex, '1.25');
  assert.equal(half.previews[0].decimalText, '1.25');

  const third = expectOk({ mode: 'standard', input: '1/3' });
  assert.equal(third.previews[0].exactText, '1/3');
  assert.equal(third.previews[0].decimalText, '0.333333333333');
  assert.equal(third.previews[0].decimalTeX, '0.333333333333');
  assertCleanText(third.decimal_result, 'S<=>D decimal result');
});

test('Standard: bad input gives friendly errors, never raw exceptions', () => {
  expectError({ mode: 'standard', input: '   ' }, /Enter an expression/);
  expectError({ mode: 'standard', input: '1/0' }, /Division by zero/);
  expectError({ mode: 'standard', input: '1/(2-2)' }, /Division by zero/);
  expectError({ mode: 'standard', input: 'nCr(5,-1)' }, /non-negative whole numbers/);
  expectError({ mode: 'standard', input: '2 +* 3' }, /Could not evaluate/);
  expectError({ mode: 'standard', input: 'x + 1 = 2' }, /Switch to Algebra/);
});

test('Standard: roots without brackets, real cube roots, and decimal values for logs are handled', () => {
  const root50 = expectOk({ mode: 'standard', input: '√50' });
  assert.equal(root50.simplified_result, '5*2^(1/2)');
  assert.equal(root50.previews[0].exactText, '5√(2)');
  assert.equal(root50.decimal_result, '7.07106781187');

  assert.equal(expectOk({ mode: 'standard', input: '2√3' }).simplified_result, '2*3^(1/2)');
  assert.equal(expectOk({ mode: 'standard', input: '∛16' }).simplified_result, '2*2^(1/3)');
  assert.equal(expectOk({ mode: 'standard', input: '√x^2' }).simplified_result, 'abs(x)');
  assert.equal(expectOk({ mode: 'standard', input: '√x^2' }).simplified_text, '|x|');

  const negativeCube = expectOk({ mode: 'standard', input: '∛(-8)' });
  assert.equal(negativeCube.simplified_result, '-2');
  assert.equal(expectOk({ mode: 'standard', input: 'cbrt(-8)' }).simplified_result, '-2');
  assert.equal(expectOk({ mode: 'standard', input: 'cbrt(3 - 8)' }).simplified_text, '-∛(5)');

  const ln2 = expectOk({ mode: 'standard', input: 'ln(2)' });
  assert.equal(ln2.simplified_text, 'ln(2)');
  assert.equal(ln2.decimal_result, '0.69314718056');
  assertTextbookResult(ln2);

  assert.equal(expectOk({ mode: 'standard', input: 'nCr(0,0)' }).simplified_result, '1');
  assert.equal(expectOk({ mode: 'standard', input: 'nPr(5,5)' }).simplified_result, '120');
  assert.equal(expectOk({ mode: 'standard', input: 'nPr(5,6)' }).simplified_result, '0');
  expectError({ mode: 'standard', input: 'cbrt()' }, /cbrt needs one value/);
  expectError({ mode: 'standard', input: 'nCr(5)' }, /needs two values/);
  expectError({ mode: 'standard', input: '0/0' }, /Division by zero/);
});
