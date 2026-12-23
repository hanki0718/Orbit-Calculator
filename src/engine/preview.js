'use strict';

const { texToText } = require('./core');

function compactReadable(text) {
  return String(text ?? '')
    .replace(/\(([0-9.]+|[πe])\)\/\(([0-9.]+|[πe])\)/g, '$1/$2')
    .replace(/\(([0-9.]+|[πe])\)\/\(([^()]+)\)/g, '$1/($2)')
    .replace(/\(([^()]+)\)\/\(([0-9.]+|[πe])\)/g, '($1)/$2')
    .replace(/ ?· ?(?=√|∛)/g, '')
    .replace(/(\d) ?· ?(√|∛)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build fraction/radical preview cards for a numeric expression result.
 * Returns a frozen array; empty when no preview applies.
 */
function buildPreviews(simplifiedTex, decimalInfo) {
  if (!decimalInfo || !decimalInfo.approx || !decimalInfo.value || !Number.isFinite(decimalInfo.value)) {
    return Object.freeze([]);
  }

  const tex = String(simplifiedTex ?? '');
  const hasFraction = /\\[dt]?frac/.test(tex) || /\//.test(tex);
  const hasRadical = /\\sqrt|\\pi(?![a-zA-Z])/.test(tex);
  if (!hasFraction && !hasRadical) return Object.freeze([]);

  // An integer written as a fraction (for example 4/2 simplified to 2) needs no preview.
  if (!hasRadical && Number.isInteger(decimalInfo.value)) return Object.freeze([]);

  const exactText = compactReadable(texToText(tex));
  const decimalText = decimalInfo.approx;
  const kind = hasFraction && hasRadical ? 'both' : hasFraction ? 'fraction' : 'radical';
  const label = kind === 'both' ? 'Fraction & radical preview' : kind === 'fraction' ? 'Fraction preview' : 'Radical preview';

  return Object.freeze([
    Object.freeze({
      kind,
      label,
      exactText,
      exactTeX: tex,
      decimalText,
      decimalTeX: decimalInfo.tex,
    }),
  ]);
}

module.exports = { buildPreviews, compactReadable };
