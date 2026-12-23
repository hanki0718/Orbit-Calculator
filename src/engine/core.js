'use strict';

const nerdamer = require('nerdamer');

class OrbitError extends Error {
  constructor(message, code = 'EvalError') {
    super(message);
    this.name = 'OrbitError';
    this.code = code;
  }
}

/** Canonical, sorted Nerdamer text for an expression or text input. */
function canonical(value) {
  const expr = typeof value === 'string' ? nerdamer(value) : value;
  return expr.text({ sort: true });
}

function parse(value) {
  return typeof value === 'string' ? nerdamer(value) : value;
}

function isUnresolved(text) {
  return /(?:^|[^a-zA-Z])(limit|integrate|diff|sum|product|solve|laplace)\s*\(/.test(String(text));
}

const SUPERSCRIPT = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ',
  m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
};

function toSuperscript(value) {
  const chars = Array.from(String(value));
  const mapped = chars.map((ch) => SUPERSCRIPT[ch]);
  if (mapped.every(Boolean)) return mapped.join('');
  return `^(${chars.join('')})`;
}

/** Render TeX source as readable Unicode text for labels and fallbacks. */
function texToText(tex) {
  const source = String(tex ?? '');
  const commands = {
    cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', to: '→', rightarrow: '→', leftarrow: '←',
    pi: 'π', infty: '∞', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', lambda: 'λ', mu: 'μ',
    sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
    arcsin: 'sin⁻¹', arccos: 'cos⁻¹', arctan: 'tan⁻¹',
    ln: 'ln', log: 'log', exp: 'exp', abs: 'Abs', lim: 'lim',
    le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', approx: '≈',
    displaystyle: '', limits: '', quad: ' ', qquad: ' ', ldots: '…', cdots: '⋯',
  };

  function parse(texString) {
    const s = String(texString ?? '');
    let i = 0;

    function skipSpaces() {
      while (i < s.length && /\s/.test(s[i])) i += 1;
    }

    function readGroup() {
      skipSpaces();
      if (s[i] !== '{') {
        if (i >= s.length) return '';
        if (s[i] === '\\') {
          const start = i;
          i += 1;
          while (i < s.length && /[a-zA-Z]/.test(s[i])) i += 1;
          return s.slice(start, i);
        }
        const ch = s[i];
        i += 1;
        return ch;
      }
      const start = i + 1;
      let depth = 0;
      for (; i < s.length; i += 1) {
        if (s[i] === '{') depth += 1;
        else if (s[i] === '}') {
          depth -= 1;
          if (depth === 0) {
            const content = s.slice(start, i);
            i += 1;
            return content;
          }
        }
      }
      return s.slice(start);
    }

    function readBracket() {
      skipSpaces();
      if (s[i] !== '[') return null;
      const end = s.indexOf(']', i);
      if (end === -1) return null;
      const content = s.slice(i + 1, end);
      i = end + 1;
      return content;
    }

    function convert() {
      let out = '';
      while (i < s.length) {
        const ch = s[i];

        if (ch === '\\') {
          i += 1;
          if (i >= s.length) break;
          if (!/[a-zA-Z]/.test(s[i])) {
            const symbol = s[i];
            i += 1;
            if (symbol === ',' || symbol === ';' || symbol === ':' || symbol === '!' || symbol === ' ') out += ' ';
            else if (symbol === '\\') out += ' ';
            else out += symbol;
            continue;
          }
          const start = i;
          while (i < s.length && /[a-zA-Z]/.test(s[i])) i += 1;
          const name = s.slice(start, i);

          if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
            const numerator = readGroup();
            const denominator = readGroup();
            out += `(${parse(numerator)})/(${parse(denominator)})`;
          } else if (name === 'sqrt') {
            const optional = readBracket();
            const radicand = readGroup();
            const symbol = optional && optional.replace(/\s/g, '') === '3' ? '∛' : '√';
            out += `${symbol}(${parse(radicand)})`;
          } else if (name === 'left' || name === 'right') {
            skipSpaces();
            if (s[i] === '\\') {
              i += 1;
              if (i < s.length) {
                const delimiter = s[i];
                i += 1;
                if (delimiter !== '.') out += delimiter;
              }
            } else if (s[i]) {
              const delimiter = s[i];
              i += 1;
              if (delimiter !== '.') out += delimiter;
            }
          } else if (['mathrm', 'text', 'operatorname', 'mathbf', 'mathit', 'textbf'].includes(name)) {
            out += parse(readGroup());
          } else if (Object.prototype.hasOwnProperty.call(commands, name)) {
            out += commands[name];
          } else {
            out += name;
          }
        } else if (ch === '{') {
          out += parse(readGroup());
        } else if (ch === '}') {
          i += 1;
        } else if (ch === '^') {
          i += 1;
          skipSpaces();
          let raw;
          if (s[i] === '{') raw = readGroup();
          else if (s[i] === '\\') {
            const start = i;
            i += 1;
            while (i < s.length && /[a-zA-Z]/.test(s[i])) i += 1;
            const name = s.slice(start + 1, i);
            raw = name === 'circ' ? '°' : parse(s.slice(start, i));
          } else {
            raw = s[i] || '';
            i += 1;
          }
          const converted = parse(raw);
          out += converted === '°' ? '°' : toSuperscript(converted);
        } else if (ch === '_') {
          i += 1;
          skipSpaces();
          out += `_(${parse(readGroup())})`;
        } else if (ch === '~') {
          out += ' ';
          i += 1;
        } else if (/\s/.test(ch)) {
          if (!out.endsWith(' ')) out += ' ';
          i += 1;
        } else {
          out += ch;
          i += 1;
        }
      }
      return out;
    }

    return convert();
  }

  return parse(source).replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

