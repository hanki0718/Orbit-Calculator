'use strict';

const { nerdamer, OrbitError } = require('./core');

function findMatchingParen(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function isIdentifierChar(ch) {
  return Boolean(ch) && /[A-Za-z0-9_]/.test(ch);
}

/** Replace calls such as cbrt(...) with textbook-neutral exact syntax. */
function rewriteCalls(input, name, handler) {
  const lower = input.toLowerCase();
  const target = name.toLowerCase();
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (lower.startsWith(target, i) && !isIdentifierChar(input[i - 1]) && !isIdentifierChar(input[i + target.length])) {
      let j = i + target.length;
      while (input[j] === ' ') j += 1;
      if (input[j] === '(') {
        const close = findMatchingParen(input, j);
        if (close === -1) throw new OrbitError('A bracket is not closed. Check the brackets and try again.', 'SyntaxError');
        const argsText = input.slice(j + 1, close);
        const args = splitTopLevel(argsText, ',').map((part) => rewriteAll(part.trim()));
        out += handler(args, argsText);
        i = close + 1;
        continue;
      }
    }
    out += input[i];
    i += 1;
  }
  return out;
}

function factorialBigInt(n) {
  let result = 1n;
  for (let i = 2n; i <= n; i += 1n) result *= i;
  return result;
}

function combinatorial(args, kind) {
  if (args.length !== 2) throw new OrbitError(`${kind} needs two values, like ${kind}(10, 3).`, 'InputError');
  let values;
  try {
    values = args.map((arg) => {
      const value = nerdamer(arg).evaluate().buildFunction()();
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('not numeric');
      return value;
    });
  } catch (_error) {
    throw new OrbitError(`${kind} needs two whole numbers.`, 'InputError');
  }
  const [n, r] = values;
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0) {
    throw new OrbitError(`${kind} needs non-negative whole numbers.`, 'InputError');
  }
  if (n > 5000) throw new OrbitError('This value is too large for a hand calculator result.', 'RangeError');
  const bigN = BigInt(n);
  const bigR = BigInt(r);
  if (bigR > bigN) return '0';

  if (kind === 'nPr') {
    let result = 1n;
    for (let i = 0n; i < bigR; i += 1n) result *= bigN - i;
    return result.toString();
  }

  const k = bigR > bigN - bigR ? bigN - bigR : bigR;
  let numerator = 1n;
  for (let i = 0n; i < k; i += 1n) numerator *= bigN - i;
  return (numerator / factorialBigInt(k)).toString();
}

function rewriteAll(text) {
  let out = text;
  let guard = 0;
  let previous;
  do {
    previous = out;
    out = rewriteCalls(out, 'cbrt', (args) => {
      const arg = String(args[0] ?? '').trim();
      if (!arg) throw new OrbitError('cbrt needs one value, like cbrt(8).', 'InputError');
      // Real cube roots of negative numbers are negative (cbrt(-8) = -2).
      let negative = /^-/.test(arg);
      if (!negative) {
        try {
          const value = nerdamer(arg).evaluate().buildFunction()();
          if (typeof value === 'number' && Number.isFinite(value) && value < 0) negative = true;
        } catch (_error) { /* keep the generic form for symbolic arguments */ }
      }
      if (negative) return `(-((0-(${arg}))^(1/3)))`;
      return `((${arg})^(1/3))`;
    });
    out = rewriteCalls(out, 'nCr', (args) => combinatorial(args, 'nCr'));
    out = rewriteCalls(out, 'nPr', (args) => combinatorial(args, 'nPr'));
    guard += 1;
  } while (out !== previous && guard < 20);
  return out;
}

