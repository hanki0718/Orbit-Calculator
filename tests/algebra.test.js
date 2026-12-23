'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { expectOk, expectError, assertTextbookResult, assertCleanText } = require('./helpers');

test('Algebra: Simplify cancels the common factor in (x^4 - 16)/(x^2 - 4)', () => {
  const result = expectOk({ mode: 'algebra', operation: 'simplify', input: '(x^4 - 16)/(x^2 - 4)' });
  assert.equal(result.simplified_result, 'x^2+4');
  assert.equal(result.simplified_tex, 'x^{2}+4');
  assert.equal(result.simplified_text, 'x²+4');
  assert.equal(result.raw_result, '(x^4-16)*((x^2-4)^-1)');
  assert.notEqual(result.raw_result, result.simplified_result);
  assert.equal(result.operation, 'simplify');
  assert.equal(result.order, null);
  assert.equal(result.bounds, null);
  assert.equal(result.input, '(x^4 - 16)/(x^2 - 4)');
  assertTextbookResult(result);
  assert.equal(result.simplified_text.includes('(x⁴-16)/(x²-4)'), false);
});

test('Algebra: Solve finds the three roots x = 1, 2, 3 of the cubic', () => {
  const result = expectOk({ mode: 'algebra', operation: 'solve', input: 'x^3 - 6x^2 + 11x - 6 = 0' });
  assert.equal(result.simplified_result, 'x = 1, 2, 3');
  assert.equal(result.raw_result, 'x = 1, 2, 3');
  assert.equal(result.simplified_tex, 'x = 1,\\; 2,\\; 3');
  assert.equal(result.simplified_text, 'x = 1, 2, 3');
  assert.equal(result.resultKind, 'solutions');
  assert.equal(result.variable, 'x');
  assert.equal(result.operation, 'solve');
  assert.equal(result.simplified_steps.at(-1).text, 'x = 1, 2, 3');
  assertTextbookResult(result);

  const withoutEquals = expectOk({ mode: 'algebra', operation: 'solve', input: 'x^3 - 6x^2 + 11x - 6' });
  assert.equal(withoutEquals.simplified_result, 'x = 1, 2, 3');
});

test('Algebra: Solve handles linear equations and variable selection', () => {
  const linear = expectOk({ mode: 'algebra', operation: 'solve', input: '2x + 3 = 7' });
  assert.equal(linear.simplified_result, 'x = 2');

  const forY = expectOk({ mode: 'algebra', operation: 'solve', input: '3y - 9 = 0' });
  assert.equal(forY.variable, 'y');
  assert.equal(forY.simplified_result, 'y = 3');
  assertTextbookResult(forY);

  expectError({ mode: 'algebra', operation: 'solve', input: '2x + 3 = 7', variable: 'y' }, /does not contain the variable y/);
  expectError({ mode: 'algebra', operation: 'solve', input: '5 = 5' }, /no variable/);
});

test('Algebra: Solve gives complex quadratic roots and keeps Raw and Simplified snapshots distinct', () => {
  const result = expectOk({ mode: 'algebra', operation: 'solve', input: 'x^2 + 2x + 5 = 0' });
  assert.equal(result.simplified_result, 'x = -1-2*i, -1+2*i');
  assert.equal(result.simplified_text, 'x = -1-2 · i, -1+2 · i');
  assert.equal(result.simplified_tex, 'x = -1-2 \\cdot i,\\; -1+2 \\cdot i');
  assert.notEqual(result.raw_result, result.simplified_result);
  assert.match(result.raw_result, /4\*i/);
  assert.match(result.raw_result, /\(1\/2\)/);
  assertTextbookResult(result);

  const pureImaginary = expectOk({ mode: 'algebra', operation: 'solve', input: 'x^2 + 1 = 0' });
  assert.equal(pureImaginary.simplified_result, 'x = -i, i');
  assertTextbookResult(pureImaginary);
});

test('Algebra: Solve handles quartic and higher-degree polynomials', () => {
  const quartic = expectOk({ mode: 'algebra', operation: 'solve', input: 'x^4 - 5x^2 + 4 = 0' });
  assert.equal(quartic.simplified_result, 'x = -2, -1, 1, 2');

  const quintic = expectOk({ mode: 'algebra', operation: 'solve', input: 'x^5 - 5x^3 + 4x = 0' });
  assert.equal(quintic.simplified_result, 'x = -2, -1, 0, 1, 2');

  const repeated = expectOk({ mode: 'algebra', operation: 'solve', input: '(x - 1)^3*(x + 1)^2 = 0' });
  assert.equal(repeated.simplified_result, 'x = -1, 1');
  assertTextbookResult(quartic);
  assertTextbookResult(quintic);
  assertTextbookResult(repeated);
});

