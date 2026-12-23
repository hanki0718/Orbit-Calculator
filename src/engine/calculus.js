'use strict';

const { nerdamer, canonical, cleanCanonical, isUnresolved, OrbitError, cleanTeX, texToText } = require('./core');
const { normalizeMathInput, normalizeVariable, normalizeTarget, normalizeDirection, prettifyInput } = require('./normalize');

function friendlyCalculusError(error) {
  if (error instanceof OrbitError) return error;
  const message = String((error && error.message) || error || '');
  if (/division by zero|divide by zero/i.test(message)) return new OrbitError('Division by zero is undefined.', 'MathError');
  if (/unsupported/i.test(message)) return new OrbitError('This calculus operation is not supported for this expression.', 'UnsupportedError');
  return new OrbitError('Could not complete this calculus operation. Check the expression and the settings.', 'SyntaxError');
}

function parseExpression(text) {
  try {
    return nerdamer(text);
  } catch (error) {
    throw friendlyCalculusError(error);
  }
}

function requireExpression(original, operationLabel) {
  if (/(^|[^<>!=])=([^=]|$)/.test(original)) {
    throw new OrbitError(`${operationLabel} works on an expression, not an equation.`, 'InputError');
  }
  return normalizeMathInput(original);
}

function safeTeX(text) {
  try {
    return cleanTeX(nerdamer(text).toTeX());
  } catch (_error) {
    try {
      return cleanTeX(nerdamer(prettifyInput(text)).toTeX());
    } catch (_inner) {
      return '\\text{expression}';
    }
  }
}

/** Remove redundant outer parentheses around a product factor. */
function stripOuterParens(text) {
  let s = String(text ?? '').trim();
  for (;;) {
    if (!(s.startsWith('(') && s.endsWith(')'))) return s;
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] === '(') depth += 1;
      else if (s[i] === ')') {
        depth -= 1;
        if (depth === 0 && i < s.length - 1) { wraps = false; break; }
      }
    }
    if (!wraps) return s;
    s = s.slice(1, -1).trim();
  }
}

/** Split a product string on top-level '*' characters. */
function topLevelFactors(text) {
  const s = String(text ?? '').trim();
  const factors = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === '*' && depth === 0) {
      factors.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  factors.push(s.slice(start).trim());
  return factors.filter(Boolean);
}

/** True when a factor is a polynomial in the variable (not a function or exponential). */
function isPolynomialFactor(text, variable) {
  const s = String(text ?? '').trim();
  if (!s) return false;
  if (!new RegExp(`(^|[^A-Za-z0-9_])${variable}([^A-Za-z0-9_]|$)`).test(s)) return false;
  if (!/^[\d\s+\-*/().^A-Za-z_]+$/.test(s)) return false;
  return polynomialCoeffs(s, variable) !== null;
}

/** Numeric spot-check that two equivalent-looking expressions agree. */
function expressionsEquivalent(a, b, variable) {
  let checked = 0;
  for (const sample of [0.37, 0.83, 1.41, -0.59, 2.17]) {
    try {
      const fnA = nerdamer(a).buildFunction([variable]);
      const fnB = nerdamer(b).buildFunction([variable]);
      const valueA = fnA(sample);
      const valueB = fnB(sample);
      if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) continue;
      if (Math.abs(valueA - valueB) > 1e-7 * Math.max(1, Math.abs(valueA), Math.abs(valueB))) return false;
      checked += 1;
    } catch (_error) { /* skip sample */ }
  }
  return checked >= 2;
}

/**
 * Combine a rational/exponential derivative into one textbook fraction:
 * factor it, move negative powers into the denominator, pull out common
 * non-polynomial factors such as e^(3*x), cancel polynomial GCDs, and keep
 * the denominator factored.
 */