/** Force TeX into textbook notation and clean scientific notation. */
function cleanTeX(tex) {
  let out = String(tex ?? '').trim();
  out = out.replace(/\\displaystyle\s*/g, '');
  out = out.replace(/\\arctan/g, '\\tan^{-1}');
  out = out.replace(/\\arcsin/g, '\\sin^{-1}');
  out = out.replace(/\\arccos/g, '\\cos^{-1}');
  out = out.replace(/\\operatorname\{arccot\}/g, '\\cot^{-1}');
  out = out.replace(/\\mathrm\{log\}/g, '\\ln');
  out = out.replace(/\\frac\{\\ln\\left\(([^{}]*?)\\right\)\}\{\\ln\\left\(10\\right\)\}/g, '\\log_{10}\\left($1\\right)');
  out = out.replace(/\\cdot\s*10\^\{/g, '\\times 10^{');
  out = out.replace(/\\cdot\s*10\^(\d)/g, '\\times 10^{$1}');
  out = out.replace(/\\cdot\s*10\b/g, '\\times 10');
  out = out.replace(/\\text\{(?:Infinity|Inf|infty)\}/g, '\\infty');
  out = out.replace(/\\mathrm\{(?:Infinity|Inf|infty)\}/g, '\\infty');
  out = out.replace(/\+\s*0(?![\d.])/g, '');
  return out;
}

/** Convert a decimal string that may use ×10^n into TeX. */
function decimalToTeX(decimalText) {
  const s = String(decimalText ?? '');
  const m = s.match(/^(-?[\d.]+)\s*×\s*10\^([+-]?\d+)$/);
  if (m) return `${m[1]} \\times 10^{${m[2]}}`;
  return s.replace(/×/g, '\\times ').replace(/−/g, '-').replace(/∞/g, '\\infty ').replace(/π/g, '\\pi ');
}

function formatApprox(value, significant = 12) {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '-∞';
  if (Math.abs(value) < 1e-12) return '0';
  const abs = Math.abs(value);

  if (abs >= 1e12 || abs < 1e-6) {
    const exp = value.toExponential(Math.max(0, significant - 1));
    const [mantissaRaw, exponentRaw] = exp.split('e');
    const mantissa = Number(mantissaRaw).toPrecision(significant).replace(/\.?0+$/, '');
    const exponent = Number(exponentRaw.replace('+', ''));
    return `${mantissa} × 10^${exponent}`;
  }

  let s = value.toPrecision(significant);
  if (s.includes('e')) s = Number(s).toString();
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

/** Remove floating-point dust such as 2.00000000000000 or tiny near-zero terms. */
function cleanCanonical(text) {
  let s = String(text ?? '');

  // A bare or additive term that is vanishingly small becomes zero/vanishes.
  s = s.replace(/(^|[+\-])(\d+(?:\.\d+)?|\.\d+)e([+-]?\d+)/g, (match, sign, mantissa, exponent, offset) => {
    const n = Number(`${mantissa}e${exponent}`);
    if (Number.isNaN(n) || Math.abs(n) >= 1e-12) return match;
    // A tiny term at the start stands alone; a tiny addend disappears.
    return offset === 0 ? '0' : '';
  });

  // Collapse cosmetically padded decimal integers.
  s = s.replace(/(\d+)\.0{8,}(?!\d)/g, '$1');
  // Drop a trailing decimal zero that adds no information.
  s = s.replace(/(\d)\.0(?![0-9])/g, '$1');
  // Force negative zero to zero.
  s = s.replace(/(^|[=(,])-0(?![\d.])/g, '$10');
  // Remove harmless zero addends left by substitutions.
  s = s.replace(/(^|[+\-])0(?=[+\-])/g, '');
  s = s.replace(/[+\-]0$/, '');
  if (s.startsWith('+')) s = s.slice(1);
  return s || '0';
}

function numericVariables(text) {
  try {
    return nerdamer(text).variables();
  } catch (_error) {
    return null;
  }
}

function evaluateDecimal(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed || /Inf|inf|Undefined|NaN|oo/.test(trimmed)) return null;

  let expr;
  try {
    expr = nerdamer(trimmed);
    // Only constant expressions (including pi, e and named functions) have a decimal value.
    const vars = expr.variables().filter((name) => !['pi', 'e', 'i'].includes(name));
    if (vars.length > 0) return null;
    if (expr.variables().includes('i')) return null;
  } catch (_error) {
    return null;
  }

  try {
    const fn = expr.buildFunction();
    const value = fn();
    if (typeof value === 'number' && Number.isFinite(value)) {
      const approx = formatApprox(value);
      const needsPadding = Number.isInteger(value) && Math.abs(value) < 1e15;
      const display = needsPadding ? `${Object.is(value, -0) ? '0' : String(value)}.0` : approx;
      return { value, approx, display, tex: decimalToTeX(display) };
    }
  } catch (_error) {
    // Complex or non-compilable values are handled below.
  }

  try {
    const evaluated = expr.evaluate().text();
    if (/i\b/.test(evaluated) && !/^[+-]?i$/.test(evaluated) && !/\(?[+-]?[\d.]+\*?i\)?/.test(evaluated)) return null;
    if (/[a-zA-Z]/.test(evaluated.replace(/e[+-]?\d+|i/g, ''))) return null;
  } catch (_error) {
    return null;
  }
  return null;
}

/** Convert the TeX of a plain expression into a compact readable label. */
function expressionTeXToText(tex) {
  return texToText(cleanTeX(tex));
}

module.exports = {
  nerdamer,
  OrbitError,
  canonical,
  parse,
  isUnresolved,
  cleanTeX,
  texToText,
  cleanCanonical,
  formatApprox,
  decimalToTeX,
  evaluateDecimal,
  expressionTeXToText,
  toSuperscript,
};
