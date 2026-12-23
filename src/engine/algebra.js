'use strict';

const { nerdamer, canonical, cleanCanonical, isUnresolved, OrbitError, cleanTeX } = require('./core');
const { normalizeMathInput, normalizeVariable, splitTopLevel } = require('./normalize');

function friendlyAlgebraError(error) {
  const message = String((error && error.message) || error || '');
  if (/division by zero|divide by zero/i.test(message)) return new OrbitError('Division by zero is undefined.', 'MathError');
  if (/unsupported/i.test(message)) return new OrbitError('This operation is not supported for this expression.', 'UnsupportedError');
  return new OrbitError('Could not process this expression. Check the brackets and operators.', 'SyntaxError');
}

function parseExpression(text, context = 'expression') {
  try {
    return nerdamer(text);
  } catch (error) {
    throw friendlyAlgebraError(error);
  }
}

function topLevelEqualsIndex(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === '=' && depth === 0 && text[i + 1] !== '=' && text[i - 1] !== '=') return i;
  }
  return -1;
}

function expressionTeX(expr) {
  try {
    return cleanTeX(expr.toTeX());
  } catch (_error) {
    try {
      return cleanTeX(nerdamer(expr.text({ sort: true })).toTeX());
    } catch (_inner) {
      return '\\text{expression}';
    }
  }
}

function requireExpression(original, operationLabel) {
  if (topLevelEqualsIndex(original) !== -1) {
    throw new OrbitError(`${operationLabel} works on an expression. Use Solve for equations.`, 'InputError');
  }
  return normalizeMathInput(original);
}

function inferVariable(exprText, equationText) {
  const candidates = [];
  for (const source of [exprText, equationText]) {
    if (!source) continue;
    try {
      for (const variable of nerdamer(source).variables()) {
        if (!candidates.includes(variable) && !['e', 'pi', 'i', 'C'].includes(variable)) candidates.push(variable);
      }
    } catch (_error) {
      // Ignore; the caller reports a friendly error.
    }
  }
  return candidates[0] || null;
}

function stripOuterParens(text) {
  let s = String(text).trim();
  let changed = true;
  while (changed && s.startsWith('(') && s.endsWith(')')) {
    changed = false;
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] === '(') depth += 1;
      else if (s[i] === ')') {
        depth -= 1;
        if (depth === 0 && i < s.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (wrapsAll) {
      s = s.slice(1, -1).trim();
      changed = true;
    }
  }
  return s;
}

function polynomialDegree(expr, variable) {
  try {
    const expanded = nerdamer.expand(expr);
    const coeffs = nerdamer.coeffs(expanded, variable);
    const list = typeof coeffs.toArray === 'function' ? coeffs.toArray() : Array.from(coeffs.elements || []);
    if (!list.length) return null;
    const texts = list.map((coefficient) => String(coefficient.text ? coefficient.text({ sort: true }) : coefficient));
    if (texts.some((text) => new RegExp(`(^|[^A-Za-z0-9_])${variable}([^A-Za-z0-9_]|$)`).test(text))) return null;
    const highest = texts.length - 1;
    return highest > 0 ? highest : null;
  } catch (_error) {
    return null;
  }
}