function combineFractionCandidate(exprText, variable) {
  if (!exprText || !variable) return null;
  let factored;
  try {
    factored = cleanCanonical(canonical(nerdamer.factor(exprText)));
  } catch (_error) {
    return null;
  }
  if (!factored || isUnresolved(factored) || factored === exprText) return null;

  const numeratorFactors = [];
  const denominatorFactors = [];
  for (const raw of topLevelFactors(factored)) {
    const stripped = stripOuterParens(raw);
    let match = stripped.match(/^\((.+)\)\^(-?\d+)$/);
    if (!match) match = stripped.match(/^([A-Za-z][A-Za-z0-9_]*)\^(-?\d+)$/);
    if (match) {
      const exponent = Number(match[2]);
      if (Number.isInteger(exponent) && exponent < 0) {
        denominatorFactors.push(`(${match[1]})^${-exponent}`);
        continue;
      }
    }
    numeratorFactors.push(raw);
  }
  if (!denominatorFactors.length) return null;

  let numeratorExpanded;
  try {
    numeratorExpanded = cleanCanonical(canonical(nerdamer.expand(numeratorFactors.join('*'))));
  } catch (_error) {
    return null;
  }
  const terms = splitAdditiveTerms(numeratorExpanded);
  if (!terms.length) return null;

  // Pull out factors shared by every additive term, such as e^(3*x).
  const commonFactors = topLevelFactors(terms[0])
    .filter((factor) => !isPolynomialFactor(stripOuterParens(factor), variable))
    .filter((factor) => terms.every((term) => topLevelFactors(term)
      .some((other) => stripOuterParens(other) === stripOuterParens(factor))));

  let substituted = numeratorExpanded;
  const placeholders = [];
  commonFactors.forEach((factor, index) => {
    const token = stripOuterParens(factor);
    const placeholder = `ORBITFAC${index}`;
    if (!substituted.includes(token)) return;
    substituted = substituted.split(token).join(placeholder);
    placeholders.push({ placeholder, token });
  });

  let numeratorFactored;
  try {
    numeratorFactored = cleanCanonical(canonical(nerdamer.factor(substituted)));
  } catch (_error) {
    return null;
  }
  for (const { placeholder, token } of placeholders) {
    numeratorFactored = numeratorFactored.split(placeholder).join(`(${token})`);
  }

  let denominator;
  try {
    denominator = nerdamer.expand(denominatorFactors.join('*'));
  } catch (_error) {
    return null;
  }

  // Keep sums grouped when factors are joined again with '*'.
  const wrapFactor = (text) => {
    const s = String(text ?? '').trim();
    let depth = 0;
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] === '(') depth += 1;
      else if (s[i] === ')') depth -= 1;
      else if (depth === 0 && (s[i] === '+' || s[i] === '-') && i > 0) return `(${s})`;
    }
    return s;
  };

  const finalNumFactors = [];
  for (const raw of topLevelFactors(numeratorFactored)) {
    const factorText = stripOuterParens(raw);
    if (!isPolynomialFactor(factorText, variable)) {
      finalNumFactors.push(wrapFactor(factorText));
      continue;
    }
    try {
      const factorExpr = nerdamer(factorText);
      const gcdExpr = nerdamer.gcd(factorExpr, denominator);
      const gcdText = cleanCanonical(canonical(gcdExpr));
      if (!gcdText || gcdText === '1') {
        finalNumFactors.push(wrapFactor(factorText));
        continue;
      }
      const quotientText = cleanCanonical(canonical(nerdamer.divide(factorExpr, gcdExpr)));
      const reducedDen = cleanCanonical(canonical(nerdamer.divide(denominator, gcdExpr)));
      if (!quotientText || !reducedDen || isUnresolved(quotientText) || isUnresolved(reducedDen)
        || quotientText.includes('/') || reducedDen.includes('/')) {
        finalNumFactors.push(wrapFactor(factorText));
        continue;
      }
      denominator = nerdamer(reducedDen);
      if (quotientText !== '1') finalNumFactors.push(wrapFactor(quotientText));
    } catch (_error) {
      finalNumFactors.push(wrapFactor(factorText));
    }
  }

  let denominatorText;
  try {
    denominatorText = cleanCanonical(canonical(nerdamer.factor(denominator)));
  } catch (_error) {
    return null;
  }
  if (!denominatorText || isUnresolved(denominatorText)) return null;

  const numeratorText = finalNumFactors.length ? finalNumFactors.join('*') : '1';
  let candidate;
  try {
    candidate = cleanCanonical(canonical(nerdamer(`(${numeratorText})/(${denominatorText})`)));
  } catch (_error) {
    return null;
  }
  if (!candidate || isUnresolved(candidate)) return null;
  if (!expressionsEquivalent(exprText, candidate, variable)) return null;
  return candidate;
}

function tidyExpression(expr, options = {}) {
  const baseText = cleanCanonical(canonical(expr));
  const allowFactor = options.allowFactor !== false;
  const allowSimplify = options.allowSimplify !== false;
  let bestText = baseText;
  let bestLength = Infinity;
  const maxAllowed = Math.max(baseText.length * 2.2, baseText.length + 180);

  const candidates = [];
  if (allowFactor) {
    try {
      candidates.push(cleanCanonical(canonical(nerdamer.factor(expr))));
    } catch (_error) { /* optional */ }
    if (options.variable) {
      try {
        const combined = combineFractionCandidate(baseText, options.variable);
        if (combined) candidates.push(combined);
      } catch (_error) { /* optional */ }
    }
  }
  if (allowSimplify) {
    try {
      candidates.push(cleanCanonical(canonical(nerdamer.simplify(expr))));
    } catch (_error) { /* optional */ }
  }

  for (const candidate of candidates) {
    if (!candidate || isUnresolved(candidate)) continue;
    // A pre-existing simpler expression should stay as it is.
    if (candidate.length > maxAllowed) continue;
    if (candidate.length < bestLength) {
      bestText = candidate;
      bestLength = candidate.length;
    }
  }

  // Keep the original form if every cleaned candidate is larger.
  if (bestLength > baseText.length && options.preferClean !== true) {
    return { text: baseText, cleanText: bestText, changed: bestText !== baseText };
  }
  return { text: bestText, cleanText: baseText, changed: bestText !== baseText };
}

