'use strict';

const { nerdamer, canonical, cleanCanonical, isUnresolved, OrbitError } = require('./core');
const { normalizeMathInput } = require('./normalize');

function friendlyStandardError(error) {
  const message = String((error && error.message) || error || '');
  if (/division by zero|divide by zero|Division by zero/i.test(message)) {
    return new OrbitError('Division by zero is undefined.', 'MathError');
  }
  if (/unsupported function\s+([A-Za-z0-9_]+)/i.test(message)) {
    const name = message.match(/unsupported function\s+([A-Za-z0-9_]+)/i)[1];
    return new OrbitError(`The function “${name}” is not supported here.`, 'UnsupportedError');
  }
  if (/precision|too large|range/i.test(message)) {
    return new OrbitError('This value is too large to show exactly here.', 'RangeError');
  }
  return new OrbitError('Could not evaluate this expression. Check the brackets and operators.', 'SyntaxError');
}

function evaluateStandard(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to calculate.', 'EmptyInput');
  if (/(^|[^<>!=])=([^=]|$)/.test(original)) {
    throw new OrbitError('Standard mode evaluates expressions. Switch to Algebra to solve an equation.', 'InputError');
  }

  const normalized = normalizeMathInput(original);
  if (/[<>]/.test(normalized)) {
    throw new OrbitError('Standard mode does not evaluate inequalities.', 'InputError');
  }

  let rawExpr;
  try {
    rawExpr = nerdamer(normalized);
  } catch (error) {
    throw friendlyStandardError(error);
  }

  const setupTeX = rawExpr.toTeX();
  let rawText = cleanCanonical(canonical(rawExpr));
  let simpText = rawText;

  try {
    const simplified = rawExpr.simplify();
    const candidate = cleanCanonical(canonical(simplified));
    if (candidate && !isUnresolved(candidate)) simpText = candidate;
  } catch (_error) {
    // Keep the exact raw result when simplification is not available.
  }

  if (!rawText || isUnresolved(rawText)) {
    throw new OrbitError('Could not evaluate this expression. Check the brackets and operators.', 'SyntaxError');
  }

  const rawSteps = [
    { title: 'Write the calculation exactly', note: 'Use exact fractions, roots, factorials, and counting formulas.', tex: setupTeX },
    { title: 'Evaluate', note: 'Keep the result exact. No decimal rounding is used.', tex: nerdamer(rawText).toTeX() },
  ];
  const simplifiedSteps = [
    { title: 'Write the calculation exactly', note: 'Use exact fractions, roots, factorials, and counting formulas.', tex: setupTeX },
    { title: 'Simplify the exact result', note: 'Combine numbers and reduce fractions and roots.', tex: nerdamer(simpText).toTeX() },
  ];

  return {
    operation: 'evaluate',
    operationLabel: 'Evaluate',
    order: null,
    bounds: null,
    input: original,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: simpText,
    rawSteps,
    simplifiedSteps,
    headingTeX: null,
  };
}

module.exports = { evaluateStandard };
