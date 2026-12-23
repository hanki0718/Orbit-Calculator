'use strict';

const {
  nerdamer,
  OrbitError,
  cleanTeX,
  texToText,
  cleanCanonical,
  evaluateDecimal,
} = require('./core');
const { evaluateStandard } = require('./standard');
const { calculateAlgebra } = require('./algebra');
const { calculateCalculus } = require('./calculus');
const { buildPreviews } = require('./preview');
const { deepFreeze } = require('./history');

function safeTeXFromCanonical(text) {
  try {
    return cleanTeX(nerdamer(text).toTeX());
  } catch (_error) {
    return `\\text{${String(text).replace(/[\\{}]/g, '')}}`;
  }
}

function prepareStep(step) {
  const tex = cleanTeX(step.tex || '');
  return {
    title: String(step.title || 'Step'),
    note: step.note ? String(step.note) : '',
    tex,
    text: step.text ? String(step.text) : texToText(tex),
  };
}

function prepareSteps(steps) {
  return (Array.isArray(steps) ? steps : []).map(prepareStep);
}

/** Turn a mode engine's partial result into the immutable public result contract. */
function finalizeResult(partial) {
  const withoutIntegrationConstant = (text) => String(text).replace(/\+C$/, '');
  const rawTeX = cleanTeX(partial.rawTeX ?? (partial.indefinite
    ? `${safeTeXFromCanonical(withoutIntegrationConstant(partial.rawResult))} + C`
    : safeTeXFromCanonical(partial.rawResult)));
  const simpTeX = cleanTeX(partial.simpTeX ?? (partial.indefinite
    ? `${safeTeXFromCanonical(withoutIntegrationConstant(partial.simpResult))} + C`
    : safeTeXFromCanonical(partial.simpResult)));
  const rawText = texToText(rawTeX);
  const simplifiedText = texToText(simpTeX);

  const numericResult = partial.resultKind === 'expression' && !partial.indefinite
    ? evaluateDecimal(partial.simpResult)
    : null;
  const previews = partial.resultKind === 'expression' && !partial.indefinite
    ? buildPreviews(simpTeX, numericResult)
    : [];

  const result = {
    ok: true,
    mode: partial.mode,
    operation: partial.operation,
    operationLabel: partial.operationLabel,
    order: partial.order == null ? null : partial.order,
    bounds: partial.bounds ? { lower: partial.bounds.lower, upper: partial.bounds.upper } : null,
    input: partial.input,
    variable: partial.variable ?? null,
    target: partial.target ?? null,
    direction: partial.direction ?? null,
    replacement: partial.replacement ?? null,
    resultKind: partial.resultKind ?? 'expression',
    heading_tex: partial.headingTeX ? cleanTeX(partial.headingTeX) : null,
    raw_result: partial.rawResult,
    simplified_result: partial.simpResult,
    raw_tex: rawTeX,
    simplified_tex: simpTeX,
    raw_text: rawText,
    simplified_text: simplifiedText,
    raw_steps: prepareSteps(partial.rawSteps),
    simplified_steps: prepareSteps(partial.simplifiedSteps),
    decimal_result: numericResult && numericResult.display !== partial.simplified_result ? numericResult.display : null,
    decimal_tex: numericResult && numericResult.display !== partial.simplified_result ? numericResult.tex : null,
    previews: previews.map((preview) => ({ ...preview })),
  };

  // Deep-freeze the raw/simplified snapshots independently so a later view switch
  // can never alter or recompute either one.
  result.raw_steps = deepFreeze(result.raw_steps);
  result.simplified_steps = deepFreeze(result.simplified_steps);
  result.previews = deepFreeze(result.previews);
  if (result.bounds) result.bounds = deepFreeze(result.bounds);
  return deepFreeze(result);
}

function friendlyError(error) {
  if (error instanceof OrbitError) return error;
  const message = String((error && error.message) || error || '');
  if (/division by zero|divide by zero/i.test(message)) return new OrbitError('Division by zero is undefined.', 'MathError');
  if (/unsupported/i.test(message)) return new OrbitError('This operation is not supported for this expression.', 'UnsupportedError');
  return new OrbitError('Could not calculate this expression. Check the expression and the settings.', 'SyntaxError');
}

/**
 * Main engine entry point.
 * @param {{mode?: string, operation?: string, input?: string}} request
 */
function calculate(request = {}) {
  const mode = String(request.mode || 'standard').toLowerCase();
  try {
    let partial;
    if (mode === 'standard') {
      partial = evaluateStandard(request);
    } else if (mode === 'algebra') {
      partial = calculateAlgebra(request);
    } else if (mode === 'calculus') {
      partial = calculateCalculus(request);
    } else {
      throw new OrbitError('Choose Standard, Algebra, or Calculus.', 'InputError');
    }
    partial.mode = mode;
    return finalizeResult(partial);
  } catch (error) {
    return Object.freeze({
      ok: false,
      mode,
      error: friendlyError(error).message,
      code: error instanceof OrbitError ? error.code : 'EvalError',
    });
  }
}

module.exports = {
  calculate,
  finalizeResult,
  // Convenience for the UI: exact todecimal toggle data lives in the snapshot,
  // but this helper lets unit tests ask whether a result has a decimal form.
  _internal: { safeTeXFromCanonical, cleanCanonical },
};