function parseOrder(raw) {
  const value = Number(String(raw ?? '1').trim() || '1');
  if (!Number.isInteger(value) || value < 1 || value > 10) {
    throw new OrbitError('Choose a whole-number derivative order from 1 to 10.', 'InputError');
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* Derivative                                                         */
/* ------------------------------------------------------------------ */

function derivativeOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to differentiate.', 'EmptyInput');
  const normalized = requireExpression(original, 'Differentiation');
  const variable = normalizeVariable(request.variable, 'x');
  const order = parseOrder(request.order);
  const inputExpr = parseExpression(normalized);

  const rawSteps = [];
  const simplifiedSteps = [];
  let rawPass = inputExpr;
  let simpPass = inputExpr;

  for (let pass = 1; pass <= order; pass += 1) {
    const previousSimp = simpPass;
    try {
      rawPass = nerdamer.diff(rawPass, variable);
    } catch (error) {
      throw friendlyCalculusError(error);
    }
    const rawText = cleanCanonical(canonical(rawPass));
    if (isUnresolved(rawText)) {
      throw new OrbitError('This derivative could not be found with the available rules.', 'UnsupportedError');
    }

    let differentiated;
    try {
      differentiated = nerdamer.diff(previousSimp, variable);
    } catch (error) {
      throw friendlyCalculusError(error);
    }
    const differentiatedText = cleanCanonical(canonical(differentiated));
    if (isUnresolved(differentiatedText)) {
      throw new OrbitError('This derivative could not be found with the available rules.', 'UnsupportedError');
    }

    const tidied = tidyExpression(differentiated, { allowFactor: true, allowSimplify: true, variable });
    simpPass = nerdamer(tidied.text);
    const cleanText = cleanCanonical(canonical(simpPass));

    rawSteps.push({
      title: `Differentiate pass ${pass} of ${order}`,
      note: order > 1 ? 'Differentiate exactly, then continue to the next pass.' : 'Apply the sum, product, quotient, and chain rules exactly.',
      tex: safeTeX(rawText),
    });
    simplifiedSteps.push({
      title: `Differentiate pass ${pass} of ${order}`,
      note: order > 1 ? 'Differentiate exactly before simplifying this pass.' : 'Apply the differentiation rules exactly.',
      tex: safeTeX(differentiatedText),
    });
    if (cleanText !== differentiatedText) {
      simplifiedSteps.push({
        title: `Combine and factor pass ${pass}`,
        note: 'Combine fractions and factor common terms so the next pass stays small.',
        tex: safeTeX(cleanText),
      });
    }
  }

  const rawText = cleanCanonical(canonical(rawPass));
  const simplifiedText = cleanCanonical(canonical(simpPass));
  if (isUnresolved(rawText) || isUnresolved(simplifiedText)) {
    throw new OrbitError('This derivative could not be found with the available rules.', 'UnsupportedError');
  }

  const d = variable;
  const headingTeX = order === 1
    ? `\\frac{d}{d${d}}\\left[${safeTeX(normalized)}\\right]`
    : `\\frac{d^{${order}}}{d${d}^{${order}}}\\left[${safeTeX(normalized)}\\right]`;

  return {
    operation: 'derivative',
    operationLabel: 'Derivative',
    order,
    bounds: null,
    input: original,
    variable,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: simplifiedText,
    rawSteps,
    simplifiedSteps,
    headingTeX,
  };
}

/* ------------------------------------------------------------------ */
/* Radical limits at infinity (conjugate rationalization)             */
/* ------------------------------------------------------------------ */

function splitAdditiveTerms(text) {
  const s = String(text ?? '');
  const terms = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (depth === 0 && (ch === '+' || ch === '-') && i > start) {
      // Do not split exponents such as e-5 or 1e-16.
      const prev = s[i - 1];
      if (ch === '-' && (prev === 'e' || prev === 'E')) continue;
      terms.push(s.slice(start, i));
      start = i;
    }
  }
  terms.push(s.slice(start));
  return terms.map((term) => term.trim()).filter(Boolean);
}

