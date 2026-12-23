import katex from 'katex';
import 'katex/dist/katex.min.css';
import './styles.css';

import { calculate } from '../engine/calculate.js';
import { prettifyInput } from '../engine/normalize.js';
import { createStudyView } from './study-view.js';
import {
  loadHistoryView,
  saveHistoryView,
  loadHistory,
  saveHistory,
  makeHistoryEntry,
  addHistoryEntry,
  clearHistoryEntries,
  getHistorySnapshot,
} from '../engine/history.js';

/* ------------------------------------------------------------------ */
/* Element helpers                                                     */
/* ------------------------------------------------------------------ */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

const SAFE_STORAGE = (() => {
  try {
    return window.localStorage;
  } catch (_error) {
    return null;
  }
})();

/* ------------------------------------------------------------------ */
/* App state                                                           */
/* ------------------------------------------------------------------ */

const state = {
  mode: 'standard',
  algebraOp: 'solve',
  calculusOp: 'derivative',
  view: loadHistoryView(SAFE_STORAGE),
  entries: loadHistory(SAFE_STORAGE),
  currentResult: null,
  currentError: '',
  showDecimal: false,
  stepsOpen: false,
  drawerOpen: false,
  lastField: null,
};

/* ------------------------------------------------------------------ */
/* Static key definitions                                              */
/* ------------------------------------------------------------------ */

const KEYPAD_KEYS = [
  { label: 'AC', action: 'clear', cls: 'util', title: 'Clear input' },
  { label: '⌫', action: 'backspace', cls: 'util', title: 'Backspace' },
  { label: '(', insert: '(', cls: 'op' },
  { label: ')', insert: ')', cls: 'op' },
  { label: '÷', insert: '/', cls: 'op' },
  { label: '×', insert: '*', cls: 'op' },
  { label: '7', insert: '7' },
  { label: '8', insert: '8' },
  { label: '9', insert: '9' },
  { label: '−', insert: '-', cls: 'op' },
  { label: 'x', insert: 'x', cls: 'fn' },
  { label: '^', insert: '^', cls: 'op' },
  { label: '4', insert: '4' },
  { label: '5', insert: '5' },
  { label: '6', insert: '6' },
  { label: '+', insert: '+', cls: 'op' },
  { label: 'y', insert: 'y', cls: 'fn' },
  { label: '√(', insert: 'sqrt(', cls: 'fn' },
  { label: '1', insert: '1' },
  { label: '2', insert: '2' },
  { label: '3', insert: '3' },
  { label: '.', insert: '.' },
  { label: '0', insert: '0' },
  { label: '=', action: 'evaluate', cls: 'equals', title: 'Calculate' },
  { label: 'π', insert: 'π', cls: 'fn' },
  { label: 'e', insert: 'e', cls: 'fn' },
  { label: '∞', insert: '∞', cls: 'fn' },
  { label: 'x²', insert: '^2', cls: 'fn' },
  { label: 'x³', insert: '^3', cls: 'fn' },
  { label: '∛(', insert: 'cbrt(', cls: 'fn' },
];

const FUNCTION_KEYS = [
  { label: 'nPr', insert: 'nPr(', title: 'Permutations' },
  { label: 'nCr', insert: 'nCr(', title: 'Combinations' },
  { label: '!', insert: '!', title: 'Factorial' },
  { label: 'Abs', insert: 'Abs(', title: 'Absolute value' },
  { label: 'log10', insert: 'log10(', title: 'Base-10 logarithm' },
  { label: 'ln', insert: 'ln(', title: 'Natural logarithm' },
  { label: 'e^x', insert: 'e^(', title: 'Exponential e to the power x' },
  { label: '10^x', insert: '10^(', title: 'Power of ten' },
  { label: 'x^-1', insert: '^-1', title: 'Reciprocal power' },
  { label: 'S<=>D', action: 'sd', cls: 'action', title: 'Switch between exact and decimal' },
  { label: 'π', insert: 'π', title: 'Pi' },
  { label: 'e', insert: 'e', title: "Euler's number" },
  { label: '∞', insert: '∞', title: 'Infinity' },
];

/* ------------------------------------------------------------------ */
/* Math rendering                                                      */
/* ------------------------------------------------------------------ */