test('Algebra: Factor pulls out the GCF and applies difference of squares', () => {
  const fourth = expectOk({ mode: 'algebra', operation: 'factor', input: 'x^4 - 16' });
  assert.equal(fourth.simplified_result, '(x^2+4)*(x-2)*(x+2)');
  assert.equal(fourth.raw_result, 'x^4-16');
  assert.match(fourth.simplified_text, /\(x\+2\) · \(x-2\) · \(x²\+4\)/);
  assertTextbookResult(fourth);

  const gcf = expectOk({ mode: 'algebra', operation: 'factor', input: '6x^3 - 6x' });
  assert.equal(gcf.simplified_result, '6*(x-1)*x*(x+1)');
  assert.match(gcf.simplified_text, /6 · \(x\+1\) · x · \(x-1\)/);
  assertTextbookResult(gcf);

  const squares = expectOk({ mode: 'algebra', operation: 'factor', input: '9x^2 - 25' });
  assert.equal(squares.simplified_result, '(3*x-5)*(3*x+5)');
  assertTextbookResult(squares);

  const simplest = expectOk({ mode: 'algebra', operation: 'factor', input: 'x^2 - 4' });
  assert.equal(simplest.simplified_result, '(x-2)*(x+2)');
  assert.match(simplest.simplified_steps[1].note, /greatest common factor/i);
  assert.match(simplest.simplified_steps[1].note, /difference of squares/i);
});

test('Algebra: Expand multiplies powers and collects like terms', () => {
  const result = expectOk({ mode: 'algebra', operation: 'expand', input: '(x + 2)^3' });
  assert.equal(result.simplified_result, 'x^3+6*x^2+12*x+8');
  assert.equal(result.simplified_tex, 'x^{3}+6 \\cdot x^{2}+12 \\cdot x+8');
  assert.equal(result.simplified_text, 'x³+6 · x²+12 · x+8');
  assert.equal(result.raw_result, '(x+2)^3');
  assert.notEqual(result.raw_result, result.simplified_result);
  assertTextbookResult(result);

  const binomial = expectOk({ mode: 'algebra', operation: 'expand', input: '(x - 3)(x + 5)' });
  assert.equal(binomial.simplified_result, 'x^2+2*x-15');
  assertCleanText(binomial.simplified_text, 'expanded binomial');
});

test('Algebra: Substitute replaces a variable and expands the result', () => {
  const result = expectOk({ mode: 'algebra', operation: 'substitute', input: 'x^2 + 3x + 1', variable: 'x', replacement: 'y - 1' });
  assert.equal(result.simplified_result, 'y^2+y-1');
  assert.equal(result.raw_result, '3*y+(y-1)^2-3+1');
  assert.equal(result.variable, 'x');
  assert.equal(result.replacement, 'y - 1');
  assert.notEqual(result.raw_result, result.simplified_result);
  assertTextbookResult(result);

  const withY = expectOk({ mode: 'algebra', operation: 'substitute', input: 'y^2 + 1', variable: 'y', replacement: '2x' });
  assert.equal(withY.simplified_result, '4*x^2+1');
  assertTextbookResult(withY);

  expectError({ mode: 'algebra', operation: 'substitute', input: 'x^2 + 1', variable: 'x', replacement: '' }, /replacement expression/);
});

test('Algebra: invalid operations and equations are rejected with friendly errors', () => {
  expectError({ mode: 'algebra', operation: 'factor', input: 'x^2 = 1' }, /Use Solve for equations/);
  expectError({ mode: 'algebra', operation: 'expand', input: '' }, /Enter an expression/);
  expectError({ mode: 'algebra', operation: 'bogus', input: 'x + 1' }, /valid algebra operation/);
  expectError({ mode: 'algebra', operation: 'solve', input: 'x^2 + 1', variable: '2x' }, /one letter/);
});

test('Algebra: complex roots sort by real then imaginary part, and rational equations stay exact', () => {
  const imaginary = expectOk({ mode: 'algebra', operation: 'solve', input: '4x^2 + 1 = 0' });
  assert.equal(imaginary.simplified_result, 'x = (-1/2)*i, (1/2)*i');
  assertTextbookResult(imaginary);

  const cubic = expectOk({ mode: 'algebra', operation: 'solve', input: 'x^3 = 8' });
  assert.equal(cubic.simplified_result, 'x = -1-3^(1/2)*i, -1+3^(1/2)*i, 2');
  assertTextbookResult(cubic);

  assert.equal(expectOk({ mode: 'algebra', operation: 'solve', input: '2^x = 8' }).simplified_result, 'x = 3');
  assert.equal(expectOk({ mode: 'algebra', operation: 'solve', input: 'x^2 - 2x + 1 = 0' }).simplified_result, 'x = 1');
  assert.equal(expectOk({ mode: 'algebra', operation: 'solve', input: '2x = 4y', variable: 'x' }).simplified_result, 'x = 2*y');
  expectError({ mode: 'algebra', operation: 'solve', input: 'x = x' }, /no variable/);
  expectError({ mode: 'algebra', operation: 'simplify', input: '1/(x - x)' }, /Division by zero/);
});