function polynomialCoeffs(polyText, variable) {
  try {
    const expanded = nerdamer.expand(polyText);
    const vector = nerdamer.coeffs(expanded, variable);
    const list = typeof vector.toArray === 'function' ? vector.toArray() : Array.from(vector.elements || []);
    const coeffs = list.map((coefficient) => cleanCanonical(canonical(coefficient)));
    const varPattern = new RegExp(`(^|[^A-Za-z0-9_])${variable}([^A-Za-z0-9_]|$)`);
    if (coeffs.some((coefficient) => varPattern.test(coefficient))) return null;
    return coeffs.length ? coeffs : null;
  } catch (_error) {
    return null;
  }
}

function numericValue(text) {
  try {
    const value = nerdamer(String(text)).evaluate().buildFunction()();
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  } catch (_error) {
    return null;
  }
}

function isZeroExpression(text) {
  try {
    const simplified = cleanCanonical(canonical(nerdamer.simplify(String(text))));
    if (simplified === '0') return true;
    const value = numericValue(simplified);
    return value !== null && Math.abs(value) < 1e-10;
  } catch (_error) {
    return false;
  }
}

function parseRadicalTerm(rawTerm) {
  let term = String(rawTerm).trim();
  if (!term) return null;
  let sign = 1;
  if (term.startsWith('+')) term = term.slice(1);
  else if (term.startsWith('-')) {
    sign = -1;
    term = term.slice(1);
  }
  // Coefficient forms: 2*(...)^(1/2), (1/2)*(...)^(1/2), or (...)^(1/2).
  let coefficient = '1';
  let radicand = null;
  if (term.endsWith(')^(1/2)')) {
    const body = term.slice(0, -'^(1/2)'.length);
    if (body.startsWith('(')) {
      radicand = body.slice(1, -1);
    } else if (body.endsWith(')')) {
      // Find the '(' that opens the radicand by scanning from the left.
      let depth = 0;
      let open = -1;
      for (let i = 0; i < body.length; i += 1) {
        if (body[i] === '(') {
          if (depth === 0) open = i;
          depth += 1;
        } else if (body[i] === ')') {
          depth -= 1;
          if (depth === 0 && i === body.length - 1 && open > 0 && body[open - 1] === '*') {
            coefficient = body.slice(0, open - 1);
            radicand = body.slice(open + 1, -1);
            break;
          }
        }
      }
      if (radicand === null) radicand = body;
    }
  }
  if (radicand === null) return null;
  let coeffText = coefficient;
  if (coeffText.startsWith('(') && coeffText.endsWith(')')) coeffText = coeffText.slice(1, -1);
  const coeffValue = numericValue(coeffText);
  if (coeffValue === null) return null;
  return { sign, coefficient: cleanCanonical(canonical(nerdamer(coeffText))), radicand };
}

function formatInfinity(sign) {
  return sign >= 0 ? 'Inf' : '-Inf';
}

function buildLimitValue(expression) {
  try {
    return cleanCanonical(canonical(nerdamer.simplify(expression)));
  } catch (_error) {
    return cleanCanonical(canonical(nerdamer(expression)));
  }
}

/**
 * Evaluate limits at ±∞ for expressions with square-root differences.
 * The conjugate is rationalized, then the leading terms are compared.
 * Returns null when the expression is outside these forms.
 */
