'use strict';

const { nerdamer, canonical, cleanCanonical, cleanTeX, texToText, evaluateDecimal, isUnresolved } = require('./core');
const { normalizeMathInput } = require('./normalize');
const { calculate } = require('./calculate');

/* ------------------------------------------------------------------ */
/* Answer equivalence                                                  */
/* ------------------------------------------------------------------ */

function canonOf(text) {
  try {
    return cleanCanonical(canonical(nerdamer(String(text))));
  } catch (_error) {
    return String(text ?? '').trim();
  }
}

function texOf(text) {
  try {
    return cleanTeX(nerdamer(String(text)).toTeX());
  } catch (_error) {
    return `\\text{${String(text ?? '').replace(/[\\{}]/g, '')}}`;
  }
}

function evalAt(text, x) {
  const expr = nerdamer(String(text));
  let fn;
  try {
    fn = expr.buildFunction(['x']);
  } catch (_error) {
    fn = null;
  }
  if (fn) {
    const value = fn(x);
    if (typeof value === 'number') return value;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : NaN;
  }
  return nerdamer(expr.sub('x', String(x))).evaluate().buildFunction()();
}

function infinityNormalize(text) {
  return String(text ?? '')
    .replace(/\u221E/g, 'Infinity')
    .replace(/\b(?:inf|oo|infinity)\b/gi, 'Infinity')
    .replace(/\s+/g, '');
}

/** True when two expressions agree symbolically or numerically. */
function expressionsEquivalent(a, b) {
  const left = canonOf(a);
  const right = canonOf(b);
  if (left === right) return true;
  if (infinityNormalize(left) === infinityNormalize(right)) {
    return /Infinity/.test(infinityNormalize(left));
  }

  let checked = 0;
  for (const sample of [0.37, 0.83, 1.41, -0.59, 2.17, -1.73]) {
    let va;
    let vb;
    try {
      va = evalAt(left, sample);
      vb = evalAt(right, sample);
    } catch (_error) {
      continue;
    }
    if (!Number.isFinite(va) || !Number.isFinite(vb)) continue;
    if (Math.abs(va - vb) > 1e-7 * Math.max(1, Math.abs(va), Math.abs(vb))) return false;
    checked += 1;
  }
  if (checked >= 2) return true;

  try {
    const diff = nerdamer(`(${left})-(${right})`);
    return cleanCanonical(canonical(nerdamer.simplify(diff))) === '0';
  } catch (_error) {
    return false;
  }
}

function normalizeUserAnswer(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  try {
    return normalizeMathInput(text);
  } catch (_error) {
    return null;
  }
}

function splitSetAnswer(text) {
  return String(text ?? '')
    .split(/[,;]/)
    .map((part) => part.trim().replace(/^[A-Za-z]\s*=\s*/, ''))
    .filter(Boolean);
}

function checkSetAnswer(user, expectedList) {
  const parts = splitSetAnswer(user);
  const expected = Array.isArray(expectedList) ? expectedList : [expectedList];
  if (parts.length !== expected.length) return false;
  const remaining = expected.slice();
  for (const part of parts) {
    const normalized = normalizeUserAnswer(part);
    if (!normalized) return false;
    const index = remaining.findIndex((item) => expressionsEquivalent(normalized, String(item)));
    if (index === -1) return false;
    remaining.splice(index, 1);
  }
  return remaining.length === 0;
}

/**
 * Check a user's answer against the expected answer.
 * kind: 'expr' (default), 'set', 'antiderivative' (any constant C allowed).
 */