function renderMath(el, tex, { displayMode = true, fallback = '' } = {}) {
  el.textContent = '';
  if (!tex) {
    if (fallback) el.textContent = fallback;
    return;
  }
  try {
    katex.render(tex, el, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'html',
    });
  } catch (_error) {
    el.textContent = fallback || '';
  }
}

/** Split a TeX expression into top-level additive terms: ['a+b', '-c']. */
function splitTopLevelTeX(tex) {
  const s = String(tex ?? '');
  const pieces = [];
  let braceDepth = 0;
  let leftDepth = 0;
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      let j = i + 1;
      while (j < s.length && /[A-Za-z]/.test(s[j])) j += 1;
      const name = s.slice(i + 1, j);
      if (name === 'left') leftDepth += 1;
      else if (name === 'right') leftDepth -= 1;
      i = j > i + 1 ? j : i + 1;
      continue;
    }
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth -= 1;
    else if ((ch === '+' || ch === '-') && braceDepth === 0 && leftDepth === 0 && i > start) {
      const prev = s[i - 1];
      const isExponentSign = prev === '^';
      const isScientific = (prev === 'e' || prev === 'E') && /\d/.test(s[i + 1] || '');
      const prevIsOp = prev === '+' || prev === '-';
      if (!isExponentSign && !isScientific && !prevIsOp) {
        pieces.push(s.slice(start, i).trim());
        start = i;
      }
    }
    i += 1;
  }
  pieces.push(s.slice(start).trim());
  if (pieces.length < 2 || pieces.some((piece) => !piece || /^[+-]$/.test(piece))) return [];
  return pieces;
}

/** Split a long single-term TeX product at top-level \\cdot separators. */
function splitLongTeXTerm(tex, maxChars = 46) {
  const s = String(tex ?? '');
  if (s.length <= maxChars) return [s];
  const pieces = [];
  let braceDepth = 0;
  let leftDepth = 0;
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      let j = i + 1;
      while (j < s.length && /[A-Za-z]/.test(s[j])) j += 1;
      const name = s.slice(i + 1, j);
      if (name === 'left') leftDepth += 1;
      else if (name === 'right') leftDepth -= 1;
      else if (name === 'cdot' && braceDepth === 0 && leftDepth === 0 && i > start) {
        const before = s.slice(start, i).trim();
        if (before) pieces.push(before);
        start = i;
      }
      i = j > i + 1 ? j : i + 1;
      continue;
    }
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth -= 1;
    i += 1;
  }
  const rest = s.slice(start).trim();
  if (rest) pieces.push(rest);
  return pieces.length > 1 ? pieces : [s];
}