function radicalInfinityLimit(exprText, variable, infinitySign) {
  let expandedText;
  try {
    expandedText = canonical(nerdamer.expand(exprText));
  } catch (_error) {
    expandedText = canonical(exprText);
  }

  const terms = splitAdditiveTerms(expandedText);
  const radicals = [];
  const polynomialTerms = [];

  for (const term of terms) {
    const stripped = term.startsWith('+') ? term.slice(1) : term;
    if (stripped.includes('^(1/2)')) {
      const radical = parseRadicalTerm(term);
      if (!radical) return null;
      radicals.push(radical);
    } else {
      polynomialTerms.push(term);
    }
  }
  if (!radicals.length) return null;

  const polyText = polynomialTerms.length
    ? polynomialTerms.map((term, index) => (index === 0 ? term : term.startsWith('-') || term.startsWith('+') ? term : `+${term}`)).join('')
    : '0';

  // sqrt(A) + P(x): a single radical with a linear polynomial remainder.
  if (radicals.length === 1) {
    const radical = radicals[0];
    const aCoeffs = polynomialCoeffs(radical.radicand, variable);
    const pCoeffs = polynomialCoeffs(polyText, variable);
    if (!aCoeffs || !pCoeffs) return null;
    if (aCoeffs.length > 3 || pCoeffs.length > 2) return null;

    const a0 = aCoeffs[0] || '0';
    const a1 = aCoeffs[1] || '0';
    const a2 = aCoeffs[2] || '0';
    const c0 = pCoeffs[0] || '0';
    const k = pCoeffs[1] || '0'; // coefficient of x in P
    const a2Value = numericValue(a2);
    if (a2Value === null || a2Value <= 0) return null;
    // The radical's own sign is folded into `radical.sign` by parseRadicalTerm.
    // parseRadicalTerm strips a leading minus from the whole term, so the true
    // coefficient is sign * coefficient.
    const coeffValue = radical.sign * Number(radical.coefficient);
    if (!Number.isFinite(coeffValue)) return null;

    const sqrtA2Expr = canonical(nerdamer(`(${a2})^(1/2)`).simplify());
    // At ±∞: sqrt(A) ≈ infinitySign * sqrt(a2) * x + infinitySign * a1/(2*sqrt(a2)).
    const leadingExpr = `(${infinitySign})*(${coeffValue})*(${sqrtA2Expr})+(${k})`;
    const leadingValue = numericValue(leadingExpr);
    if (leadingValue === null) return null;

    if (!isZeroExpression(leadingExpr)) {
      const sign = Math.sign(leadingValue) * infinitySign;
      return {
        text: formatInfinity(sign),
        method: 'leading-term',
        conjugate: null,
      };
    }

    // Leading x terms cancel. The next term is sign * a1 / (2*sqrt(a2)).
    const limitExpr = `(${c0})+(${infinitySign})*(${coeffValue})*(${a1})/(2*(${sqrtA2Expr}))`;
    const text = buildLimitValue(limitExpr);
    const conjugate = cleanCanonical(canonical(nerdamer(`(${coeffValue})*(${radical.radicand})^(1/2)+(${k})*${variable}+(${c0})`)));
    // Build the conjugate quotient: (coeff^2*A - (kx+c0)^2) / (coeff*sqrt(A) - (kx+c0))
    // Use the canonical difference-of-squares numerator directly for a clean textbook step.
    let quotient = null;
    try {
      const numerator = cleanCanonical(canonical(nerdamer.expand(`(${coeffValue})^2*(${radical.radicand})-(${k}*${variable}+(${c0}))^2`)));
      const denominator = cleanCanonical(canonical(nerdamer(`(${coeffValue})*(${radical.radicand})^(1/2)-(${k}*${variable}+(${c0}))`)));
      quotient = `\\frac{${safeTeX(numerator)}}{${safeTeX(denominator)}}`;
    } catch (_error) {
      quotient = null;
    }
    return {
      text,
      method: 'conjugate',
      conjugate: quotient,
      conjugateText: conjugate,
    };
  }

  // sqrt(A) ± sqrt(B): rationalize the conjugate when the leading terms cancel.
  if (radicals.length === 2) {
    if (polynomialTerms.length && !isZeroExpression(polyText)) return null;
    const [first, second] = radicals;
    const aCoeffs = polynomialCoeffs(first.radicand, variable);
    const bCoeffs = polynomialCoeffs(second.radicand, variable);
    if (!aCoeffs || !bCoeffs || aCoeffs.length !== 3 || bCoeffs.length !== 3) return null;
    const a2 = aCoeffs[2];
    const b2 = bCoeffs[2];
    if (numericValue(a2) === null || numericValue(a2) <= 0 || numericValue(b2) === null || numericValue(b2) <= 0) return null;

    const ca = first.sign * Number(first.coefficient);
    const cb = second.sign * Number(second.coefficient);
    const sqrtA2 = canonical(nerdamer(`(${a2})^(1/2)`).simplify());
    const sqrtB2 = canonical(nerdamer(`(${b2})^(1/2)`).simplify());
    const leadingExpr = `(${ca})*(${sqrtA2})+(${cb})*(${sqrtB2})`;
    const leadingValue = numericValue(leadingExpr);
    if (leadingValue === null) return null;

    if (!isZeroExpression(leadingExpr)) {
      const sign = Math.sign(leadingValue) * infinitySign;
      return { text: formatInfinity(sign), method: 'leading-term', conjugate: null };
    }

    // (ca^2*A - cb^2*B) / (ca*sqrt(A) - cb*sqrt(B)), with a linear numerator.
    let difference;
    try {
      const expanded = nerdamer.expand(`(${ca})^2*(${first.radicand})-(${cb})^2*(${second.radicand})`);
      difference = canonical(expanded);
    } catch (_error) {
      return null;
    }
    const diffCoeffs = polynomialCoeffs(difference, variable);
    if (!diffCoeffs || diffCoeffs.length > 2) return null;
    const n1 = diffCoeffs[1] || '0';
    const limitExpr = `(${infinitySign})*(${n1})/(2*(${ca})*(${sqrtA2}))`;
    const text = buildLimitValue(limitExpr);
    let quotient = null;
    try {
      quotient = `\\frac{${safeTeX(difference)}}{${safeTeX(`(${ca})*(${first.radicand})^(1/2)-(${cb})*(${second.radicand})^(1/2)`)} }`;
    } catch (_error) {
      quotient = null;
    }
    return { text, method: 'conjugate', conjugate: quotient };
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Limits                                                             */
/* ------------------------------------------------------------------ */

function computeLimit(exprText, variable, target, normalizedDirection) {
  const atPositiveInfinity = target === 'Infinity';
  const atNegativeInfinity = target === '-Infinity';
  const atInfinity = atPositiveInfinity || atNegativeInfinity;

  if (atInfinity) {
    const infinitySign = atNegativeInfinity ? -1 : 1;
    // Auto at infinity defaults to the positive side (+∞ uses the right-hand
    // convention, -∞ uses the left-hand convention).
    const radicalResult = radicalInfinityLimit(exprText, variable, infinitySign);
    if (radicalResult) return { ...radicalResult, directional: false };

    let limit;
    try {
      limit = nerdamer.limit(exprText, variable, target, 'both');
    } catch (_error) {
      limit = null;
    }
    const text = limit ? cleanCanonical(canonical(limit)) : '';
    if (text && !isUnresolved(text)) return { text, method: 'direct', conjugate: null, directional: false };
    throw new OrbitError('The limit could not be found. Check the expression or try a finite target.', 'NoLimit');
  }

  const dir = normalizedDirection === 'plus' ? 'right' : normalizedDirection === 'minus' ? 'left' : 'both';
  const tryLimit = (side) => {
    try {
      const value = nerdamer.limit(exprText, variable, target, side);
      if (!value) return '';
      const text = cleanCanonical(canonical(value));
      return text && !isUnresolved(text) ? text : '';
    } catch (_error) {
      return '';
    }
  };
  const noLimitError = () => new OrbitError('The limit does not exist. The left-hand and right-hand limits do not agree, or the expression is undefined at that point.', 'NoLimit');

  if (dir !== 'both') {
    const text = tryLimit(dir);
    if (text) return { text, method: 'one-sided', conjugate: null, directional: true };
    throw new OrbitError('The limit could not be found. Check the expression and the target value.', 'NoLimit');
  }

  // A two-sided limit exists only when both one-sided limits exist and agree.
  // Nerdamer can return a wrong two-sided value for piecewise expressions such
  // as abs(x)/x, so compare the left and right limits first.
  const left = tryLimit('left');
  const right = tryLimit('right');
  if (left && right) {
    if (limitTextsAgree(left, right)) return { text: left, method: 'two-sided', conjugate: null, directional: false };
    throw noLimitError();
  }
  const both = tryLimit('both');
  if (both) {
    const known = right || left;
    if (!known || limitTextsAgree(both, known)) return { text: both, method: 'direct', conjugate: null, directional: false };
  }
  throw noLimitError();
}

/** True when two exact limit values describe the same value, including ±Infinity. */
function limitTextsAgree(a, b) {
  const x = String(a ?? '').replace(/\s+/g, '');
  const y = String(b ?? '').replace(/\s+/g, '');
  if (x === y) return true;
  const infNorm = (t) => t.replace(/^\+?Infinity$/, 'Inf').replace(/^Inf$/, 'Infinity');
  if (infNorm(x) === infNorm(y)) return true;
  const nx = numericValue(x);
  const ny = numericValue(y);
  if (nx !== null && ny !== null) return Math.abs(nx - ny) <= 1e-9 * Math.max(1, Math.abs(nx), Math.abs(ny));
  return false;
}

function targetTeX(target) {
  if (target === 'Infinity') return '\\infty';
  if (target === '-Infinity') return '-\\infty';
  try {
    return cleanTeX(nerdamer(target).toTeX());
  } catch (_error) {
    return '\\text{target}';
  }
}

function limitOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to take the limit of.', 'EmptyInput');
  const normalized = requireExpression(original, 'Limit');
  const variable = normalizeVariable(request.variable, 'x');
  const targetInput = String(request.target ?? '').trim();
  if (!targetInput) throw new OrbitError('Enter the value the variable approaches, like 0 or ∞.', 'InputError');
  let target = normalizeTarget(targetInput);
  let direction = normalizeDirection(request.direction);
  // Accept a trailing sign on the target, like 0+ or 2-, as the direction.
  const signMatch = target.match(/^(.+?)([+-])$/);
  if (signMatch && !/Infinity$/.test(signMatch[1])) {
    target = signMatch[1];
    if (direction === 'auto') direction = signMatch[2] === '+' ? 'plus' : 'minus';
  }
  parseExpression(normalized);

  const outcome = computeLimit(normalized, variable, target, direction);
  const rawText = cleanCanonical(outcome.text);
  let simplifiedText = rawText;
  try {
    const candidate = cleanCanonical(canonical(nerdamer.simplify(rawText)));
    if (candidate && !isUnresolved(candidate) && candidate.length <= rawText.length + 60) simplifiedText = candidate;
  } catch (_error) { /* keep raw */ }

  const targetRendered = targetTeX(target);
  const directionMark = direction === 'plus' ? '^{+}' : direction === 'minus' ? '^{-}' : '';
  const atInfinity = target === 'Infinity' || target === '-Infinity';
  const headingTeX = `\\lim_{${variable} \\to ${targetRendered}${atInfinity ? '' : directionMark}} ${safeTeX(normalized)}`;

  const rawSteps = [
    { title: 'Identify the limit', tex: headingTeX },
    { title: 'Evaluate the limit', note: outcome.method === 'direct' ? 'Use direct substitution and standard limit laws.' : 'Analyze the dominant terms as the variable approaches the target.', tex: safeTeX(rawText) },
  ];
  const simplifiedSteps = [
    { title: 'Identify the limit', tex: headingTeX },
  ];
  if (outcome.method === 'conjugate') {
    simplifiedSteps.push({
      title: 'Rationalize using the conjugate',
      note: 'Multiply by the conjugate so the cancelling radical factors can be combined.',
      tex: outcome.conjugate || '\\text{Multiply by the conjugate.}',
    });
  }
  if (direction === 'auto' && target === 'Infinity') {
    simplifiedSteps.push({ title: 'Choose the direction', note: 'Auto at positive infinity uses the positive direction.', tex: `\\text{Take the limit as } ${variable} \\to +\\infty.` });
  }
  simplifiedSteps.push({
    title: 'Simplify the limit',
    note: outcome.method === 'conjugate' ? 'Compare the remaining leading terms to get an exact finite value.' : 'Cancel common factors and simplify the exact result.',
    tex: safeTeX(simplifiedText),
  });

  return {
    operation: 'limit',
    operationLabel: 'Limit',
    order: null,
    bounds: null,
    input: original,
    variable,
    target: targetInput,
    direction,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: simplifiedText,
    rawSteps,
    simplifiedSteps,
    headingTeX,
    limitMethod: outcome.method,
  };
}

/* ------------------------------------------------------------------ */
/* Integrals                                                          */
/* ------------------------------------------------------------------ */

function evaluateAntiderivativeAt(antiText, variable, boundText, originalBound) {
  if (boundText === 'Infinity' || boundText === '-Infinity') {
    return computeLimit(antiText, variable, boundText, 'auto').text;
  }
  try {
    const substituted = nerdamer(antiText).sub(variable, `(${boundText})`);
    const tidied = tidyExpression(substituted, { allowFactor: true, allowSimplify: true });
    if (isUnresolved(tidied.text)) throw new Error('unresolved');
    return tidied.text;
  } catch (error) {
    throw new OrbitError(`Could not evaluate the antiderivative at the bound ${originalBound}.`, 'InputError');
  }
}

function integralOperation(request) {
  const original = String(request.input ?? '').trim();
  if (!original) throw new OrbitError('Enter an expression to integrate.', 'EmptyInput');
  const normalized = requireExpression(original, 'Integration');
  const variable = normalizeVariable(request.variable, 'x');
  const lowerInput = String(request.lower ?? '').trim();
  const upperInput = String(request.upper ?? '').trim();
  if ((lowerInput && !upperInput) || (!lowerInput && upperInput)) {
    throw new OrbitError('Enter both limits of integration, or leave both empty for an indefinite integral.', 'InputError');
  }
  const expr = parseExpression(normalized);
  const inputTeX = safeTeX(normalized);

  let anti;
  try {
    anti = nerdamer.integrate(expr, variable);
  } catch (error) {
    throw new OrbitError('No elementary antiderivative was found for this expression.', 'UnsupportedError');
  }
  const antiText = cleanCanonical(canonical(anti));
  if (!antiText || isUnresolved(antiText)) {
    throw new OrbitError('No elementary antiderivative was found for this expression.', 'UnsupportedError');
  }

  // Indefinite integral: append the constant of integration.
  if (!lowerInput && !upperInput) {
    let simplifiedAnti = antiText;
    try {
      const candidate = cleanCanonical(canonical(nerdamer.simplify(anti)));
      if (candidate && !isUnresolved(candidate) && candidate.length <= antiText.length + 120) simplifiedAnti = candidate;
    } catch (_error) { /* keep antiText */ }

    const rawResult = `${antiText}+C`;
    const simplifiedResult = `${simplifiedAnti}+C`;
    const headingTeX = `\\int ${inputTeX}\\,d${variable}`;
    const rawSteps = [
      { title: 'Set up the indefinite integral', tex: headingTeX },
      { title: 'Find an antiderivative', note: 'Integrate term by term using the standard antiderivative rules.', tex: safeTeX(antiText) },
      { title: 'Add the constant of integration', tex: `${safeTeX(antiText)} + C` },
    ];
    const simplifiedSteps = [
      { title: 'Set up the indefinite integral', tex: headingTeX },
      { title: 'Find an antiderivative', note: 'Integrate term by term using the standard antiderivative rules.', tex: safeTeX(simplifiedAnti) },
      { title: 'Add the constant of integration', note: 'Every indefinite integral needs an arbitrary constant C.', tex: `${safeTeX(simplifiedAnti)} + C` },
    ];

    return {
      operation: 'integral',
      operationLabel: 'Indefinite integral',
      order: null,
      bounds: null,
      input: original,
      variable,
      resultKind: 'expression',
      indefinite: true,
      rawResult,
      simpResult: simplifiedResult,
      rawSteps,
      simplifiedSteps,
      headingTeX,
    };
  }

  // Definite integral: evaluate the antiderivative at the bounds with exact arithmetic.
  const lower = normalizeTarget(lowerInput);
  const upper = normalizeTarget(upperInput);
  const upperValue = evaluateAntiderivativeAt(antiText, variable, upper, upperInput);
  const lowerValue = evaluateAntiderivativeAt(antiText, variable, lower, lowerInput);

  let rawText;
  let simplifiedText;
  try {
    rawText = cleanCanonical(canonical(nerdamer(`(${upperValue})-(${lowerValue})`)));
    const simplified = tidyExpression(nerdamer(`(${upperValue})-(${lowerValue})`), { allowFactor: true, allowSimplify: true });
    simplifiedText = cleanCanonical(simplified.text);
    if (simplifiedText === '0' || simplifiedText === '-0') simplifiedText = '0';
  } catch (error) {
    throw friendlyCalculusError(error);
  }
  if (isUnresolved(rawText) || isUnresolved(simplifiedText)) {
    throw new OrbitError('The definite integral could not be evaluated exactly.', 'UnsupportedError');
  }

  const lowerTeX = targetTeX(lower);
  const upperTeX = targetTeX(upper);
  const headingTeX = `\\int_{${lowerTeX}}^{${upperTeX}} ${inputTeX}\\,d${variable}`;
  const rawSteps = [
    { title: 'Set up the definite integral', tex: headingTeX },
    { title: 'Find an antiderivative', note: 'Integrate term by term using the standard antiderivative rules.', tex: safeTeX(antiText) },
    { title: 'Evaluate at the upper bound', tex: safeTeX(upperValue) },
    { title: 'Evaluate at the lower bound', tex: safeTeX(lowerValue) },
    { title: 'Subtract: upper value minus lower value', tex: safeTeX(rawText) },
  ];
  const simplifiedSteps = [
    { title: 'Set up the definite integral', tex: headingTeX },
    { title: 'Find an antiderivative', note: 'Integrate term by term using the standard antiderivative rules.', tex: safeTeX(antiText) },
    { title: 'Apply the Fundamental Theorem of Calculus', note: 'Evaluate the antiderivative at the upper bound and subtract its value at the lower bound.', tex: `\\left[${safeTeX(antiText)}\\right]_{${lowerTeX}}^{${upperTeX}}` },
    { title: 'Simplify the exact value', note: 'Keep the value exact. Do not round a value that should be zero.', tex: safeTeX(simplifiedText) },
  ];

  return {
    operation: 'integral',
    operationLabel: 'Definite integral',
    order: null,
    bounds: { lower: lowerInput, upper: upperInput },
    input: original,
    variable,
    resultKind: 'expression',
    rawResult: rawText,
    simpResult: simplifiedText,
    rawSteps,
    simplifiedSteps,
    headingTeX,
  };
}

const CALCULUS_OPERATIONS = {
  derivative: derivativeOperation,
  integral: integralOperation,
  limit: limitOperation,
};

function calculateCalculus(request) {
  const operation = String(request.operation || 'derivative').toLowerCase();
  const handler = CALCULUS_OPERATIONS[operation];
  if (!handler) throw new OrbitError('Choose a valid calculus operator.', 'InputError');
  return handler(request);
}

module.exports = {
  calculateCalculus,
  CALCULUS_OPERATIONS: Object.keys(CALCULUS_OPERATIONS),
  // Exported for focused tests.
  _internal: {
    radicalInfinityLimit,
    splitAdditiveTerms,
    polynomialCoeffs,
    parseRadicalTerm,
    computeLimit,
    combineFractionCandidate,
    expressionsEquivalent,
    topLevelFactors,
    stripOuterParens,
    isPolynomialFactor,
  },
};