function checkAnswer(userInput, expected, kind = 'expr') {
  const raw = String(userInput ?? '').trim();
  if (!raw) return false;

  if (kind === 'set') {
    try {
      return checkSetAnswer(raw, expected);
    } catch (_error) {
      return false;
    }
  }

  if (kind === 'antiderivative') {
    const user = normalizeUserAnswer(raw);
    if (!user) return false;
    try {
      const userDerivative = nerdamer.diff(user, 'x');
      const expectedDerivative = nerdamer.diff(String(expected), 'x');
      return expressionsEquivalent(
        cleanCanonical(canonical(userDerivative)),
        cleanCanonical(canonical(expectedDerivative)),
      );
    } catch (_error) {
      return false;
    }
  }

  // Infinities: accept ∞, Inf, Infinity and oo spellings.
  const infUser = infinityNormalize(raw);
  const infExpected = infinityNormalize(expected);
  if (/^-?Infinity$/.test(infExpected)) return infUser === infExpected;

  const user = normalizeUserAnswer(raw);
  if (!user) return false;
  try {
    return expressionsEquivalent(user, String(expected));
  } catch (_error) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Built-in offline lessons                                            */
/* ------------------------------------------------------------------ */

function challenge(prompt, promptTex, answer, kind = 'expr', request = null) {
  return { prompt, promptTex, answer, kind, request };
}

function slide(title, paragraphs, bullets = [], formulaTex = '') {
  return { title, paragraphs, bullets, formulaTex };
}

const LESSONS = [
  {
    id: 'std-order-ops',
    track: 'standard',
    title: 'Order of operations',
    summary: [
      'Evaluate brackets first, then exponents and roots, then multiplication and division from left to right, and finally addition and subtraction from left to right.',
      'A fraction bar acts like a bracket: evaluate the whole top and the whole bottom before you divide.',
    ],
    slides: [
      slide('Introduction', [
        'Order of operations is the set of rules that tells you which part of a calculation to do first.',
        'Without the rules, the same expression could give different answers.',
      ], ['Brackets first', 'Exponents and roots next', 'Multiply and divide left to right', 'Add and subtract left to right']),
      slide('Key facts', [
        'Multiplication and division have the same priority. Do them from left to right.',
        'Addition and subtraction also have the same priority. A fraction bar groups the top and the bottom like brackets.',
      ], [], '\\text{Brackets} \\;\\to\\; \\text{Exponents} \\;\\to\\; \\times,\\div \\;\\to\\; +,-'),
    ],
    example: {
      statement: 'Work through 2 + 3 × (4 + 1)² step by step.',
      promptTex: '2 + 3 \\times (4 + 1)^{2}',
      resultText: '77',
      request: { mode: 'standard', input: '2 + 3 * (4 + 1)^2' },
    },
    challenges: [
      challenge('Evaluate 5 + 2 × 3²', '5 + 2 \\times 3^{2}', '23', 'expr', { mode: 'standard', input: '5 + 2 * 3^2' }),
      challenge('Evaluate (8 − 3)² ÷ 5 + 4', '(8 - 3)^{2} \\div 5 + 4', '9', 'expr', { mode: 'standard', input: '(8 - 3)^2 / 5 + 4' }),
      challenge('Evaluate 20 ÷ (2 × 5) + 6', '20 \\div (2 \\times 5) + 6', '8', 'expr', { mode: 'standard', input: '20 / (2 * 5) + 6' }),
    ],
  },
  {
    id: 'std-radicals',
    track: 'standard',
    title: 'Radicals and rationalizing',
    summary: [
      'Pull perfect squares out of a square root: √(a²b) = a√b for positive a.',
      'Multiply radicals by combining the numbers under the root. To remove a root from a denominator, multiply by the conjugate.',
    ],
    slides: [
      slide('Introduction', [
        'A radical asks for the side length of a square with a given area.',
        'Simplifying radicals makes exact answers easier to compare and combine.',
      ], ['Pull perfect squares out of the root', 'Multiply radicals under one root', 'Use a conjugate to clear a root from a denominator']),
      slide('Key facts', [
        'Pull out perfect-square factors. For example, √72 = √(36 · 2) = 6√2.',
        'To remove a root from a denominator, multiply the top and the bottom by the conjugate.',
      ], [], '\\sqrt{a^{2}b}=a\\sqrt{b},\\qquad \\frac{1}{\\sqrt{a}-b}=\\frac{\\sqrt{a}+b}{a-b^{2}}'),
    ],
    example: {
      statement: 'Simplify 1 / (√(9 + 16) − ∛8).',
      promptTex: '\\frac{1}{\\sqrt{9+16}-\\sqrt[3]{8}}',
      resultText: '(1)/(3)',
      request: { mode: 'standard', input: '1/(√(9+16) - ∛(8))' },
    },
    challenges: [
      challenge('Simplify √45', '\\sqrt{45}', '3*sqrt(5)', 'expr', { mode: 'standard', input: 'sqrt(45)' }),
      challenge('Simplify √12 × √3', '\\sqrt{12} \\times \\sqrt{3}', '6', 'expr', { mode: 'standard', input: 'sqrt(12) * sqrt(3)' }),
      challenge('Rationalize 1 / (√5 − 2)', '\\frac{1}{\\sqrt{5}-2}', 'sqrt(5)+2', 'expr', { mode: 'standard', input: '1/(sqrt(5)-2)' }),
    ],
  },
  {
    id: 'std-combinatorics',
    track: 'standard',
    title: 'Factorials, nPr, and nCr',
    summary: [
      'n! is the product of every whole number from n down to 1.',
      'nPr counts ordered arrangements: nPr(n, r) = n! / (n − r)!. nCr counts unordered groups: nCr(n, r) = n! / (r!(n − r)!).',
    ],
    slides: [
      slide('Introduction', [
        'Combinatorics counts arrangements and selections without listing each one.',
        'Factorials, permutations, and combinations are the three main tools.',
      ], ['n! = n · (n − 1) · … · 1', 'nPr counts ordered arrangements', 'nCr counts unordered groups']),
      slide('Key facts', [
        'Permutations count ordered lists, so the order of the items matters.',
        'Combinations count groups where the order does not matter. Both values are whole numbers.',
      ], [], '{}^{n}P_{r}=\\frac{n!}{(n-r)!},\\qquad \\binom{n}{r}=\\frac{n!}{r!(n-r)!}'),
    ],
    example: {
      statement: 'Find nCr(10, 3) + nPr(5, 2).',
      promptTex: '\\binom{10}{3} + {}^{5}P_{2}',
      resultText: '140',
      request: { mode: 'standard', input: 'nCr(10,3) + nPr(5,2)' },
    },
    challenges: [
      challenge('Evaluate nPr(7, 3)', '{}^{7}P_{3}', '210', 'expr', { mode: 'standard', input: 'nPr(7, 3)' }),
      challenge('Evaluate nCr(9, 4)', '\\binom{9}{4}', '126', 'expr', { mode: 'standard', input: 'nCr(9, 4)' }),
      challenge('Evaluate 5! / (2! × 3!)', '\\frac{5!}{2! \\times 3!}', '10', 'expr', { mode: 'standard', input: '5! / (2! * 3!)' }),
    ],
  },
  {
    id: 'alg-expand',
    track: 'algebra',
    title: 'Expanding expressions',
    summary: [
      'Use the distributive law. Multiply every term in the first bracket by every term in the second bracket, then collect like terms.',
      'For a binomial cube, (x + a)³ = x³ + 3ax² + 3a²x + a³.',
    ],
    slides: [
      slide('Introduction', [
        'Expanding means multiplying out brackets to write an expression as a sum of terms.',
        'Expanding is the reverse of factoring.',
      ], ['Multiply every term in the first bracket by every term in the second bracket', 'Write each product first, then collect like terms']),
      slide('Key facts', [
        'A binomial square follows a short pattern: (a + b)² = a² + 2ab + b².',
        'A binomial cube follows another pattern: (a + b)³ = a³ + 3a²b + 3ab² + b³.',
      ], [], '(x+a)(x+b)=x^{2}+(a+b)x+ab'),
    ],
    example: {
      statement: 'Expand (x + 2)³.',
      promptTex: '(x+2)^{3}',
      resultText: 'x³+6 · x²+12 · x+8',
      request: { mode: 'algebra', operation: 'expand', input: '(x+2)^3' },
    },
    challenges: [
      challenge('Expand (x + 3)(x − 4)', '(x+3)(x-4)', 'x^2-x-12', 'expr', { mode: 'algebra', operation: 'expand', input: '(x+3)*(x-4)' }),
      challenge('Expand (2x − 1)(x + 5)', '(2x-1)(x+5)', '2*x^2+9*x-5', 'expr', { mode: 'algebra', operation: 'expand', input: '(2*x-1)*(x+5)' }),
      challenge('Expand (x + 1)(x + 2)(x + 3)', '(x+1)(x+2)(x+3)', 'x^3+6*x^2+11*x+6', 'expr', { mode: 'algebra', operation: 'expand', input: '(x+1)*(x+2)*(x+3)' }),
    ],
  },
  {
    id: 'alg-factor',
    track: 'algebra',
    title: 'Factoring expressions',
    summary: [
      'Look for a common factor first. Then try special patterns: a² − b² = (a − b)(a + b), and for x² + bx + c find two numbers whose product is c and sum is b.',
      'For ax² + bx + c, split the middle term or use the ac method, then check by expanding.',
    ],
    slides: [
      slide('Introduction', [
        'Factoring writes a sum as a product of simpler factors. It reverses expanding.',
        'Factoring is the fastest way to solve many polynomial equations.',
      ], ['Look for a common factor first', 'Try the difference of squares', 'For x² + bx + c, find two numbers with product c and sum b']),
      slide('Key facts', [
        'For x² + bx + c, the two numbers multiply to c and add to b.',
        'For ax² + bx + c, multiply a by c, split the middle term, and group. Always check by expanding.',
      ], [], 'a^{2}-b^{2}=(a-b)(a+b),\\qquad a^{3}-b^{3}=(a-b)(a^{2}+ab+b^{2})'),
    ],
    example: {
      statement: 'Factor x⁴ − 16 completely.',
      promptTex: 'x^{4}-16',
      resultText: '(x+2) · (x-2) · (x²+4)',
      request: { mode: 'algebra', operation: 'factor', input: 'x^4-16' },
    },
    challenges: [
      challenge('Factor x² + 7x + 10', 'x^{2}+7x+10', '(x+2)*(x+5)', 'expr', { mode: 'algebra', operation: 'factor', input: 'x^2+7*x+10' }),
      challenge('Factor x² − 9', 'x^{2}-9', '(x-3)*(x+3)', 'expr', { mode: 'algebra', operation: 'factor', input: 'x^2-9' }),
      challenge('Factor 2x² + 7x + 3', '2x^{2}+7x+3', '(2*x+1)*(x+3)', 'expr', { mode: 'algebra', operation: 'factor', input: '2*x^2+7*x+3' }),
    ],
  },
  {
    id: 'alg-roots',
    track: 'algebra',
    title: 'Quadratic and cubic roots',
    summary: [
      'A product is zero only when one of its factors is zero. Factor the equation and solve each factor.',
      'For ax² + bx + c = 0, the quadratic formula is x = (−b ± √(b² − 4ac)) / (2a). For cubics, test simple rational roots and divide them out.',
    ],
    slides: [
      slide('Introduction', [
        'A root of an equation is a value that makes the equation true.',
        'If a product equals zero, at least one of its factors must be zero.',
      ], ['Factor first, then set each factor to zero', 'Use the quadratic formula for quadratics that do not factor', 'For cubics, test simple rational roots first']),
      slide('Key facts', [
        'The quadratic formula gives the roots of every quadratic equation. The discriminant b² − 4ac tells how many real roots exist.',
        'For a cubic, once you find one root r, divide by (x − r) to leave a quadratic.',
      ], [], 'x=\\frac{-b\\pm\\sqrt{b^{2}-4ac}}{2a}'),
    ],
    example: {
      statement: 'Solve x³ − 6x² + 11x − 6 = 0.',
      promptTex: 'x^{3}-6x^{2}+11x-6=0',
      resultText: 'x = 1, 2, 3',
      request: { mode: 'algebra', operation: 'solve', input: 'x^3 - 6x^2 + 11x - 6 = 0', variable: 'x' },
    },
    challenges: [
      challenge('Solve x² − 5x + 6 = 0 (list the roots, like 2, 3)', 'x^{2}-5x+6=0', ['2', '3'], 'set', { mode: 'algebra', operation: 'solve', input: 'x^2-5*x+6=0', variable: 'x' }),
      challenge('Solve x² + 2x − 8 = 0 (list the roots)', 'x^{2}+2x-8=0', ['-4', '2'], 'set', { mode: 'algebra', operation: 'solve', input: 'x^2+2*x-8=0', variable: 'x' }),
      challenge('Solve x³ − 4x = 0 (list the roots)', 'x^{3}-4x=0', ['-2', '0', '2'], 'set', { mode: 'algebra', operation: 'solve', input: 'x^3-4*x=0', variable: 'x' }),
    ],
  },
  {
    id: 'calc-limits',
    track: 'calculus',
    title: 'Limits and one-sided limits',
    summary: [
      'Try direct substitution first. If you get 0/0, simplify or factor and cancel. For limits at infinity, compare the highest powers of the variable.',
      'A one-sided limit only approaches from one side. A vertical asymptote gives +∞ or −∞ depending on the side and the sign of the denominator.',
    ],
    slides: [
      slide('Introduction', [
        'A limit describes the value a function approaches as the input gets close to a target.',
        'Limits are the foundation of derivatives and integrals.',
      ], ['Try direct substitution first', 'If 0/0 appears, simplify or cancel', 'At infinity, compare the highest powers', 'One-sided limits approach from one side only']),
      slide('Key facts', [
        'A one-sided limit uses the side of approach, written with a small + or − next to the target.',
        'Near a vertical asymptote the limit is +∞ or −∞ depending on the sign of the denominator.',
      ], [], '\\lim_{x \\to a^{+}} f(x),\\qquad \\lim_{x \\to a^{-}} f(x)'),
    ],
    example: {
      statement: 'Find the limit of √(4x² + 5x) − 2x as x → ∞.',
      promptTex: '\\lim_{x \\to \\infty} \\left(\\sqrt{4x^{2}+5x}-2x\\right)',
      resultText: '(5)/(4)',
      request: { mode: 'calculus', operation: 'limit', input: 'sqrt(4x^2+5x) - 2x', variable: 'x', target: '∞', direction: 'auto' },
    },
    challenges: [
      challenge('Evaluate lim x→2 of (x² + 3x)', '\\lim_{x \\to 2} (x^{2}+3x)', '10', 'expr', { mode: 'calculus', operation: 'limit', input: 'x^2 + 3*x', variable: 'x', target: '2', direction: 'auto' }),
      challenge('Evaluate lim x→∞ of (5x² + x) / (2x² − 1)', '\\lim_{x \\to \\infty} \\frac{5x^{2}+x}{2x^{2}-1}', '5/2', 'expr', { mode: 'calculus', operation: 'limit', input: '(5*x^2 + x)/(2*x^2 - 1)', variable: 'x', target: '∞', direction: 'auto' }),
      challenge('Evaluate lim x→0+ of 1/x (use ∞ for infinity)', '\\lim_{x \\to 0^{+}} \\frac{1}{x}', 'Infinity', 'expr', { mode: 'calculus', operation: 'limit', input: '1/x', variable: 'x', target: '0', direction: '+' }),
    ],
  },
  {
    id: 'calc-derivatives',
    track: 'calculus',
    title: 'Derivatives and the chain rule',
    summary: [
      'The power rule says d/dx (xⁿ) = n·xⁿ⁻¹. The chain rule says d/dx f(g(x)) = f′(g(x))·g′(x).',
      'For products use (uv)′ = u′v + uv′. For quotients use (u/v)′ = (u′v − uv′)/v².',
    ],
    slides: [
      slide('Introduction', [
        'A derivative measures how fast a function changes at a point. It is the slope of the tangent line.',
        'A few rules build every derivative from simple patterns.',
      ], ['Power rule: d/dx xⁿ = n·xⁿ⁻¹', 'Product rule: (uv)′ = u′v + uv′', 'Quotient rule: (u/v)′ = (u′v − uv′)/v²', 'Chain rule: differentiate the outside, then multiply by the inside derivative']),
      slide('Key facts', [
        'The chain rule is the most used rule. Differentiate the outer function, then multiply by the derivative of the inner function.',
        'Simplify after each derivative so the next step stays small.',
      ], [], '\\frac{d}{dx}f(g(x))=f^{\\prime}(g(x))\\cdot g^{\\prime}(x)'),
    ],
    example: {
      statement: 'Differentiate tan⁻¹(2x / (1 − x²)) with respect to x.',
      promptTex: '\\frac{d}{dx}\\tan^{-1}\\left(\\frac{2x}{1-x^{2}}\\right)',
      resultText: '(2)/(x²+1)',
      request: { mode: 'calculus', operation: 'derivative', input: 'atan(2x/(1-x^2))', variable: 'x', order: 1 },
    },
    challenges: [
      challenge('Differentiate 3x⁴ − 2x + 5', '\\frac{d}{dx}\\left(3x^{4}-2x+5\\right)', '12*x^3-2', 'expr', { mode: 'calculus', operation: 'derivative', input: '3*x^4 - 2*x + 5', variable: 'x', order: 1 }),
      challenge('Differentiate sin(5x)', '\\frac{d}{dx}\\sin(5x)', '5*cos(5*x)', 'expr', { mode: 'calculus', operation: 'derivative', input: 'sin(5*x)', variable: 'x', order: 1 }),
      challenge('Differentiate e^(3x²)', '\\frac{d}{dx} e^{3x^{2}}', '6*x*e^(3*x^2)', 'expr', { mode: 'calculus', operation: 'derivative', input: 'e^(3*x^2)', variable: 'x', order: 1 }),
    ],
  },
  {
    id: 'calc-integrals',
    track: 'calculus',
    title: 'Indefinite and definite integrals',
    summary: [
      'The power rule for integrals says ∫ xⁿ dx = xⁿ⁺¹ / (n + 1) + C for n ≠ −1. Always check an antiderivative by differentiating it.',
      'For a definite integral, evaluate the antiderivative at the upper bound and subtract its value at the lower bound.',
    ],
    slides: [
      slide('Introduction', [
        'Integration is the reverse of differentiation. An antiderivative F satisfies F′ = f.',
        'A definite integral adds up infinitely many small pieces and gives an exact signed area.',
      ], ['∫ xⁿ dx = xⁿ⁺¹/(n+1) + C for n ≠ −1', 'Definite integral: evaluate F(b) − F(a)', 'Check an antiderivative by differentiating it']),
      slide('Key facts', [
        'Every indefinite integral needs an arbitrary constant C.',
        'For a definite integral the constant cancels when you subtract the lower value from the upper value.',
      ], [], '\\int_{a}^{b} f(x)\\,dx = F(b)-F(a)'),
    ],
    example: {
      statement: 'Evaluate the definite integral of x² from 0 to 3.',
      promptTex: '\\int_{0}^{3} x^{2}\\,dx',
      resultText: '9',
      request: { mode: 'calculus', operation: 'integral', input: 'x^2', variable: 'x', lower: '0', upper: '3' },
    },
    challenges: [
      challenge('Find an antiderivative of 4x³ − 2 (the + C is optional)', '\\int (4x^{3}-2)\\,dx', 'x^4-2*x', 'antiderivative', { mode: 'calculus', operation: 'integral', input: '4*x^3 - 2', variable: 'x' }),
      challenge('Evaluate ∫₀² (3x² + 1) dx', '\\int_{0}^{2} (3x^{2}+1)\\,dx', '10', 'expr', { mode: 'calculus', operation: 'integral', input: '3*x^2 + 1', variable: 'x', lower: '0', upper: '2' }),
      challenge('Evaluate ∫₁⁴ 2x dx', '\\int_{1}^{4} 2x\\,dx', '15', 'expr', { mode: 'calculus', operation: 'integral', input: '2*x', variable: 'x', lower: '1', upper: '4' }),
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Practice problem generators                                         */
/* ------------------------------------------------------------------ */

const TRACKS = ['standard', 'algebra', 'calculus'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];

function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function shuffle(rng, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function gcdInt(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function signedTerm(n) {
  return n < 0 ? `- ${Math.abs(n)}` : `+ ${n}`;
}

function linearFactorTeX(variable, root) {
  return root === 0 ? variable : root > 0 ? `\\left(${variable}-${root}\\right)` : `\\left(${variable}+${Math.abs(root)}\\right)`;
}

function linearFactorText(variable, root) {
  return root === 0 ? variable : root > 0 ? `(${variable}-${root})` : `(${variable}+${Math.abs(root)})`;
}

function buildPolynomialText(roots, lead = 1) {
  let text = `${lead === 1 ? '' : lead === -1 ? '-' : `${lead}*`}${roots.map((r) => linearFactorText('x', r)).join('*')}`;
  if (text.startsWith('*')) text = text.slice(1);
  return text.replace(/^\(\)/, '');
}

function buildPolynomialTeX(roots, lead = 1) {
  const prefix = lead === 1 ? '' : lead === -1 ? '-' : `${lead}`;
  const factors = roots.map((r) => linearFactorTeX('x', r)).join('');
  return `${prefix}${factors}`;
}

/** Run a calculator request and pull out its simplified answer. */
function fromCalculator(request) {
  const result = calculate(request);
  if (!result.ok) return null;
  return {
    answer: result.simplified_result,
    answerTex: result.simplified_tex,
    answerText: result.simplified_text,
    request,
  };
}

/**
 * Alternative and equivalent forms of a problem's primary answer.
 * Forms are generated with the same symbolic engine and checked to match
 * the primary answer before they are shown.
 */
function equivalentForms(problem) {
  const kind = problem.kind || 'expr';
  const answer = kind === 'set'
    ? ''
    : String(problem.answer ?? '');
  const forms = [];
  const add = (label, text, tex) => {
    const value = String(text ?? '').trim();
    if (!value) return;
    if (value === answer) return;
    if (forms.some((form) => form.text === value)) return;
    let rendered = tex;
    if (rendered === undefined) {
      try {
        rendered = texOf(value);
      } catch (_error) {
        rendered = '';
      }
    }
    forms.push({ label, text: value, tex: rendered });
  };

  if (kind === 'set') {
    const roots = (Array.isArray(problem.answer) ? problem.answer : splitSetAnswer(problem.answer)).map(String);
    add('List form', `x = ${roots.join(', ')}`, '');
    add('Set notation', `{${roots.join(', ')}}`, '');
    return forms;
  }

  const infinity = infinityNormalize(answer);
  if (/^-?Infinity$/.test(infinity)) {
    if (infinity.startsWith('-')) {
      add('Infinity symbol', '-∞', '-\\infty');
      add('Text form', '-Inf', '-\\infty');
    } else {
      add('Infinity symbol', '∞', '\\infty');
      add('Text form', 'Inf', '\\infty');
    }
    return forms;
  }

  if (kind === 'antiderivative') {
    const bare = cleanCanonical(canonical(nerdamer(answer.replace(/\+\s*C\s*$/i, ''))));
    add('Without the constant (+C omitted)', bare);
    try { add('Expanded + C', `${cleanCanonical(canonical(nerdamer.expand(bare)))}+C`); } catch (_error) { /* optional */ }
    try { add('Factored + C', `${cleanCanonical(canonical(nerdamer.factor(bare)))}+C`); } catch (_error) { /* optional */ }
    add('Different constant (+5)', `${bare}+5`);
    return forms;
  }

  const base = canonOf(answer);
  const addSame = (label, text, maxLength = Infinity) => {
    const value = String(text ?? '').trim();
    if (!value || value === answer || value === base) return;
    if (value.length > maxLength) return;
    if (!expressionsEquivalent(value, base)) return;
    add(label, value);
  };

  // Factored, expanded, and simplified forms apply to expressions with a variable.
  const hasVariable = /[A-Za-z]/.test(base.replace(/\b(?:pi|e|sin|cos|tan|sec|csc|cot|log|ln|sqrt|abs|exp)\b/g, ''));
  if (hasVariable) {
    try { addSame('Factored form', cleanCanonical(canonical(nerdamer.factor(base)))); } catch (_error) { /* optional */ }
    try { addSame('Expanded form', cleanCanonical(canonical(nerdamer.expand(base))), Math.max(base.length * 3, 48)); } catch (_error) { /* optional */ }
    try {
      const simplified = cleanCanonical(canonical(nerdamer.simplify(base)));
      if (simplified && !isUnresolved(simplified)) addSame('Simplified form', simplified, Math.max(base.length * 3, 48));
    } catch (_error) { /* optional */ }
  }

  const fraction = base.match(/^\(?(-?\d+)\)?\/(\d+)$/);
  if (fraction) {
    const numerator = Number(fraction[1]);
    const denominator = Number(fraction[2]);
    if (Number.isInteger(numerator) && Number.isInteger(denominator) && denominator > 1
      && Math.abs(numerator) < 1e6 && denominator < 1e6) {
      addSame('Unreduced fraction', `${numerator * 2}/${denominator * 2}`);
    }
  }
  const radical = base.match(/^(\d+)\*(\d+)\^\(1\/2\)$/);
  if (radical) {
    const outside = Number(radical[1]);
    const inside = Number(radical[2]);
    if (outside >= 2 && inside >= 2 && outside * outside * inside < 1e9) {
      addSame('Un-simplified radical', `sqrt(${outside * outside * inside})`);
    }
  }

  // Decimal / S<=>D form for non-integer exact values such as fractions, π, and roots.
  const decimal = evaluateDecimal(base);
  if (decimal && decimal.approx && !Number.isInteger(decimal.value)
    && decimal.approx !== answer && decimal.display !== base) {
    add('Decimal (S<=>D)', decimal.approx, decimal.tex);
  }
  return forms;
}

function problem(track, difficulty, template, prompt, promptTex, answerSpec, steps) {
  const kind = answerSpec.kind || 'expr';
  const answer = kind === 'set' ? answerSpec.answer.map(String) : String(answerSpec.answer);
  return {
    signature: `${track}:${difficulty}:${template}:${prompt}`,
    track,
    difficulty,
    template,
    prompt,
    promptTex,
    answer,
    kind,
    answerTex: answerSpec.answerTex || texOf(answer),
    answerText: answerSpec.answerText || texToText(answerSpec.answerTex || texOf(answer)),
    request: answerSpec.request || null,
    steps,
  };
}

function step(title, tex) {
  return { title, tex };
}

function trivialAnswer(answer, kind) {
  if (kind === 'set' || kind === 'antiderivative') return false;
  const text = String(answer ?? '').trim();
  if (/^Infinity$|^-Infinity$/.test(text)) return false;
  if (text === '0' || text === '1' || text === '-1') return true;
  try {
    const value = Number(nerdamer(text).evaluate().buildFunction()());
    return Number.isFinite(value) && (Math.abs(value) < 1e-12 || Math.abs(value - 1) < 1e-12);
  } catch (_error) {
    return false;
  }
}

/* ----------------------------- Standard ----------------------------- */

function standardTemplate(rng, difficulty) {
  const pool = [];
  if (difficulty === 'easy') {
    pool.push(() => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 7);
      const c = randInt(rng, 2, 6);
      const d = randInt(rng, 1, 9);
      const value = a + b * c - d;
      const prompt = `${a} + ${b} * ${c} - ${d}`;
      return problem('standard', difficulty, 'order-ops', `Evaluate: ${prompt}`, `${a} + ${b} \\cdot ${c} - ${d}`, { answer: String(value), request: { mode: 'standard', input: `${a} + ${b} * ${c} - ${d}` } }, [
        step('Multiply first', `${b} \\cdot ${c} = ${b * c}`),
        step('Add and subtract left to right', `${a} + ${b * c} - ${d} = ${value}`),
      ]);
    });
    pool.push(() => {
      const k = randInt(rng, 2, 9);
      const a = randInt(rng, 2, 8);
      const b = randInt(rng, 1, 8);
      const value = k + a * a - b;
      const prompt = `sqrt(${k * k}) + ${a}^2 - ${b}`;
      return problem('standard', difficulty, 'roots-power', `Evaluate: √${k * k} + ${a}² − ${b}`, `\\sqrt{${k * k}} + ${a}^{2} - ${b}`, { answer: String(value), request: { mode: 'standard', input: `sqrt(${k * k}) + ${a}^2 - ${b}` } }, [
        step('Take the square root and the square', `\\sqrt{${k * k}} = ${k},\\quad ${a}^{2} = ${a * a}`),
        step('Add and subtract', `${k} + ${a * a} - ${b} = ${value}`),
      ]);
    });
    pool.push(() => {
      const n = randInt(rng, 4, 9);
      const value = n * (n - 1);
      return problem('standard', difficulty, 'npr-2', `Evaluate nPr(${n}, 2)`, `{}^{${n}}P_{2}`, { answer: String(value), request: { mode: 'standard', input: `nPr(${n}, 2)` } }, [
        step('Use the permutation formula', `{}^{${n}}P_{2} = \\frac{${n}!}{(${n}-2)!}`),
        step('Multiply the two remaining factors', `${n} \\cdot ${n - 1} = ${value}`),
      ]);
    });
    pool.push(() => {
      const b = randInt(rng, 2, 6);
      const d = randInt(rng, 2, 6);
      if (b === d) return null;
      const a = randInt(rng, 1, b - 1);
      const c = randInt(rng, 1, d - 1);
      const num = a * d + c * b;
      const den = b * d;
      const g = gcdInt(num, den);
      const answer = `${num / g}/${den / g}`;
      return problem('standard', difficulty, 'fractions', `Evaluate ${a}/${b} + ${c}/${d}`, `\\frac{${a}}{${b}} + \\frac{${c}}{${d}}`, { answer, request: { mode: 'standard', input: `${a}/${b} + ${c}/${d}` } }, [
        step('Use a common denominator', `\\frac{${a} \\cdot ${d}}{${den}} + \\frac{${c} \\cdot ${b}}{${den}} = \\frac{${num}}{${den}}`),
        step('Reduce the fraction', g > 1 ? `Divide top and bottom by ${g}: \\frac{${num / g}}{${den / g}}` : `The fraction is already reduced: \\frac{${num}}{${den}}`),
      ]);
    });
  } else if (difficulty === 'medium') {
    pool.push(() => {
      const n = randInt(rng, 6, 12);
      const r = randInt(rng, 2, n - 2);
      const value = fromCalculator({ mode: 'standard', input: `nCr(${n},${r})` });
      if (!value) return null;
      return problem('standard', difficulty, 'ncr', `Evaluate nCr(${n}, ${r})`, `\\binom{${n}}{${r}}`, value, [
        step('Use the combination formula', `\\binom{${n}}{${r}} = \\frac{${n}!}{${r}!\\,(${n - r})!}`),
        step('Cancel the shared factors', `\\binom{${n}}{${r}} = ${value.answer}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 2, 6);
      const b = randInt(rng, 2, 6);
      const c = randInt(rng, 2, 7);
      const d = randInt(rng, 2, 7);
      const value = (a + b) ** 2 - c * d;
      return problem('standard', difficulty, 'brackets-powers', `Evaluate (${a} + ${b})² − ${c} × ${d}`, `(${a} + ${b})^{2} - ${c} \\times ${d}`, { answer: String(value), request: { mode: 'standard', input: `(${a} + ${b})^2 - ${c} * ${d}` } }, [
        step('Evaluate the bracket and the product', `(${a}+${b})^{2} = ${(a + b) ** 2},\\quad ${c} \\times ${d} = ${c * d}`),
        step('Subtract', `${(a + b) ** 2} - ${c * d} = ${value}`),
      ]);
    });
    pool.push(() => {
      const k = pick(rng, [2, 3, 5, 6, 7]);
      const m = randInt(rng, 2, 5);
      const n = k * m * m;
      const answer = canonOf(`sqrt(${n})`);
      return problem('standard', difficulty, 'radical-simplify', `Simplify √${n}`, `\\sqrt{${n}}`, { answer, request: { mode: 'standard', input: `sqrt(${n})` } }, [
        step('Pull out the perfect square', `${n} = ${m * m} \\cdot ${k}`),
        step('Take the square root of each factor', `\\sqrt{${m * m} \\cdot ${k}} = ${m}\\sqrt{${k}}`),
      ]);
    });
    pool.push(() => {
      const p = randInt(rng, 1, 9) * 10;
      const n = randInt(rng, 2, 18) * 10;
      const k = randInt(rng, 2, 25);
      const value = (p * n) / 100 + k;
      return problem('standard', difficulty, 'percent', `Find ${p}% of ${n}, then add ${k}`, `${p}\\% \\text{ of } ${n} + ${k}`, { answer: String(value), request: { mode: 'standard', input: `(${p}/100) * ${n} + ${k}` } }, [
        step('Convert the percent to a fraction', `${p}\\% \\cdot ${n} = \\frac{${p}}{100} \\cdot ${n} = ${(p * n) / 100}`),
        step('Add the remaining term', `${(p * n) / 100} + ${k} = ${value}`),
      ]);
    });
  } else {
    pool.push(() => {
      const a = randInt(rng, 5, 8);
      const b = randInt(rng, 3, a - 1);
      const c = randInt(rng, 2, b - 1);
      const fa = fromCalculator({ mode: 'standard', input: `${a}!` });
      const fb = fromCalculator({ mode: 'standard', input: `${b}!` });
      const fc = fromCalculator({ mode: 'standard', input: `${c}!` });
      if (!fa || !fb || !fc) return null;
      const value = Number(fa.answer) + Number(fb.answer);
      const total = value / Number(fc.answer);
      const prompt = `Evaluate (${a}! + ${b}!) / ${c}!`;
      return problem('standard', difficulty, 'factorial-quotient', `Evaluate (${a}! + ${b}!) / ${c}!`, `\\frac{${a}! + ${b}!}{${c}!}`, { answer: canonOf(String(total)), request: { mode: 'standard', input: `(${a}! + ${b}!) / ${c}!` } }, [
        step('Evaluate each factorial', `${a}! = ${fa.answer},\\quad ${b}! = ${fb.answer},\\quad ${c}! = ${fc.answer}`),
        step('Add, then divide', `\\frac{${fa.answer} + ${fb.answer}}{${fc.answer}} = ${canonOf(String(total))}`),
      ]);
    });
    pool.push(() => {
      const k1 = pick(rng, [2, 3, 5, 6, 7]);
      const k2 = pick(rng, [2, 3, 5, 6, 7]);
      const m = randInt(rng, 2, 6);
      const expr = `sqrt(${k1 * m * m}) * sqrt(${k2})`;
      const answer = fromCalculator({ mode: 'standard', input: expr });
      if (!answer) return null;
      return problem('standard', difficulty, 'radical-product', `Simplify √${k1 * m * m} × √${k2}`, `\\sqrt{${k1 * m * m}} \\times \\sqrt{${k2}}`, answer, [
        step('Combine the radicals', `\\sqrt{${k1 * m * m}} \\cdot \\sqrt{${k2}} = \\sqrt{${k1 * m * m * k2}}`),
        step('Simplify the radical', `\\sqrt{${k1 * m * m * k2}} = ${answer.answer}`),
      ]);
    });
    pool.push(() => {
      const n = randInt(rng, 6, 10);
      const r = randInt(rng, 2, n - 2);
      const m = randInt(rng, 4, 8);
      const left = fromCalculator({ mode: 'standard', input: `nCr(${n},${r})` });
      const right = fromCalculator({ mode: 'standard', input: `nPr(${m},2)` });
      if (!left || !right) return null;
      const total = Number(left.answer) + Number(right.answer);
      return problem('standard', difficulty, 'counting-mix', `Evaluate nCr(${n}, ${r}) + nPr(${m}, 2)`, `\\binom{${n}}{${r}} + {}^{${m}}P_{2}`, { answer: canonOf(String(total)), request: { mode: 'standard', input: `nCr(${n}, ${r}) + nPr(${m}, 2)` } }, [
        step('Evaluate each counting expression', `\\binom{${n}}{${r}} = ${left.answer},\\quad {}^{${m}}P_{2} = ${right.answer}`),
        step('Add the results', `${left.answer} + ${right.answer} = ${canonOf(String(total))}`),
      ]);
    });
    pool.push(() => {
      const b = randInt(rng, 2, 5);
      const d = randInt(rng, 2, 5);
      const f = randInt(rng, 2, 5);
      if (b === d || d === f) return null;
      const a = randInt(rng, 1, 4);
      const c = randInt(rng, 1, 4);
      const e = randInt(rng, 1, 4);
      const expr = `(${a}/${b} + ${c}/${d}) * ${e}/${f}`;
      const answer = fromCalculator({ mode: 'standard', input: expr });
      if (!answer) return null;
      return problem('standard', difficulty, 'fraction-product', `Evaluate (${a}/${b} + ${c}/${d}) × ${e}/${f}`, `\\left(\\frac{${a}}{${b}} + \\frac{${c}}{${d}}\\right) \\cdot \\frac{${e}}{${f}}`, answer, [
        step('Add inside the brackets', `\\frac{${a}}{${b}} + \\frac{${c}}{${d}} = ${canonOf(`${a * d + c * b}/${b * d}`)}`),
        step('Multiply and reduce', `${canonOf(`${a * d + c * b}/${b * d}`)} \\cdot \\frac{${e}}{${f}} = ${answer.answer}`),
      ]);
    });
  }
  return pick(rng, pool)();
}

/* ----------------------------- Algebra ------------------------------ */

function algebraTemplate(rng, difficulty) {
  const pool = [];
  if (difficulty === 'easy') {
    pool.push(() => {
      const a = pick(rng, [-5, -4, -3, -2, 2, 3, 4, 5, 6]);
      const b = pick(rng, [-4, -3, -2, 2, 3, 4, 5, 6]);
      if (a === b) return null;
      const expr = `(x${a < 0 ? `-${-a}` : `+${a}`})*(x${b < 0 ? `-${-b}` : `+${b}`})`;
      const answer = cleanCanonical(canonical(nerdamer.expand(expr)));
      return problem('algebra', difficulty, 'expand-monic', `Expand ${expr.replace(/\*/g, '')}`, `\\left(x${signedTerm(a)}\\right)\\left(x${signedTerm(b)}\\right)`, { answer, request: { mode: 'algebra', operation: 'expand', input: expr } }, [
        step('Multiply each term in the first bracket by each term in the second', `x \\cdot x + x \\cdot (${b}) + (${a}) \\cdot x + (${a})(${b})`),
        step('Collect like terms', `${answer}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 2, 6);
      const b = randInt(rng, 2, 9);
      const k = randInt(rng, 2, 6);
      const value = k * k - a * k + b;
      return problem('algebra', difficulty, 'evaluate-polynomial', `Evaluate x² − ${a}x + ${b} at x = ${k}`, `x^{2}-${a}x+${b} \\quad \\text{at } x=${k}`, { answer: String(value), request: { mode: 'standard', input: `(${k})^2 - ${a}*(${k}) + ${b}` } }, [
        step('Substitute x = k', `(${k})^{2} - ${a}(${k}) + ${b}`),
        step('Compute', `${k * k} - ${a * k} + ${b} = ${value}`),
      ]);
    });
    pool.push(() => {
      const a = pick(rng, [-6, -5, -4, -3, 2, 3, 4, 5]);
      const b = pick(rng, [-5, -4, -3, -2, 2, 3, 4, 5, 6]);
      if (a === b) return null;
      const sum = a + b;
      const product = a * b;
      const expanded = canonOf(nerdamer.expand(`(x-(${a}))*(x-(${b}))`).toString());
      const answer = `${linearFactorText('x', a)}*${linearFactorText('x', b)}`;
      return problem('algebra', difficulty, 'factor-monic', `Factor ${expanded}`, `${expanded.replace(/\*/g, '')}`, { answer, request: { mode: 'algebra', operation: 'factor', input: expanded } }, [
        step('Find two numbers that add to the x-coefficient and multiply to the constant', `(${a}) + (${b}) = ${sum},\\quad (${a})(${b}) = ${product}`),
        step('Write the factored form', `${answer.replace(/\*/g, '')}`),
      ]);
    });
  } else if (difficulty === 'medium') {
    pool.push(() => {
      const p = pick(rng, [2, 3]);
      const a = pick(rng, [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]);
      const b = pick(rng, [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6]);
      if (a === b) return null;
      const raw = `(${p}*x-(${p * a}))*(x-(${b}))`;
      const expanded = canonOf(nerdamer.expand(raw).toString());
      const answer = `${p}*${linearFactorText('x', a)}*${linearFactorText('x', b)}`;
      return problem('algebra', difficulty, 'factor-leading', `Factor ${expanded}`, `${expanded.replace(/\*/g, '')}`, { answer, request: { mode: 'algebra', operation: 'factor', input: expanded } }, [
        step('Pull out the leading coefficient', `${p}\\left(x^{2}+\\ldots\\right)`),
        step('Factor the remaining quadratic', `${p}${linearFactorTeX('x', a)}${linearFactorTeX('x', b)}`),
      ]);
    });
    pool.push(() => {
      const first = [-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6];
      const second = [-6, -5, -4, -3, -2, -1, 2, 3, 4, 5, 6, 7];
      const r1 = pick(rng, first);
      const r2 = pick(rng, second);
      if (r1 === r2) return null;
      const raw = `(x-(${r1}))*(x-(${r2}))`;
      const expanded = canonOf(nerdamer.expand(raw).toString());
      const answer = { answer: [String(r1), String(r2)], kind: 'set', answerTex: `x = ${r1},\\; ${r2}`, answerText: `x = ${r1}, ${r2}`, request: { mode: 'algebra', operation: 'solve', input: `${expanded}=0`, variable: 'x' } };
      return problem('algebra', difficulty, 'solve-quadratic', `Solve ${expanded} = 0 (list the roots)`, `${expanded.replace(/\*/g, '')} = 0`, answer, [
        step('Factor the quadratic', `${linearFactorTeX('x', r1)}${linearFactorTeX('x', r2)} = 0`),
        step('Set each factor to zero', `x - (${r1}) = 0 \\text{ or } x - (${r2}) = 0`),
        step('Solve each factor', `x = ${r1} \\text{ or } x = ${r2}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 2, 7);
      const expr = `(x^2-${a * a})/(x-${a})`;
      const answer = canonOf(`x+${a}`);
      return problem('algebra', difficulty, 'simplify-rational', `Simplify (x² − ${a * a}) / (x − ${a}), for x ≠ ${a}`, `\\frac{x^{2}-${a * a}}{x-${a}}`, { answer, request: { mode: 'algebra', operation: 'simplify', input: expr } }, [
        step('Factor the difference of squares', `\\frac{(x-${a})(x+${a})}{x-${a}}`),
        step('Cancel the common factor', `x + ${a}`),
      ]);
    });
  } else {
    pool.push(() => {
      const rootPool = shuffle(rng, [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6]).slice(0, 3);
      const raw = rootPool.map((r) => `(x-(${r}))`).join('*');
      const expanded = canonOf(nerdamer.expand(raw).toString());
      const answer = {
        answer: rootPool.map(String),
        kind: 'set',
        answerTex: `x = ${rootPool.join(',\\; ')}`,
        answerText: `x = ${rootPool.join(', ')}`,
        request: { mode: 'algebra', operation: 'solve', input: `${expanded}=0`, variable: 'x' },
      };
      return problem('algebra', difficulty, 'solve-cubic', `Solve ${expanded} = 0 (list the roots)`, `${expanded.replace(/\*/g, '')} = 0`, answer, [
        step('Factor the cubic', `${rootPool.map((r) => linearFactorTeX('x', r)).join('')} = 0`),
        step('Set each factor to zero', `x \\in \\{${rootPool.join(',\\; ')}\\}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 2, 6);
      const expr = `(x^3-${a ** 3})/(x-${a})`;
      const answer = fromCalculator({ mode: 'algebra', operation: 'simplify', input: expr });
      if (!answer) return null;
      return problem('algebra', difficulty, 'difference-cubes', `Simplify (x³ − ${a ** 3}) / (x − ${a}), for x ≠ ${a}`, `\\frac{x^{3}-${a ** 3}}{x-${a}}`, answer, [
        step('Factor the difference of cubes', `x^{3}-${a ** 3} = \\left(x-${a}\\right)\\left(x^{2}+${a}x+${a * a}\\right)`),
        step('Cancel the common factor', `${answer.answer}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 1, 5);
      const b = pick(rng, [1, 2, 3, 4]);
      const c = randInt(rng, Math.floor(b * b / 4) + 1, Math.floor(b * b / 4) + 4);
      if (b * b - 4 * c >= 0) return null;
      const raw = `(x-${a})*(x^2+${b}*x+${c})`;
      const expanded = canonOf(nerdamer.expand(raw).toString());
      const answer = canonOf(raw);
      return problem('algebra', difficulty, 'factor-cubic', `Factor ${expanded} into a linear factor times an irreducible quadratic`, `${expanded.replace(/\*/g, '')}`, { answer, request: { mode: 'algebra', operation: 'factor', input: expanded } }, [
        step('Find an integer root', `x = ${a} is a root. Check: f(${a}) = 0.`),
        step('Divide by the linear factor', `${linearFactorTeX('x', a)}\\left(x^{2}+${b}x+${c}\\right)`),
        step('Check the quadratic has no real roots', `b^{2}-4ac = ${b * b - 4 * c} < 0`),
      ]);
    });
  }
  return pick(rng, pool)();
}

/* ---------------------------- Calculus ------------------------------ */

function calculusTemplate(rng, difficulty) {
  const pool = [];
  if (difficulty === 'easy') {
    pool.push(() => {
      const a = randInt(rng, 2, 6);
      const b = randInt(rng, 1, 5);
      const c = randInt(rng, 1, 9);
      const value = a * a + b * a + c;
      return problem('calculus', difficulty, 'limit-substitution', `Evaluate lim x→${a} of (x² + ${b}x + ${c})`, `\\lim_{x \\to ${a}} \\left(x^{2}+${b}x+${c}\\right)`, { answer: String(value), request: { mode: 'calculus', operation: 'limit', input: `x^2 + ${b}*x + ${c}`, variable: 'x', target: String(a), direction: 'auto' } }, [
        step('Substitute x = a', `(${a})^{2} + ${b}(${a}) + ${c}`),
        step('Compute', `${a * a} + ${b * a} + ${c} = ${value}`),
      ]);
    });
    pool.push(() => {
      const n = pick(rng, [2, 3, 4]);
      const m = n === 2 ? 1 : pick(rng, [1, 2].filter((v) => v < n));
      const a = randInt(rng, 2, 6);
      const b = randInt(rng, 2, 6);
      const c = randInt(rng, 1, 9);
      const expr = `${a}*x^${n}+${b}*x^${m}+${c}`;
      const answer = fromCalculator({ mode: 'calculus', operation: 'derivative', input: expr, variable: 'x', order: 1 });
      if (!answer) return null;
      return problem('calculus', difficulty, 'derivative-power', `Differentiate ${expr}`, `\\frac{d}{dx}\\left(${a}x^{${n}}+${b}x^{${m}}+${c}\\right)`, answer, [
        step('Apply the power rule to each term', `\\frac{d}{dx}\\left(${a}x^{${n}}\\right)=${a * n}x^{${n - 1}},\\quad \\frac{d}{dx}\\left(${b}x^{${m}}\\right)=${b * m}x^{${m - 1}}`),
        step('The constant differentiates to zero', `${answer.answer}`),
      ]);
    });
    pool.push(() => {
      const n = randInt(rng, 1, 3);
      const a = randInt(rng, 2, 6);
      const b = randInt(rng, 1, 7);
      const expr = `${a}*x^${n}+${b}`;
      const answer = fromCalculator({ mode: 'calculus', operation: 'integral', input: expr, variable: 'x' });
      if (!answer) return null;
      return problem('calculus', difficulty, 'integral-power', `Find an antiderivative of ${expr} (the + C is optional)`, `\\int \\left(${a}x^{${n}}+${b}\\right)\\,dx`, { ...answer, kind: 'antiderivative' }, [
        step('Raise each power by one and divide by the new power', `\\int ${a}x^{${n}}\\,dx = \\frac{${a}}{${n + 1}}x^{${n + 1}},\\quad \\int ${b}\\,dx = ${b}x`),
        step('Combine the terms', `${answer.answer} + C`),
      ]);
    });
  } else if (difficulty === 'medium') {
    pool.push(() => {
      const a = randInt(rng, 2, 7);
      const positive = rng() < 0.5;
      const side = positive ? '+' : '-';
      const answer = positive ? 'Infinity' : '-Infinity';
      const answerSpec = { answer, answerTex: positive ? '\\infty' : '-\\infty', answerText: positive ? '∞' : '−∞', request: { mode: 'calculus', operation: 'limit', input: `1/(x - ${a})`, variable: 'x', target: String(a), direction: side } };
      return problem('calculus', difficulty, 'one-sided-infinite', `Evaluate lim x→${a}${side} of 1/(x − ${a})`, `\\lim_{x \\to ${a}^{${side}}} \\frac{1}{x-${a}}`, answerSpec, [
        step('Check the sign of the denominator', positive ? `As x approaches ${a} from the right, x - ${a} is positive and tends to 0.` : `As x approaches ${a} from the left, x - ${a} is negative and tends to 0.`),
        step('A positive number over a tiny positive quantity grows without bound', `\\lim_{x \\to ${a}^{${side}}} \\frac{1}{x-${a}} = ${positive ? '+\\infty' : '-\\infty'}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 2, 5);
      const expr = `x*e^(${a}*x)`;
      const answer = fromCalculator({ mode: 'calculus', operation: 'derivative', input: expr, variable: 'x', order: 1 });
      if (!answer) return null;
      return problem('calculus', difficulty, 'product-rule', `Differentiate x·e^(${a}x)`, `\\frac{d}{dx}\\left(x e^{${a}x}\\right)`, answer, [
        step('Apply the product rule', `\\frac{d}{dx}\\left(x e^{${a}x}\\right) = 1 \\cdot e^{${a}x} + x \\cdot ${a}e^{${a}x}`),
        step('Factor the common exponential', answer.answer),
      ]);
    });
    pool.push(() => {
      const kind = pick(rng, ['sin', 'power', 'exp']);
      const a = randInt(rng, 2, 5);
      const b = randInt(rng, 1, 6);
      let expr;
      let label;
      if (kind === 'sin') {
        expr = `sin(${a}*x+${b})`;
        label = `\\frac{d}{dx}\\sin\\left(${a}x+${b}\\right)`;
      } else if (kind === 'power') {
        const n = randInt(rng, 3, 5);
        expr = `(${a}*x+${b})^${n}`;
        label = `\\frac{d}{dx}\\left(${a}x+${b}\\right)^{${n}}`;
      } else {
        expr = `e^(${a}*x+${b})`;
        label = `\\frac{d}{dx} e^{${a}x+${b}}`;
      }
      const answer = fromCalculator({ mode: 'calculus', operation: 'derivative', input: expr, variable: 'x', order: 1 });
      if (!answer) return null;
      return problem('calculus', difficulty, 'chain-rule', `Differentiate ${expr}`, label, answer, [
        step('Differentiate the outer function, then multiply by the derivative of the inside', `\\text{Inner derivative: } ${a}`),
        step('Simplify', answer.answer),
      ]);
    });
  } else {
    pool.push(() => {
      const upper = randInt(rng, 2, 5);
      const b = randInt(rng, 1, 4);
      const c = randInt(rng, 1, 6);
      const expr = `${b}*x^2+${c}`;
      const answer = fromCalculator({ mode: 'calculus', operation: 'integral', input: expr, variable: 'x', lower: '0', upper: String(upper) });
      if (!answer) return null;
      return problem('calculus', difficulty, 'definite-integral', `Evaluate the definite integral of ${expr} from 0 to ${upper}`, `\\int_{0}^{${upper}} \\left(${b}x^{2}+${c}\\right)\\,dx`, answer, [
        step('Find an antiderivative', `\\frac{${b}}{3}x^{3}+${c}x`),
        step('Evaluate at the bounds and subtract', `\\left[\\frac{${b}}{3}x^{3}+${c}x\\right]_{0}^{${upper}} = ${answer.answer}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 1, 6);
      const expr = `x^2/(x+${a})`;
      const answer = fromCalculator({ mode: 'calculus', operation: 'derivative', input: expr, variable: 'x', order: 1 });
      if (!answer) return null;
      return problem('calculus', difficulty, 'quotient-rule', `Differentiate x² / (x + ${a})`, `\\frac{d}{dx}\\left(\\frac{x^{2}}{x+${a}}\\right)`, answer, [
        step('Apply the quotient rule', `\\frac{2x(x+${a}) - x^{2}\\cdot 1}{(x+${a})^{2}}`),
        step('Simplify the numerator', answer.answer),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 2, 9);
      const d = randInt(rng, 2, 9);
      if (a === d) return null;
      const b = randInt(rng, 1, 5);
      const c = randInt(rng, 1, 5);
      const e = randInt(rng, 1, 9);
      const expr = `(${a}*x^2+${b}*x+${c})/(${d}*x^2+${e})`;
      const answer = fromCalculator({ mode: 'calculus', operation: 'limit', input: expr, variable: 'x', target: '∞', direction: 'auto' });
      if (!answer) return null;
      return problem('calculus', difficulty, 'limit-infinity', `Evaluate lim x→∞ of ${expr}`, `\\lim_{x \\to \\infty} \\frac{${a}x^{2}+${b}x+${c}}{${d}x^{2}+${e}}`, answer, [
        step('Divide every term by x²', `\\frac{${a}+${b}/x+${c}/x^{2}}{${d}+${e}/x^{2}}`),
        step('Terms with 1/x vanish as x → ∞', `${answer.answer}`),
      ]);
    });
    pool.push(() => {
      const a = randInt(rng, 1, 5);
      const b = randInt(rng, 1, 5);
      const c = randInt(rng, 1, 5);
      const expr = `${a}*x^4+${b}*x^3+${c}*x^2`;
      const answer = fromCalculator({ mode: 'calculus', operation: 'derivative', input: expr, variable: 'x', order: 2 });
      if (!answer) return null;
      return problem('calculus', difficulty, 'second-derivative', `Find the second derivative of ${expr}`, `\\frac{d^{2}}{dx^{2}}\\left(${a}x^{4}+${b}x^{3}+${c}x^{2}\\right)`, answer, [
        step('Differentiate once', `\\frac{d}{dx} = ${4 * a}x^{3}+${3 * b}x^{2}+${2 * c}x`),
        step('Differentiate again', answer.answer),
      ]);
    });
  }
  return pick(rng, pool)();
}

const TEMPLATES = {
  standard: standardTemplate,
  algebra: algebraTemplate,
  calculus: calculusTemplate,
};

/** Generate one randomized practice problem, or null if the draw was rejected. */
function generateProblem(track, difficulty, rng = Math.random) {
  const trackKey = String(track || '').toLowerCase();
  const level = String(difficulty || '').toLowerCase();
  if (!TEMPLATES[trackKey] || !DIFFICULTIES.includes(level)) return null;
  const builder = TEMPLATES[trackKey](rng, level);
  if (!builder) return null;
  if (!builder.prompt || !builder.promptTex || builder.answer === undefined) return null;
  if (trivialAnswer(builder.answer, builder.kind)) return null;
  try {
    builder.equivalents = equivalentForms(builder);
  } catch (_error) {
    builder.equivalents = [];
  }
  return builder;
}

/** Generate a problem whose signature is not in the recent buffer. */
function generateNonRepeatingProblem(track, difficulty, recent = [], rng = Math.random) {
  const tracks = track === 'all' || !track ? TRACKS : [String(track).toLowerCase()].filter((t) => TRACKS.includes(t));
  if (!tracks.length || !DIFFICULTIES.includes(String(difficulty || '').toLowerCase())) return null;
  const seen = new Set(Array.isArray(recent) ? recent : []);
  let fallback = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const chosen = tracks[Math.floor(rng() * tracks.length)];
    const candidate = generateProblem(chosen, difficulty, rng);
    if (!candidate) continue;
    if (!fallback) fallback = candidate;
    if (!seen.has(candidate.signature)) return candidate;
  }
  return fallback;
}

function pushRecent(recent, signature, max = 24) {
  const list = Array.isArray(recent) ? recent.slice() : [];
  if (signature) {
    list.unshift(signature);
  }
  return list.slice(0, max);
}

module.exports = {
  LESSONS,
  TRACKS,
  DIFFICULTIES,
  checkAnswer,
  expressionsEquivalent,
  generateProblem,
  generateNonRepeatingProblem,
  pushRecent,
  canonOf,
  texOf,
  equivalentForms,
};