/** Convert user-facing notation into Nerdamer notation. */
function normalizeMathInput(raw) {
  let s = String(raw ?? '').trim();
  if (!s) throw new OrbitError('Enter an expression to calculate.', 'EmptyInput');

  // Common typography and alternate operators.
  s = s
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[\u00D7\u22C5\u00B7]/g, '*')
    .replace(/\u00F7/g, '/')
    .replace(/\*\*/g, '^')
    .replace(/\u03C0/g, 'pi')
    .replace(/\u221E/g, 'Infinity')
    .replace(/\u00B2/g, '^2')
    .replace(/\u00B3/g, '^3')
    .replace(/\u207B\u00B9/g, '^-1')
    .replace(/\u207B\u00B2/g, '^-2')
    .replace(/\u207B\u00B3/g, '^-3');

  // Root signs: √(x), √50, 2√3, √x^2, ∛(8), ∛-8.
  s = s.replace(/\u221A\s*\(/g, 'sqrt(').replace(/\u221B\s*\(/g, 'cbrt(');
  s = s.replace(/\u221A\s*(-?\d+(?:\.\d+)?|[A-Za-z](?:\s*\^\s*(?:\([^)]*\)|-?\d+|[A-Za-z]))?)/g, 'sqrt($1)');
  s = s.replace(/\u221B\s*(-?\d+(?:\.\d+)?|[A-Za-z](?:\s*\^\s*(?:\([^)]*\)|-?\d+|[A-Za-z]))?)/g, 'cbrt($1)');
  s = s.replace(/\u221A/g, 'sqrt').replace(/\u221B/g, 'cbrt');

  // Function aliases.
  s = s
    .replace(/\bsin\s*\^\s*\(?\s*-1\s*\)?\s*\(/gi, 'asin(')
    .replace(/\bcos\s*\^\s*\(?\s*-1\s*\)?\s*\(/gi, 'acos(')
    .replace(/\btan\s*\^\s*\(?\s*-1\s*\)?\s*\(/gi, 'atan(')
    .replace(/\b(?:arcsin|sin\^\(-1\))\s*\(/gi, 'asin(')
    .replace(/\b(?:arccos)\s*\(/gi, 'acos(')
    .replace(/\b(?:arctan)\s*\(/gi, 'atan(')
    .replace(/\bln\s*\(/gi, 'log(')
    .replace(/\bAbs\s*\(/g, 'abs(')
    .replace(/\babs\s*\(/g, 'abs(');

  // Absolute-value bars: |x| -> abs(x), only when a balanced pair exists.
  s = s.replace(/\|([^|]+)\|/g, 'abs($1)');

  // Remove thousands commas and whitespace; keep function-argument commas.
  s = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/\s+/g, '');

  // Exact cube roots and combinatorics.
  s = rewriteAll(s);

  if (!s) throw new OrbitError('Enter an expression to calculate.', 'EmptyInput');
  if (/[=<>]/.test(s) && !/\b(?:Infinity)\b/.test(s)) {
    // Comparisons and equations are handled by the mode-specific callers.
  }
  return s;
}

/** True when a string is a single variable name. */
function isVariableName(text) {
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(String(text ?? '').trim());
}

function normalizeVariable(raw, fallback = 'x') {
  const value = String(raw ?? '').trim();
  if (!value) return fallback;
  if (!isVariableName(value)) throw new OrbitError('Use one letter for the variable, like x.', 'InputError');
  if (/^(?:e|pi|i)$/.test(value)) throw new OrbitError('Choose a variable other than e, π, or i.', 'InputError');
  return value;
}

function normalizeTarget(raw) {
  let s = String(raw ?? '').trim();
  if (!s) throw new OrbitError('Enter the value the variable approaches.', 'EmptyInput');
  s = s
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/\u221E/g, 'Infinity')
    .replace(/\u03C0/g, 'pi')
    .replace(/\b(?:inf|Inf|oo|infinity)\b/gi, 'Infinity')
    .replace(/\s+/g, '');
  return s;
}

function normalizeDirection(raw) {
  const value = String(raw ?? 'auto').trim().toLowerCase();
  if (['+', 'plus', 'right', '+1', 'positive'].includes(value)) return 'plus';
  if (['-', 'minus', 'left', '-1', 'negative'].includes(value)) return 'minus';
  return 'auto';
}

const SUPERSCRIPT_DISPLAY = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', 'x': 'ˣ', y: 'ʸ', n: 'ⁿ', i: 'ⁱ', a: 'ᵃ', b: 'ᵇ', k: 'ᵏ', t: 'ᵗ',
};

function superscriptDisplay(value) {
  const mapped = Array.from(value).map((ch) => SUPERSCRIPT_DISPLAY[ch]);
  return mapped.every(Boolean) ? mapped.join('') : `^(${value})`;
}

/** Turn raw user input into clean textbook-like plain text for labels. */
function prettifyInput(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  s = s
    .replace(/\*\*/g, '^')
    .replace(/sqrt\s*\(/gi, '√(')
    .replace(/cbrt\s*\(/gi, '∛(')
    .replace(/\bpi\b/gi, 'π')
    .replace(/\bInfinity\b/gi, '∞')
    .replace(/\bInf\b/g, '∞')
    .replace(/\b(?:arcsin|asin|sin\s*\^\s*\(?\s*-1\s*\)?)\s*\(/gi, 'sin⁻¹(')
    .replace(/\b(?:arccos|acos|cos\s*\^\s*\(?\s*-1\s*\)?)\s*\(/gi, 'cos⁻¹(')
    .replace(/\b(?:arctan|atan|tan\s*\^\s*\(?\s*-1\s*\)?)\s*\(/gi, 'tan⁻¹(')
    .replace(/\babs\s*\(/gi, 'Abs(')
    .replace(/\bln\s*\(/gi, 'ln(');

  // Superscript simple exponents before turning '-' into a minus sign.
  s = s.replace(/\^\(([^()]+)\)|\^(-?\d+|[A-Za-z])/g, (_m, braced, plain) => superscriptDisplay(braced ?? plain));
  s = s.replace(/\*/g, '·');
  s = s.replace(/(^|[\s(])-/g, '$1−').replace(/-/g, '−');
  s = s.replace(/,/g, ', ');
  return s.replace(/\s+/g, ' ').trim();
}

module.exports = {
  normalizeMathInput,
  normalizeVariable,
  normalizeTarget,
  normalizeDirection,
  prettifyInput,
  splitTopLevel,
  findMatchingParen,
  isVariableName,
};
