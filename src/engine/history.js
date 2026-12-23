'use strict';

const HISTORY_VIEW_KEY = 'orbit.historyView';
const HISTORY_KEY = 'orbit.history.v1';
const MAX_HISTORY = 60;

let idCounter = 0;

function normalizeHistoryView(value) {
  return value === 'raw' ? 'raw' : 'simplified';
}

function storageGet(storage, key) {
  try {
    return storage && typeof storage.getItem === 'function' ? storage.getItem(key) : null;
  } catch (_error) {
    return null;
  }
}

function storageSet(storage, key, value) {
  try {
    if (storage && typeof storage.setItem === 'function') storage.setItem(key, value);
    return true;
  } catch (_error) {
    return false;
  }
}

function loadHistoryView(storage) {
  return normalizeHistoryView(storageGet(storage, HISTORY_VIEW_KEY));
}

function saveHistoryView(storage, view) {
  const normalized = normalizeHistoryView(view);
  return storageSet(storage, HISTORY_VIEW_KEY, normalized);
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function freezeSteps(steps) {
  return Object.freeze((Array.isArray(steps) ? steps : []).map((step) => deepFreeze({ ...step })));
}

/**
 * Create an immutable history card with independent Raw and Simplified snapshots.
 * Nothing in the entry is derived from the active history toggle.
 */
function makeHistoryEntry(result, now = Date.now()) {
  if (!result || !result.ok) throw new Error('Cannot create a history entry from a failed calculation.');
  idCounter += 1;
  const bounds = result.bounds && typeof result.bounds === 'object'
    ? Object.freeze({ lower: String(result.bounds.lower), upper: String(result.bounds.upper) })
    : null;

  const entry = {
    id: `orbit-${now}-${idCounter}`,
    createdAt: now,
    mode: result.mode,
    operation: result.operation,
    operationLabel: result.operationLabel,
    order: result.order == null ? null : result.order,
    bounds,
    input: result.input,
    variable: result.variable ?? null,
    target: result.target ?? null,
    direction: result.direction ?? null,
    replacement: result.replacement ?? null,
    resultKind: result.resultKind ?? 'expression',
    heading_tex: result.heading_tex ?? null,
    raw_result: result.raw_result,
    simplified_result: result.simplified_result,
    raw_tex: result.raw_tex,
    simplified_tex: result.simplified_tex,
    raw_text: result.raw_text,
    simplified_text: result.simplified_text,
    raw_steps: freezeSteps(result.raw_steps),
    simplified_steps: freezeSteps(result.simplified_steps),
    decimal_result: result.decimal_result ?? null,
    decimal_tex: result.decimal_tex ?? null,
    previews: deepFreeze((result.previews ?? []).map((preview) => ({ ...preview }))),
  };

  return deepFreeze(entry);
}

function addHistoryEntry(entries, entry, max = MAX_HISTORY) {
  const list = Array.isArray(entries) ? entries : [];
  return Object.freeze([entry, ...list].slice(0, max));
}

function clearHistoryEntries() {
  return Object.freeze([]);
}

/** Return the selected stored snapshot. Neither branch mutates or recomputes the entry. */
function getHistorySnapshot(entry, view) {
  const selected = normalizeHistoryView(view);
  return {
    view: selected,
    result: selected === 'raw' ? entry.raw_result : entry.simplified_result,
    tex: selected === 'raw' ? entry.raw_tex : entry.simplified_tex,
    text: selected === 'raw' ? entry.raw_text : entry.simplified_text,
    steps: selected === 'raw' ? entry.raw_steps : entry.simplified_steps,
  };
}

function isHistoryEntry(value) {
  if (!value || typeof value !== 'object') return false;
  const requiredStrings = ['id', 'mode', 'operation', 'operationLabel', 'input', 'raw_result', 'simplified_result', 'raw_tex', 'simplified_tex'];
  if (!requiredStrings.every((key) => typeof value[key] === 'string')) return false;
  if (!Array.isArray(value.raw_steps) || !Array.isArray(value.simplified_steps)) return false;
  if (!Array.isArray(value.previews)) return false;
  if (!(value.order === null || typeof value.order === 'number')) return false;
  if (!(value.bounds === null || (typeof value.bounds === 'object' && typeof value.bounds.lower === 'string' && typeof value.bounds.upper === 'string'))) return false;
  return true;
}

function loadHistory(storage) {
  const raw = storageGet(storage, HISTORY_KEY);
  if (!raw) return Object.freeze([]);
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return Object.freeze([]);
    return Object.freeze(parsed.filter(isHistoryEntry).slice(0, MAX_HISTORY).map((entry) => deepFreeze(entry)));
  } catch (_error) {
    return Object.freeze([]);
  }
}

function saveHistory(storage, entries) {
  const clean = (Array.isArray(entries) ? entries : []).slice(0, MAX_HISTORY);
  return storageSet(storage, HISTORY_KEY, JSON.stringify(clean));
}

module.exports = {
  HISTORY_VIEW_KEY,
  HISTORY_KEY,
  MAX_HISTORY,
  normalizeHistoryView,
  loadHistoryView,
  saveHistoryView,
  deepFreeze,
  makeHistoryEntry,
  addHistoryEntry,
  clearHistoryEntries,
  getHistorySnapshot,
  isHistoryEntry,
  loadHistory,
  saveHistory,
};