/** Group top-level TeX terms into short readable lines. */
function splitTeXIntoLines(tex, maxChars = 46) {
  const pieces = splitTopLevelTeX(tex);
  if (!pieces.length) return [];
  const lines = [];
  let current = '';
  for (const piece of pieces) {
    if (!current) {
      current = piece;
      continue;
    }
    const candidate = current + piece;
    if (candidate.length > maxChars && current.length >= 12) {
      lines.push(current);
      current = piece;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  const refined = [];
  for (const line of lines) {
    if (line.length > 64) refined.push(...splitLongTeXTerm(line));
    else refined.push(line);
  }
  return refined;
}

/** Render a History card result. Long sums wrap onto several math lines. */
function renderHistoryMath(container, tex, fallback) {
  container.textContent = '';
  const source = String(tex ?? '');
  if (!source) {
    if (fallback) container.textContent = fallback;
    return;
  }
  const lines = source.length > 60 ? splitTeXIntoLines(source) : [];
  const lineList = lines.length > 1 ? lines : [source];
  const wrap = makeEl('div', 'history-math-lines');
  for (const lineTex of lineList) {
    const line = makeEl('div', 'history-math-line');
    renderMath(line, lineTex, { displayMode: true, fallback: '' });
    wrap.appendChild(line);
  }
  container.appendChild(wrap);
  if (!wrap.querySelector('.katex')) {
    container.textContent = fallback || '';
  }
}

/** Shrink any math line that is still wider than its box. */
function fitHistoryMath(root) {
  if (!root) return;
  root.querySelectorAll('.history-math-line').forEach((line) => {
    line.style.zoom = '';
    const math = line.querySelector('.katex-display');
    if (!math) return;
    const available = line.clientWidth;
    const needed = Math.max(math.scrollWidth, line.scrollWidth);
    if (available > 0 && needed > available + 1) {
      line.style.zoom = String(Math.max(0.35, available / needed));
    }
  });
}

/** Shrink an inline (non-display) formula such as the result heading so it fits its box. */
function fitInlineMath(el) {
  if (!el) return;
  el.style.zoom = '';
  const math = el.querySelector('.katex');
  if (!math) return;
  const available = el.clientWidth;
  const needed = math.getBoundingClientRect().width;
  if (available > 0 && needed > available + 1) {
    el.style.zoom = String(Math.max(0.5, available / needed));
  }
}

function snapshotOf(result, view) {
  return getHistorySnapshot(result, view);
}

function describeResult(result) {
  const parts = [];
  if (result.order != null && result.order > 1) parts.push(`order ${result.order}`);
  if (result.bounds) parts.push(`from ${result.bounds.lower} to ${result.bounds.upper}`);
  if (result.target != null) {
    const dir = result.direction === 'plus' ? ' (+)' : result.direction === 'minus' ? ' (−)' : '';
    parts.push(`→ ${result.target}${dir}`);
  }
  if (result.replacement != null) parts.push(`${result.variable} = ${result.replacement}`);
  return parts.join(' · ');
}

function viewLabel(view) {
  return view === 'raw' ? 'Raw' : 'Simplified';
}

/* ------------------------------------------------------------------ */
/* Request building                                                    */
/* ------------------------------------------------------------------ */

function buildRequest() {
  const input = $('#exprInput').value.trim();
  if (state.mode === 'standard') {
    return { mode: 'standard', input };
  }
  if (state.mode === 'algebra') {
    const operation = state.algebraOp;
    const variable = $('#algVariable').value.trim();
    const request = { mode: 'algebra', operation, input };
    if (operation === 'solve') {
      if (variable) request.variable = variable;
    } else if (operation === 'substitute') {
      request.variable = variable || 'x';
      request.replacement = $('#algReplacement').value.trim();
    }
    return request;
  }
  const operation = state.calculusOp;
  if (operation === 'derivative') {
    return {
      mode: 'calculus',
      operation,
      input,
      variable: $('#derivVariable').value.trim() || 'x',
      order: $('#derivOrder').value.trim(),
    };
  }
  if (operation === 'integral') {
    return {
      mode: 'calculus',
      operation,
      input,
      variable: $('#intVariable').value.trim() || 'x',
      lower: $('#intLower').value.trim(),
      upper: $('#intUpper').value.trim(),
    };
  }
  return {
    mode: 'calculus',
    operation: 'limit',
    input,
    variable: $('#limVariable').value.trim() || 'x',
    target: $('#limTarget').value.trim(),
    direction: $('#limDirection').value,
  };
}

/* ------------------------------------------------------------------ */
/* Result rendering                                                    */
/* ------------------------------------------------------------------ */

function renderResult() {
  const badge = $('#resultBadge');
  const sub = $('#resultSub');
  const viewTag = $('#resultViewTag');
  const heading = $('#resultHeading');
  const display = $('#resultDisplay');
  const errorBox = $('#resultError');
  const foot = $('#resultFoot');
  const exactText = $('#resultExactText');
  const decimalEl = $('#resultDecimal');
  const previewsEl = $('#previews');
  const stepsBlock = $('#stepsBlock');
  const stepsToggle = $('#stepsToggle');
  const stepsToggleLabel = $('#stepsToggleLabel');
  const stepsList = $('#stepsList');

  const result = state.currentResult;

  // ------------------------------ Error ------------------------------
  if (state.currentError) {
    badge.textContent = 'Check input';
    badge.classList.add('error');
    sub.textContent = '';
    viewTag.textContent = '';
    heading.hidden = true;
    heading.textContent = '';
    display.textContent = '';
    display.classList.remove('result-decimal');
    display.appendChild(makeEl('p', 'result-placeholder', 'Fix the input and calculate again.'));
    errorBox.hidden = false;
    errorBox.textContent = state.currentError;
    foot.hidden = true;
    previewsEl.textContent = '';
    stepsBlock.hidden = true;
    stepsList.hidden = true;
    stepsList.textContent = '';
    stepsToggle.setAttribute('aria-expanded', 'false');
    return;
  }

  // ----------------------------- Empty -------------------------------
  if (!result) {
    badge.textContent = 'Ready';
    badge.classList.remove('error');
    sub.textContent = '';
    viewTag.textContent = viewLabel(state.view);
    heading.hidden = true;
    heading.textContent = '';
    display.textContent = '';
    display.classList.remove('result-decimal');
    display.appendChild(makeEl('p', 'result-placeholder', 'Enter a calculation, then press Calculate.'));
    errorBox.hidden = true;
    errorBox.textContent = '';
    foot.hidden = true;
    previewsEl.textContent = '';
    stepsBlock.hidden = true;
    stepsList.hidden = true;
    stepsList.textContent = '';
    stepsToggle.setAttribute('aria-expanded', 'false');
    return;
  }

  // ----------------------------- Result ------------------------------
  const snapshot = snapshotOf(result, state.view);
  const isDecimal = state.showDecimal && Boolean(result.decimal_result);

  badge.textContent = result.operationLabel || 'Result';
  badge.classList.remove('error');
  sub.textContent = describeResult(result);
  viewTag.textContent = viewLabel(state.view);

  if (result.heading_tex) {
    heading.hidden = false;
    renderMath(heading, result.heading_tex, { displayMode: false, fallback: prettifyInput(result.input) });
    fitInlineMath(heading);
  } else {
    heading.hidden = true;
    heading.textContent = '';
  }

  display.classList.toggle('result-decimal', isDecimal);
  if (isDecimal) {
    display.textContent = '';
    display.appendChild(makeEl('span', 'result-sd', result.decimal_result));
  } else {
    // Wrap long results onto several lines and shrink any line that is still too wide.
    renderHistoryMath(display, snapshot.tex, snapshot.text);
    fitHistoryMath(display);
  }

  errorBox.hidden = true;
  errorBox.textContent = '';

  foot.hidden = false;
  exactText.textContent = snapshot.text;
  decimalEl.hidden = !result.decimal_result || isDecimal;
  decimalEl.textContent = result.decimal_result ? `≈ ${result.decimal_result}` : '';

  previewsEl.textContent = '';
  for (const preview of result.previews || []) {
    const chip = makeEl('span', 'preview-chip');
    chip.appendChild(makeEl('span', 'preview-label', preview.label));
    chip.appendChild(makeEl('span', 'preview-exact', preview.exactText));
    chip.appendChild(makeEl('span', 'preview-approx', '≈'));
    chip.appendChild(makeEl('span', 'preview-decimal', preview.decimalText));
    previewsEl.appendChild(chip);
  }

  const steps = Array.isArray(snapshot.steps) ? snapshot.steps : [];
  stepsBlock.hidden = steps.length === 0;
  stepsToggle.setAttribute('aria-expanded', state.stepsOpen ? 'true' : 'false');
  stepsToggleLabel.textContent = state.stepsOpen ? 'Hide steps' : 'Steps';
  stepsList.hidden = !state.stepsOpen;
  stepsList.textContent = '';
  if (state.stepsOpen) {
    steps.forEach((step, index) => {
      const item = makeEl('li', 'step-item');
      const head = makeEl('div', 'step-head');
      head.appendChild(makeEl('span', 'step-num', String(index + 1).padStart(2, '0')));
      head.appendChild(makeEl('span', 'step-title', step.title));
      item.appendChild(head);
      if (step.note) item.appendChild(makeEl('p', 'step-note', step.note));
      const math = makeEl('div', 'step-math');
      renderHistoryMath(math, step.tex, step.text);
      item.appendChild(math);
      stepsList.appendChild(item);
    });
    fitHistoryMath(stepsList);
  }
}

/* ------------------------------------------------------------------ */
/* History rendering                                                   */
/* ------------------------------------------------------------------ */

function renderHistory() {
  const list = $('#historyList');
  const empty = $('#historyEmpty');
  list.textContent = '';
  empty.hidden = state.entries.length > 0;

  for (const entry of state.entries) {
    const snapshot = getHistorySnapshot(entry, state.view);
    const card = makeEl('article', 'history-card');
    card.dataset.entryId = entry.id;
    card.tabIndex = 0;
    card.setAttribute('aria-label', `Recall ${entry.operationLabel || entry.operation}: ${prettifyInput(entry.input)}`);

    const head = makeEl('div', 'history-card-head');
    head.appendChild(makeEl('span', 'history-mode', entry.mode));
    head.appendChild(makeEl('span', 'history-op', entry.operationLabel || entry.operation));
    let timeText = '';
    try {
      timeText = new Date(entry.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_error) {
      timeText = '';
    }
    if (timeText) head.appendChild(makeEl('span', 'history-time', timeText));
    card.appendChild(head);

    const meta = describeResult(entry);
    const inputLine = makeEl('div', 'history-input', prettifyInput(entry.input));
    inputLine.title = meta ? `${prettifyInput(entry.input)}  (${meta})` : prettifyInput(entry.input);
    card.appendChild(inputLine);
    if (meta) card.appendChild(makeEl('div', 'history-meta', meta));

    const resultEl = makeEl('div', 'history-result');
    resultEl.dataset.view = snapshot.view;
    renderHistoryMath(resultEl, snapshot.tex, snapshot.text);
    card.appendChild(resultEl);

    card.appendChild(makeEl('div', 'history-result-text', snapshot.text));

    const steps = Array.isArray(snapshot.steps) ? snapshot.steps : [];
    if (steps.length) {
      const details = makeEl('details');
      details.appendChild(makeEl('summary', null, `Steps (${steps.length})`));
      const ol = makeEl('ol', 'history-steps');
      steps.forEach((step) => {
        const li = makeEl('li', 'history-step');
        li.appendChild(makeEl('div', 'history-step-title', step.title));
        if (step.note) li.appendChild(makeEl('div', 'history-step-note', step.note));
        const math = makeEl('div', 'history-step-math');
        renderHistoryMath(math, step.tex, step.text);
        li.appendChild(math);
        ol.appendChild(li);
      });
      details.appendChild(ol);
      details.addEventListener('toggle', () => {
        if (details.open) fitHistoryMath(details);
      });
      card.appendChild(details);
    }

    list.appendChild(card);
  }
  fitHistoryMath(list);
}

/* ------------------------------------------------------------------ */
/* History recall                                                      */
/* ------------------------------------------------------------------ */

const ALGEBRA_OPERATIONS = ['solve', 'simplify', 'factor', 'expand', 'substitute'];
const CALCULUS_OPERATIONS = ['derivative', 'integral', 'limit'];
const CALCULUS_FIELD_IDS = [
  'calcOperator',
  'derivOrder',
  'derivVariable',
  'intVariable',
  'intLower',
  'intUpper',
  'limVariable',
  'limTarget',
  'limDirection',
];

/** Load a history entry back into its own mode, operation, and dedicated fields. */
function recallEntry(entry) {
  if (!entry) return;
  state.mode = ['standard', 'algebra', 'calculus'].includes(entry.mode) ? entry.mode : 'standard';

  if (state.mode === 'algebra' && ALGEBRA_OPERATIONS.includes(entry.operation)) {
    state.algebraOp = entry.operation;
  }
  if (state.mode === 'calculus' && CALCULUS_OPERATIONS.includes(entry.operation)) {
    state.calculusOp = entry.operation;
  }

  $('#exprInput').value = entry.input ?? '';

  if (state.mode === 'algebra') {
    if (entry.variable != null) $('#algVariable').value = entry.variable;
    if (state.algebraOp === 'substitute') $('#algReplacement').value = entry.replacement ?? '';
  } else if (state.mode === 'calculus') {
    if (state.calculusOp === 'derivative') {
      if (entry.variable != null) $('#derivVariable').value = entry.variable;
      $('#derivOrder').value = entry.order != null ? String(entry.order) : '1';
    } else if (state.calculusOp === 'integral') {
      if (entry.variable != null) $('#intVariable').value = entry.variable;
      $('#intLower').value = entry.bounds ? entry.bounds.lower : '';
      $('#intUpper').value = entry.bounds ? entry.bounds.upper : '';
    } else {
      if (entry.variable != null) $('#limVariable').value = entry.variable;
      $('#limTarget').value = entry.target ?? '';
      $('#limDirection').value = entry.direction === 'plus' ? '+' : entry.direction === 'minus' ? '-' : 'auto';
    }
  }

  state.currentError = '';
  state.currentResult = entry;
  state.showDecimal = false;
  state.stepsOpen = false;
  syncControls();
  updateEcho();
  renderResult();
}

/* ------------------------------------------------------------------ */
/* Controls and view sync                                              */
/* ------------------------------------------------------------------ */

function syncControls() {
  $$('.mode-btn').forEach((button) => {
    const active = button.dataset.mode === state.mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const studyMode = state.mode === 'study';
  $('#calcPane').hidden = studyMode;
  $('#historyPanel').hidden = studyMode;
  $('#drawerRail').hidden = studyMode;
  $('#studyPane').hidden = !studyMode;
  $('#workspace').classList.toggle('study-mode', studyMode);
  if (studyMode) {
    renderViewButtons();
    return;
  }

  $('#algebraControls').hidden = state.mode !== 'algebra';
  $('#calculusControls').hidden = state.mode !== 'calculus';

  $$('.alg-op').forEach((button) => {
    button.classList.toggle('active', button.dataset.op === state.algebraOp);
  });
  const algVariable = $('#algVariable');
  const algVariableLabel = $('#algVariableWrap .field-label');
  if (state.algebraOp === 'solve') {
    algVariableLabel.textContent = 'Variable (optional)';
    $('#algVariableWrap').hidden = false;
  } else if (state.algebraOp === 'substitute') {
    algVariableLabel.textContent = 'Variable';
    $('#algVariableWrap').hidden = false;
  } else {
    $('#algVariableWrap').hidden = true;
  }
  $('#algReplacementWrap').hidden = state.algebraOp !== 'substitute';

  $('#calcOperator').value = state.calculusOp;
  $$('[data-calc-group]').forEach((group) => {
    group.hidden = group.dataset.calcGroup !== state.calculusOp;
  });

  const input = $('#exprInput');
  if (state.mode === 'standard') {
    input.placeholder = 'Enter an expression, like 1/(√(9+16) − ∛(8))';
  } else if (state.mode === 'algebra') {
    input.placeholder = state.algebraOp === 'solve'
      ? 'Enter an equation, like x^3 - 6x^2 + 11x - 6 = 0'
      : state.algebraOp === 'substitute'
        ? 'Enter an expression, like x^2 + 3x + 1'
        : 'Enter an expression, like x^4 - 16';
  } else if (state.calculusOp === 'derivative') {
    input.placeholder = 'Enter an expression, like atan(2x/(1-x^2))';
  } else if (state.calculusOp === 'integral') {
    input.placeholder = 'Enter an expression, like x^2 or e^(-x)';
  } else {
    input.placeholder = 'Enter an expression, like sqrt(4x^2+5x) - 2x';
  }

  renderViewButtons();
}

function renderViewButtons() {
  $$('.view-btn').forEach((button) => {
    button.setAttribute('aria-pressed', button.dataset.view === state.view ? 'true' : 'false');
  });
}

function updateEcho() {
  const raw = $('#exprInput').value.trim();
  $('#inputEcho').textContent = raw ? prettifyInput(raw) : '';
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function setView(view) {
  const next = view === 'raw' ? 'raw' : 'simplified';
  state.view = next;
  saveHistoryView(SAFE_STORAGE, next);
  renderViewButtons();
  renderResult();
  renderHistory();
}

function evaluate() {
  const active = document.activeElement;
  const refocusId = active && CALCULUS_FIELD_IDS.includes(active.id) && !$('#calculusControls').hidden
    ? active.id
    : null;

  try {
    const request = buildRequest();
    const result = calculate(request);

    if (!result.ok) {
      state.currentError = result.error || 'Could not calculate this expression.';
      renderResult();
      return;
    }

    state.currentError = '';
    state.currentResult = result;
    state.showDecimal = false;
    state.stepsOpen = false;

    try {
      const entry = makeHistoryEntry(result);
      state.entries = addHistoryEntry(state.entries, entry);
      saveHistory(SAFE_STORAGE, state.entries);
    } catch (_error) {
      // A history failure must never hide a valid result.
    }

    updateEcho();
    renderResult();
    renderHistory();
  } finally {
    // Keep the Calculus field focused after Enter, never the main Calculate bar.
    if (refocusId) {
      const field = document.getElementById(refocusId);
      if (field && !field.closest('[hidden]')) field.focus();
    }
  }
}

/** Load a worked example or practice request into the calculator and evaluate it. */
function sendRequestToCalculator(request) {
  if (!request) return;
  state.mode = request.mode === 'algebra' || request.mode === 'calculus' ? request.mode : 'standard';
  $('#exprInput').value = request.input ?? '';

  if (state.mode === 'algebra') {
    state.algebraOp = ['solve', 'simplify', 'factor', 'expand', 'substitute'].includes(request.operation)
      ? request.operation
      : 'simplify';
    if (request.variable) $('#algVariable').value = request.variable;
    if (state.algebraOp === 'substitute') $('#algReplacement').value = request.replacement ?? '';
  } else if (state.mode === 'calculus') {
    state.calculusOp = ['derivative', 'integral', 'limit'].includes(request.operation)
      ? request.operation
      : 'derivative';
    if (state.calculusOp === 'derivative') {
      $('#derivVariable').value = request.variable || 'x';
      $('#derivOrder').value = request.order != null ? String(request.order) : '1';
    } else if (state.calculusOp === 'integral') {
      $('#intVariable').value = request.variable || 'x';
      $('#intLower').value = request.lower ?? '';
      $('#intUpper').value = request.upper ?? '';
    } else {
      $('#limVariable').value = request.variable || 'x';
      $('#limTarget').value = request.target ?? '';
      $('#limDirection').value = request.direction === 'plus' ? '+' : request.direction === 'minus' ? '-' : 'auto';
    }
  }

  state.currentError = '';
  state.currentResult = null;
  state.showDecimal = false;
  state.stepsOpen = false;
  syncControls();
  evaluate();
}

function clearAllHistory() {
  state.entries = clearHistoryEntries();
  saveHistory(SAFE_STORAGE, state.entries);
  renderHistory();
}

/** Use the focused text field (Approaches, bounds, variable) or the main expression box. */
function activeTextField() {
  const field = state.lastField;
  if (field && field.isConnected && !field.closest('[hidden]')) return field;
  return $('#exprInput');
}

function clearInput() {
  const input = activeTextField();
  input.value = '';
  updateEcho();
  input.focus();
}

function backspace() {
  const input = activeTextField();
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  if (start !== end) {
    input.value = input.value.slice(0, start) + input.value.slice(end);
    input.setSelectionRange(start, start);
  } else if (start > 0) {
    input.value = input.value.slice(0, start - 1) + input.value.slice(start);
    input.setSelectionRange(start - 1, start - 1);
  }
  updateEcho();
  input.focus();
}

function insertText(text) {
  const input = activeTextField();
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  input.value = input.value.slice(0, start) + text + input.value.slice(end);
  const caret = start + text.length;
  input.focus();
  input.setSelectionRange(caret, caret);
  updateEcho();
}

function toggleDecimal() {
  if (!state.currentResult || !state.currentResult.decimal_result) return;
  state.showDecimal = !state.showDecimal;
  renderResult();
}

function runAction(action) {
  if (action === 'clear') clearInput();
  else if (action === 'backspace') backspace();
  else if (action === 'evaluate') evaluate();
  else if (action === 'sd') toggleDecimal();
}

/* ------------------------------------------------------------------ */
/* Build dynamic key areas                                             */
/* ------------------------------------------------------------------ */

function buildKeys() {
  const keypad = $('#keypad');
  for (const key of KEYPAD_KEYS) {
    const button = makeEl('button', `key ${key.cls || ''}`.trim(), key.label);
    button.type = 'button';
    if (key.title) button.title = key.title;
    if (key.insert !== undefined) button.dataset.insert = key.insert;
    if (key.action) button.dataset.action = key.action;
    keypad.appendChild(button);
  }

  const fnKeys = $('#functionKeys');
  for (const key of FUNCTION_KEYS) {
    const button = makeEl('button', `fn-key ${key.cls || ''}`.trim(), key.label);
    button.type = 'button';
    if (key.title) button.title = key.title;
    if (key.insert !== undefined) button.dataset.insert = key.insert;
    if (key.action) button.dataset.action = key.action;
    fnKeys.appendChild(button);
  }
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

function bindEvents() {
  $$('.mode-btn').forEach((button) => {
    button.addEventListener('click', () => {
      state.mode = button.dataset.mode;
      syncControls();
      if (state.mode === 'study' && studyView) studyView.render();
    });
  });

  $$('.alg-op').forEach((button) => {
    button.addEventListener('click', () => {
      state.algebraOp = button.dataset.op;
      syncControls();
    });
  });

  $('#calcOperator').addEventListener('change', (event) => {
    state.calculusOp = event.target.value;
    syncControls();
  });

  // Remember the last text field the user typed in, so keypad keys insert there.
  document.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!target || target.tagName !== 'INPUT') return;
    if (target.id === 'exprInput' || (target.classList.contains('field-input') && target.type !== 'number')) {
      state.lastField = target;
    }
  });

  window.addEventListener('resize', () => {
    fitHistoryMath($('#historyList'));
    fitHistoryMath($('#resultDisplay'));
    fitHistoryMath($('#stepsList'));
    fitInlineMath($('#resultHeading'));
    if (studyView) studyView.fit();
  });

  $('#exprInput').addEventListener('input', updateEcho);
  $('#exprInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      evaluate();
    }
  });

  // Enter from a control field calculates.
  for (const id of ['algVariable', 'algReplacement']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        evaluate();
      }
    });
  }

  // Calculus fields: Enter calculates and keeps focus; Tab stays inside the
  // visible Calculus fields instead of jumping to the main Calculate bar.
  $('#calculusControls').addEventListener('keydown', (event) => {
    const target = event.target;
    if (!target || !target.classList || !target.classList.contains('field-input')) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      evaluate();
      return;
    }
    if (event.key === 'Tab') {
      const fields = $$('.field-input', $('#calculusControls')).filter((el) => !el.closest('[hidden]'));
      if (!fields.length) return;
      event.preventDefault();
      const index = fields.indexOf(target);
      const step = event.shiftKey ? -1 : 1;
      const next = index === -1 ? fields[0] : fields[(index + step + fields.length) % fields.length];
      next.focus();
    }
  });

  const historyList = $('#historyList');
  historyList.addEventListener('click', (event) => {
    if (event.target.closest('details, summary, button, a, input, select')) return;
    const card = event.target.closest('.history-card');
    if (!card) return;
    const entry = state.entries.find((item) => item.id === card.dataset.entryId);
    if (entry) recallEntry(entry);
  });
  historyList.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target;
    if (!target.classList || !target.classList.contains('history-card')) return;
    event.preventDefault();
    const entry = state.entries.find((item) => item.id === target.dataset.entryId);
    if (entry) recallEntry(entry);
  });

  $('#evaluateBtn').addEventListener('click', evaluate);

  $('#stepsToggle').addEventListener('click', () => {
    state.stepsOpen = !state.stepsOpen;
    renderResult();
  });

  $$('.view-btn').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.view));
  });


  $('#clearHistoryBtn').addEventListener('click', clearAllHistory);

  $('#drawerToggle').addEventListener('click', () => {
    state.drawerOpen = !state.drawerOpen;
    $('#functionDrawer').hidden = !state.drawerOpen;
    $('#drawerToggle').setAttribute('aria-expanded', state.drawerOpen ? 'true' : 'false');
  });

  const handleKeyClick = (event) => {
    const button = event.target.closest('button[data-insert], button[data-action]');
    if (!button) return;
    if (button.dataset.action) runAction(button.dataset.action);
    else if (button.dataset.insert !== undefined) insertText(button.dataset.insert);
  };
  $('#keypad').addEventListener('click', handleKeyClick);
  $('#functionKeys').addEventListener('click', handleKeyClick);
}

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */

let studyView = null;

function init() {
  studyView = createStudyView({
    container: $('#studyPane'),
    renderWrappedMath: renderHistoryMath,
    fit: fitHistoryMath,
    storage: SAFE_STORAGE,
    onSendToCalculator: sendRequestToCalculator,
  });
  buildKeys();
  bindEvents();
  syncControls();
  updateEcho();
  renderResult();
  renderHistory();
  window.__ORBIT_READY__ = true;
}

init();