function rootSortInfo(rootText) {
  try {
    const evaluated = nerdamer(rootText).evaluate().text();
    const compact = String(evaluated).replace(/\s+/g, '');
    const numeric = Number(compact);
    if (Number.isFinite(numeric)) return { re: numeric, im: 0, numeric: true };

    const cleaned = compact.replace(/\*/g, '');
    if (cleaned === 'i') return { re: 0, im: 1, numeric: false };
    if (cleaned === '-i') return { re: 0, im: -1, numeric: false };
    // Pure imaginary coefficient, for example 0.5i or -3i.
    const pureImaginary = cleaned.match(/^([+-]?(?:\d+\.?\d*|\.\d+)?)i$/);
    if (pureImaginary) {
      const rawIm = pureImaginary[1];
      let im;
      if (rawIm === '' || rawIm === '+') im = 1;
      else if (rawIm === '-') im = -1;
      else im = Number(rawIm);
      if (Number.isFinite(im)) return { re: 0, im, numeric: false };
    }
    const complex = cleaned.match(/^([+-]?(?:\d+\.?\d*|\.\d+)?)([+-](?:\d+\.?\d*|\.\d+)?)?i$/);
    if (complex) {
      const re = complex[1] === '' || complex[1] === '+' ? 0 : complex[1] === '-' ? 0 : Number(complex[1]);
      const rawIm = complex[2] === undefined ? 1 : complex[2];
      let im;
      if (rawIm === '+' || rawIm === '') im = 1;
      else if (rawIm === '-') im = -1;
      else im = Number(rawIm);
      if (Number.isFinite(re) && Number.isFinite(im)) return { re, im, numeric: false };
    }
  } catch (_error) {
    // Fall through to a stable lexical order.
  }
  return { re: Number.POSITIVE_INFINITY, im: Number.POSITIVE_INFINITY, numeric: false };
}

function compareRoots(a, b) {
  const x = rootSortInfo(a.simplified);
  const y = rootSortInfo(b.simplified);
  if (x.re !== y.re) return x.re - y.re;
  if (x.im !== y.im) return x.im - y.im;
  return a.simplified.localeCompare(b.simplified);
}

function simplifyRoot(rootText) {
  let simplified = String(rootText);
  try {
    simplified = cleanCanonical(canonical(nerdamer(rootText).simplify().expand()));
  } catch (_error) {
    // Keep the raw root text.
  }
  return simplified;
}

function rawRootText(root) {
  if (root == null) return '';
  try {
    return typeof root.text === 'function' ? root.text({ sort: true }) : String(root);
  } catch (_error) {
    return String(root);
  }
}

function solutionsFromSolve(equation, variable) {
  let solutionSet;
  try {
    solutionSet = nerdamer.solve(equation, variable);
  } catch (error) {
    throw friendlyAlgebraError(error);
  }
  if (!solutionSet || !solutionSet.elements) return [];
  return Array.from(solutionSet.elements).map((element) => {
    const raw = rawRootText(element);
    return { raw, simplified: simplifyRoot(raw) };
  });
}

function rootKey(root) {
  return root.simplified.replace(/\s+/g, '');
}

function mergeRoots(target, additions) {
  const seen = new Set(target.map(rootKey));
  for (const root of additions) {
    const key = rootKey(root);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    target.push(root);
  }
}

function factorFallbackRoots(equation, variable) {
  const roots = [];
  try {
    const factored = nerdamer.factor(equation);
    const factorText = factored.text({ sort: true });
    const factors = splitTopLevel(factorText, '*').map((part) => stripOuterParens(part.trim())).filter(Boolean);
    for (const factor of factors) {
      if (/^[+\-]?[\d.]+$/.test(factor)) continue;
      let base = factor;
      const power = base.match(/\^\(?\d+\)?$/);
      if (power && base.startsWith('(')) {
        base = stripOuterParens(base.slice(0, power.index));
      }
      if (!new RegExp(`(^|[^A-Za-z0-9_])${variable}([^A-Za-z0-9_]|$)`).test(base)) continue;
      const factorSet = nerdamer.solve(base, variable);
      if (factorSet && factorSet.elements) {
        for (const element of factorSet.elements) {
          const raw = rawRootText(element);
          roots.push({ raw, simplified: simplifyRoot(raw) });
        }
      }
    }
  } catch (_error) {
    // Factoring is an optional recovery path.
  }
  return roots;
}

function solutionSetTeX(variable, roots) {
  const values = roots.map((root) => {
    try {
      return cleanTeX(nerdamer(root).toTeX());
    } catch (_error) {
      return `\\text{${root.replace(/[\\{}]/g, '')}}`;
    }
  }).join(',\\; ');
  return `${variable} = ${values}`;
}

function equationTeX(normalizedEquation) {
  const index = topLevelEqualsIndex(normalizedEquation);
  if (index === -1) return cleanTeX(nerdamer(normalizedEquation).toTeX());
  const lhs = normalizedEquation.slice(0, index);
  const rhs = normalizedEquation.slice(index + 1);
  return `${cleanTeX(nerdamer(lhs).toTeX())} = ${cleanTeX(nerdamer(rhs).toTeX())}`;
}

function solveOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an equation or polynomial to solve.', 'EmptyInput');
  const normalized = normalizeMathInput(original);
  const eqIndex = topLevelEqualsIndex(normalized);
  let equation = normalized;
  let zeroForm;
  if (eqIndex === -1) {
    equation = `${normalized}=0`;
    zeroForm = normalized;
  } else {
    const lhs = normalized.slice(0, eqIndex);
    const rhs = normalized.slice(eqIndex + 1);
    if (!lhs || !rhs) throw new OrbitError('Write an equation with an expression on each side of the equals sign.', 'InputError');
    zeroForm = `(${lhs})-(${rhs})`;
  }

  const inferred = inferVariable(zeroForm, null);
  let variable;
  try {
    variable = normalizeVariable(request.variable, inferred || 'x');
  } catch (error) {
    throw error;
  }
  const usedVariables = (() => {
    try { return nerdamer(zeroForm).variables(); } catch (_error) { return []; }
  })();
  if (!usedVariables.length) {
    throw new OrbitError('There is no variable to solve for. Add a variable such as x.', 'InputError');
  }
  if (!usedVariables.includes(variable)) {
    throw new OrbitError(`The equation does not contain the variable ${variable}.`, 'InputError');
  }

  let roots = solutionsFromSolve(equation, variable);
  let usedFactoring = false;
  const degree = polynomialDegree(zeroForm, variable);
  if (degree && roots.length < degree) {
    const before = roots.length;
    const extra = factorFallbackRoots(zeroForm, variable);
    mergeRoots(roots, extra);
    if (roots.length > before) usedFactoring = true;
  }
  if (!roots.length) {
    throw new OrbitError('No solutions were found for this equation.', 'NoSolution');
  }

  roots.sort(compareRoots);
  const rawRoots = roots.map((root) => root.raw);
  const simplifiedRoots = roots.map((root) => root.simplified);
  const rawTeX = solutionSetTeX(variable, rawRoots);
  const simpTeX = solutionSetTeX(variable, simplifiedRoots);
  const rawResult = `${variable} = ${rawRoots.join(', ')}`;
  const simplifiedResult = `${variable} = ${simplifiedRoots.join(', ')}`;

  let equationTexRendered;
  try {
    equationTexRendered = equationTeX(equation);
  } catch (_error) {
    equationTexRendered = '\\text{equation}';
  }

  const setupNote = eqIndex === -1
    ? 'Treat the expression as an equation equal to zero.'
    : 'Keep both sides of the equation balanced.';
  const rawSteps = [
    { title: 'Write the equation', note: setupNote, tex: equationTexRendered },
    { title: `Solve for ${variable}`, note: 'Find every real and complex root.', tex: rawTeX },
  ];
  const simplifiedSteps = [
    { title: 'Write the equation', note: setupNote, tex: equationTexRendered },
    { title: 'Solve the equation', note: usedFactoring ? 'Factor the polynomial, then set each factor equal to zero.' : 'Use inverse operations, factoring, or the quadratic formula.', tex: `\\text{Set each factor or expression equal to zero, then solve for } ${variable}.` },
    { title: 'List all solutions', note: 'Write repeated roots once and order the roots from least to greatest.', tex: simpTeX },
  ];

  return {
    operation: 'solve',
    operationLabel: 'Solve',
    order: null,
    bounds: null,
    input: original,
    variable,
    resultKind: 'solutions',
    rawResult,
    simpResult: simplifiedResult,
    rawTeX,
    simpTeX,
    rawSteps,
    simplifiedSteps,
    headingTeX: equationTexRendered,
  };
}

function simplifyOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to simplify.', 'EmptyInput');
  const normalized = requireExpression(original, 'Simplify');
  const expr = parseExpression(normalized);
  const rawText = cleanCanonical(canonical(expr));
  let simplifiedText = rawText;

  try {
    const candidate = cleanCanonical(canonical(expr.simplify()));
    if (candidate && !isUnresolved(candidate)) simplifiedText = candidate;
  } catch (_error) {
    // Keep the raw result.
  }

  let factorCandidate = null;
  try {
    const factored = cleanCanonical(canonical(nerdamer.factor(rawText)));
    if (factored && !isUnresolved(factored)) factorCandidate = factored;
  } catch (_error) {
    // Optional.
  }

  if (factorCandidate && (simplifiedText === rawText || factorCandidate.length + 3 < simplifiedText.length)) {
    if (factorCandidate.length <= Math.max(rawText.length * 2, rawText.length + 120)) simplifiedText = factorCandidate;
  }
  if (simplifiedText.length > Math.max(rawText.length * 2, rawText.length + 160) && factorCandidate) {
    simplifiedText = factorCandidate;
  }

  const rawSteps = [
    { title: 'Start with the expression', tex: nerdamer(rawText).toTeX() },
    { title: 'Raw engine result', note: 'The expression is written in expanded canonical form before cleanup.', tex: nerdamer(rawText).toTeX() },
  ];
  const simplifiedSteps = [
    { title: 'Start with the expression', tex: nerdamer(rawText).toTeX() },
    { title: 'Simplify', note: 'Combine like terms, cancel common factors, and apply identities.', tex: nerdamer(simplifiedText).toTeX() },
  ];

  return {
    operation: 'simplify',
    operationLabel: 'Simplify',
    order: null,
    bounds: null,
    input: original,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: simplifiedText,
    rawSteps,
    simplifiedSteps,
    headingTeX: expressionTeX(expr),
  };
}

function factorOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to factor.', 'EmptyInput');
  const normalized = requireExpression(original, 'Factor');
  const expr = parseExpression(normalized);
  const rawText = cleanCanonical(canonical(expr));

  let factoredText;
  try {
    factoredText = cleanCanonical(canonical(nerdamer.factor(expr)));
  } catch (error) {
    throw friendlyAlgebraError(error);
  }
  if (!factoredText || isUnresolved(factoredText)) {
    throw new OrbitError('This expression could not be factored.', 'UnsupportedError');
  }

  const rawSteps = [
    { title: 'Start with the expression', tex: nerdamer(rawText).toTeX() },
    { title: 'Raw result', note: 'The raw snapshot keeps the expression un-factored.', tex: nerdamer(rawText).toTeX() },
  ];
  const simplifiedSteps = [
    { title: 'Start with the expression', tex: nerdamer(rawText).toTeX() },
    { title: 'Factor completely', note: 'Pull out the greatest common factor first. Then apply the difference of squares or another special product where it fits.', tex: nerdamer(factoredText).toTeX() },
  ];

  return {
    operation: 'factor',
    operationLabel: 'Factor',
    order: null,
    bounds: null,
    input: original,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: factoredText,
    rawSteps,
    simplifiedSteps,
    headingTeX: expressionTeX(expr),
  };
}

function expandOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to expand.', 'EmptyInput');
  const normalized = requireExpression(original, 'Expand');
  const expr = parseExpression(normalized);
  const rawText = cleanCanonical(canonical(expr));

  let expandedText;
  try {
    // Do not call simplify() after expand(): Nerdamer can re-factor a perfect cube.
    const expanded = expr.expand();
    expandedText = cleanCanonical(canonical(expanded));
  } catch (error) {
    throw friendlyAlgebraError(error);
  }

  const rawSteps = [
    { title: 'Start with the expression', tex: nerdamer(rawText).toTeX() },
    { title: 'Raw result', note: 'The raw snapshot keeps the expression in its original form.', tex: nerdamer(rawText).toTeX() },
  ];
  const simplifiedSteps = [
    { title: 'Start with the expression', tex: nerdamer(rawText).toTeX() },
    { title: 'Expand', note: 'Multiply each factor, then collect like terms.', tex: nerdamer(expandedText).toTeX() },
  ];

  return {
    operation: 'expand',
    operationLabel: 'Expand',
    order: null,
    bounds: null,
    input: original,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: expandedText,
    rawSteps,
    simplifiedSteps,
    headingTeX: null,
  };
}

function substituteOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to substitute into.', 'EmptyInput');
  const normalized = requireExpression(original, 'Substitute');
  const expr = parseExpression(normalized);
  const variable = normalizeVariable(request.variable, 'x');
  const replacementInput = String(request.replacement ?? '').trim();
  if (!replacementInput) throw new OrbitError('Enter the replacement expression, like y − 1.', 'InputError');
  if (topLevelEqualsIndex(replacementInput) !== -1) throw new OrbitError('Enter only the replacement expression, not an equation.', 'InputError');
  const replacement = normalizeMathInput(replacementInput);

  let rawText;
  let simplifiedText;
  try {
    const substituted = expr.sub(variable, replacement);
    rawText = cleanCanonical(canonical(substituted));
    let simplified = substituted.expand();
    try { simplified = simplified.simplify(); } catch (_error) { /* keep expanded */ }
    simplifiedText = cleanCanonical(canonical(simplified));
  } catch (error) {
    throw friendlyAlgebraError(error);
  }

  let replacementTeX;
  let variableTeX;
  try {
    replacementTeX = cleanTeX(nerdamer(replacement).toTeX());
    variableTeX = cleanTeX(nerdamer(variable).toTeX());
  } catch (_error) {
    replacementTeX = '\\text{replacement}';
    variableTeX = variable;
  }

  const rawSteps = [
    { title: `Substitute ${variable} = ${replacementTeX}`, note: 'Replace every occurrence of the variable, then keep the exact result.', tex: nerdamer(rawText).toTeX() },
    { title: 'Raw result', tex: nerdamer(rawText).toTeX() },
  ];
  const simplifiedSteps = [
    { title: `Substitute ${variable} = ${replacementTeX}`, note: 'Replace every occurrence of the variable.', tex: nerdamer(rawText).toTeX() },
    { title: 'Expand and simplify', note: 'Expand the substitution and collect like terms.', tex: nerdamer(simplifiedText).toTeX() },
  ];

  return {
    operation: 'substitute',
    operationLabel: 'Substitute',
    order: null,
    bounds: null,
    input: original,
    variable,
    replacement: replacementInput,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: simplifiedText,
    rawSteps,
    simplifiedSteps,
    headingTeX: `\\text{Substitute } ${variableTeX} = ${replacementTeX}`,
  };
}

const ALGEBRA_OPERATIONS = {
  solve: solveOperation,
  simplify: simplifyOperation,
  factor: factorOperation,
  expand: expandOperation,
  substitute: substituteOperation,
};

function calculateAlgebra(request) {
  const operation = String(request.operation || 'simplify').toLowerCase();
  const handler = ALGEBRA_OPERATIONS[operation];
  if (!handler) throw new OrbitError('Choose a valid algebra operation.', 'InputError');
  return handler(request);
}

module.exports = {
  calculateAlgebra,
  ALGEBRA_OPERATIONS: Object.keys(ALGEBRA_OPERATIONS),
  // Exported for focused tests.
  _internal: { rootSortInfo, compareRoots, polynomialDegree },
};
