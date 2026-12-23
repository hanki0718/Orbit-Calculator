'use strict';

const fs = require('node:fs');
const path = require('node:path');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Capture a fresh frame: invalidate the surface and wait two animation frames. */
async function capturePng(window, file) {
  try { window.webContents.invalidate(); } catch (_error) { /* ignore */ }
  try {
    await runJs(window, `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120))))`);
  } catch (_error) {
    await sleep(160);
  }
  const image = await window.webContents.capturePage();
  fs.writeFileSync(file, image.toPNG());
}

async function runJs(window, code) {
  return window.webContents.executeJavaScript(code, true);
}

async function waitForReady(window, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const ready = await runJs(window, 'Boolean(window.__ORBIT_READY__)');
      if (ready) return true;
    } catch (_error) { /* page still loading */ }
    await sleep(120);
  }
  return false;
}

/** In-page helper: set an input's value and fire the events the UI listens to. */
const PAGE_HELPERS = `
  window.__smokeSet = (selector, value, eventName) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error('Missing element: ' + selector);
    el.value = value;
    el.dispatchEvent(new Event(eventName || 'input', { bubbles: true }));
    return el.value;
  };
  window.__smokeClick = (selector) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error('Missing element: ' + selector);
    el.click();
    return true;
  };
  window.__smokeText = (selector) => {
    const el = document.querySelector(selector);
    return el ? el.textContent : null;
  };
  true;
`;

const FORBIDDEN = /(\*\*|\bsqrt\s*\(|\bcbrt\s*\(|\bInf(?:inity)?\b|\bNaN\b|\bUndefined\b|e[+-]\d{2,}|\.0{8,}\d*)/;

async function runSmoke(window, outDir) {
  const checks = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok: Boolean(ok), detail: detail === undefined ? '' : String(detail) });
  };

  fs.mkdirSync(outDir, { recursive: true });

  // Collect any console errors or failed loads so the run can assert a clean launch.
  const consoleErrors = [];
  const recordConsole = (...args) => {
    let level;
    let message;
    if (args.length === 1 && args[0] && typeof args[0] === 'object') {
      level = args[0].level;
      message = args[0].message;
    } else {
      level = args[1];
      message = args[2];
    }
    if (level === 3 || level === 'error') consoleErrors.push(String(message ?? ''));
  };
  window.webContents.on('console-message', recordConsole);
  window.webContents.on('did-fail-load', (_event, code, description) => consoleErrors.push(`did-fail-load ${code} ${description}`));
  window.webContents.on('render-process-gone', (_event, details) => consoleErrors.push(`render-process-gone ${details && details.reason}`));

  try { window.focus(); window.webContents.focus(); } catch (_error) { /* focus is best effort */ }
  await waitForReady(window);
  await runJs(window, PAGE_HELPERS);
  await sleep(250);

  // 1. Mode switcher order.
  const modes = await runJs(window, `Array.from(document.querySelectorAll('.mode-btn')).map((b) => b.textContent.trim())`);
  check('mode order is Standard, Algebra, Calculus, Study', JSON.stringify(modes) === JSON.stringify(['Standard', 'Algebra', 'Calculus', 'Study']), JSON.stringify(modes));

  // 2. Function drawer opens and lists every secondary key.
  await runJs(window, `window.__smokeClick('#drawerToggle')`);
  const drawerKeys = await runJs(window, `Array.from(document.querySelectorAll('#functionKeys .fn-key')).map((b) => b.textContent.trim())`);
  const requiredKeys = ['nPr', 'nCr', '!', 'Abs', 'log10', 'ln', 'e^x', '10^x', 'x^-1', 'S<=>D', 'π', 'e', '∞'];
  check('function drawer has all secondary keys', requiredKeys.every((key) => drawerKeys.includes(key)), JSON.stringify(drawerKeys));
  const drawerVisible = await runJs(window, `!document.querySelector('#functionDrawer').hidden`);
  check('function drawer opens', drawerVisible === true);

  // 3. Standard mode: exact fraction, previews, clean display.
  await runJs(window, `window.__smokeSet('#exprInput', '1/(√(9+16) - ∛(8))')`);
  const echo = await runJs(window, `window.__smokeText('#inputEcho')`);
  check('input echo uses textbook roots', /√\(9\+16\)/.test(echo) && /∛\(8\)/.test(echo) && !/sqrt|cbrt/.test(echo), echo);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(150);

  let snap = await runJs(window, `({
    exact: window.__smokeText('#resultExactText'),
    katex: Boolean(document.querySelector('#resultDisplay .katex')),
    display: window.__smokeText('#resultDisplay'),
    previews: window.__smokeText('#previews'),
    historyCount: document.querySelectorAll('.history-card').length,
    historyText: Array.from(document.querySelectorAll('.history-card')).map((c) => c.textContent).join(' || '),
    badge: window.__smokeText('#resultBadge')
  })`);
  check('standard evaluates exactly to 1/3', snap.exact === '(1)/(3)' && snap.katex && /1\s*\/\s*3/.test(snap.previews), JSON.stringify(snap));
  check('standard adds one history card', snap.historyCount === 1, snap.historyCount);
  check('standard display has no coding syntax', !FORBIDDEN.test(snap.display) && !FORBIDDEN.test(snap.previews) && !FORBIDDEN.test(snap.historyText), snap.display);

  // 4. Steps drawer opens and renders steps.
  await runJs(window, `window.__smokeClick('#stepsToggle')`);
  await sleep(80);
  snap = await runJs(window, `({
    visible: !document.querySelector('#stepsList').hidden,
    count: document.querySelectorAll('#stepsList .step-item').length,
    text: window.__smokeText('#stepsList'),
    katex: Boolean(document.querySelector('#stepsList .katex'))
  })`);
  check('steps drawer opens with rendered steps', snap.visible && snap.count >= 2 && snap.katex, JSON.stringify({ visible: snap.visible, count: snap.count }));
  check('steps text has no coding syntax', !FORBIDDEN.test(snap.text), snap.text.slice(0, 120));
  await runJs(window, `window.__smokeClick('#stepsToggle')`);

  // 5. S<=>D switches the main display to decimal and back.
  await runJs(window, `Array.from(document.querySelectorAll('#functionKeys .fn-key')).find((b) => b.textContent.trim() === 'S<=>D').click()`);
  await sleep(80);
  const decimalDisplay = await runJs(window, `window.__smokeText('#resultDisplay')`);
  check('S<=>D shows the decimal form', decimalDisplay.trim() === '0.333333333333', decimalDisplay);
  await runJs(window, `Array.from(document.querySelectorAll('#functionKeys .fn-key')).find((b) => b.textContent.trim() === 'S<=>D').click()`);
  await sleep(80);
  const restored = await runJs(window, `Boolean(document.querySelector('#resultDisplay .katex')) && window.__smokeText('#resultExactText') === '(1)/(3)'`);
  check('S<=>D returns to the exact form', restored === true);

  // 6. Algebra: solve a cubic.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="algebra"]')`);
  await runJs(window, `window.__smokeClick('.alg-op[data-op="solve"]')`);
  await runJs(window, `window.__smokeSet('#exprInput', 'x^3 - 6x^2 + 11x - 6 = 0')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(150);
  snap = await runJs(window, `({
    exact: window.__smokeText('#resultExactText'),
    katex: Boolean(document.querySelector('#resultDisplay .katex')),
    historyCount: document.querySelectorAll('.history-card').length,
    badge: window.__smokeText('#resultBadge')
  })`);
  check('algebra solve returns x = 1, 2, 3', snap.exact === 'x = 1, 2, 3' && snap.katex, JSON.stringify(snap));
  check('algebra adds a second history card', snap.historyCount === 2, snap.historyCount);

  // 7. Calculus: derivative keeps Raw and Simplified snapshots distinct.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="calculus"]')`);
  await runJs(window, `window.__smokeSet('#calcOperator', 'derivative', 'change')`);
  await runJs(window, `window.__smokeSet('#exprInput', 'atan(2x/(1-x^2))')`);
  await runJs(window, `window.__smokeSet('#derivOrder', '1')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(250);
  snap = await runJs(window, `({
    exact: window.__smokeText('#resultExactText'),
    display: window.__smokeText('#resultDisplay'),
    historyCount: document.querySelectorAll('.history-card').length,
    badge: window.__smokeText('#resultBadge'),
    heading: window.__smokeText('#resultHeading')
  })`);
  check('derivative simplifies to 2/(x²+1)', snap.exact === '(2)/(x²+1)' && /x²\+1/.test(snap.exact), JSON.stringify(snap));
  check('derivative heading renders inverse tan with KaTeX', /tan/.test(snap.heading) && !/atan|arctan/.test(snap.heading) && Boolean(await runJs(window, `Boolean(document.querySelector('#resultHeading .katex'))`)), snap.heading);
  check('derivative adds a third history card', snap.historyCount === 3, snap.historyCount);
  const simplifiedExact = snap.exact;

  // 7b. History view toggle swaps snapshots only; entries stay immutable and matched.
  const rawView = await runJs(window, `({
    mainExact: (window.__smokeClick('.view-btn[data-view="raw"]'), window.__smokeText('#resultExactText')),
    topCard: window.__smokeText('.history-card .history-result-text'),
    savedView: localStorage.getItem('orbit.historyView'),
    viewTag: window.__smokeText('#resultViewTag')
  })`);
  check('Raw view shows the unreduced derivative', rawView.mainExact !== simplifiedExact && rawView.mainExact.includes('4') && rawView.mainExact.includes('(-x²+1)') && rawView.mainExact.includes('/'), JSON.stringify(rawView.mainExact));
  check('Raw view updates the history card', rawView.topCard === rawView.mainExact, JSON.stringify({ top: rawView.topCard, main: rawView.mainExact }));
  check('Raw view is persisted', rawView.savedView === 'raw' && rawView.viewTag === 'Raw', JSON.stringify({ saved: rawView.savedView, tag: rawView.viewTag }));

  const backToSimplified = await runJs(window, `({
    mainExact: (window.__smokeClick('.view-btn[data-view="simplified"]'), window.__smokeText('#resultExactText')),
    topCard: window.__smokeText('.history-card .history-result-text'),
    savedView: localStorage.getItem('orbit.historyView'),
    thirdCard: Array.from(document.querySelectorAll('.history-card'))[2].querySelector('.history-result-text').textContent,
    firstCard: Array.from(document.querySelectorAll('.history-card'))[0].querySelector('.history-result-text').textContent
  })`);
  check('Simplified view restores the reduced derivative', backToSimplified.mainExact === simplifiedExact && backToSimplified.topCard === simplifiedExact, JSON.stringify(backToSimplified));
  check('view switch does not mix entries', backToSimplified.firstCard === simplifiedExact && backToSimplified.thirdCard === '(1)/(3)', JSON.stringify({ first: backToSimplified.firstCard, third: backToSimplified.thirdCard }));
  check('Simplified view is persisted', backToSimplified.savedView === 'simplified', backToSimplified.savedView);

  const rawAgain = await runJs(window, `(window.__smokeClick('.view-btn[data-view="raw"]'), window.__smokeText('.history-card .history-result-text'))`);
  check('repeated Raw toggle returns the same snapshot', rawAgain === rawView.topCard, JSON.stringify(rawAgain));
  await runJs(window, `window.__smokeClick('.view-btn[data-view="simplified"]')`);
  await sleep(60);

  // 8. Limit at infinity: Auto uses the positive direction and rationalizes.
  await runJs(window, `window.__smokeSet('#calcOperator', 'limit', 'change')`);
  await runJs(window, `window.__smokeSet('#limVariable', 'x')`);
  await runJs(window, `window.__smokeSet('#limTarget', '∞')`);
  await runJs(window, `window.__smokeSet('#limDirection', 'auto', 'change')`);
  await runJs(window, `window.__smokeSet('#exprInput', 'sqrt(4x^2+5x) - 2x')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(250);
  snap = await runJs(window, `({
    exact: window.__smokeText('#resultExactText'),
    display: window.__smokeText('#resultDisplay'),
    previews: window.__smokeText('#previews'),
    heading: window.__smokeText('#resultHeading'),
    historyCount: document.querySelectorAll('.history-card').length,
    badge: window.__smokeText('#resultBadge')
  })`);
  check('limit at ∞ evaluates to 5/4', snap.exact === '(5)/(4)', JSON.stringify(snap));
  check('limit preview shows 5/4 and 1.25', /5\/4/.test(snap.previews) && /1\.25/.test(snap.previews), snap.previews);
  check('limit adds a fourth history card', snap.historyCount === 4, snap.historyCount);
  check('limit heading uses x → ∞', /x\s*→\s*∞/.test(snap.heading.replace(/\s+/g, ' ')), snap.heading);

  await runJs(window, `window.__smokeClick('#stepsToggle')`);
  await sleep(120);
  const limitSteps = await runJs(window, `({ text: window.__smokeText('#stepsList'), count: document.querySelectorAll('#stepsList .step-item').length, katex: Boolean(document.querySelector('#stepsList .katex')) })`);
  const conjugateKatex = await runJs(window, `Array.from(document.querySelectorAll('#stepsList .step-item')).filter((item) => /conjugate/i.test(item.textContent)).some((item) => Boolean(item.querySelector('.katex')))`);
  check('limit steps include conjugate rationalization', /conjugate/i.test(limitSteps.text) && conjugateKatex && limitSteps.katex && limitSteps.count >= 4, JSON.stringify({ count: limitSteps.count, conjugateKatex, sample: limitSteps.text.slice(0, 180) }));
  check('limit steps have no coding syntax', !FORBIDDEN.test(limitSteps.text), limitSteps.text.slice(0, 120));

  // Screenshot with the limit result and open steps visible.
  try {
    const image = await window.webContents.capturePage();
    const png = image.toPNG();
    if (png && png.length) {
      fs.writeFileSync(path.join(outDir, 'smoke.png'), png);
      check('screenshot captured', png.length > 10000, `${png.length} bytes`);
    } else {
      check('screenshot captured', false, 'empty image');
    }
  } catch (error) {
    check('screenshot captured', false, error.message);
  }

  // 9. Definite integral.
  await runJs(window, `window.__smokeSet('#calcOperator', 'integral', 'change')`);
  await runJs(window, `window.__smokeSet('#intVariable', 'x')`);
  await runJs(window, `window.__smokeSet('#intLower', '0')`);
  await runJs(window, `window.__smokeSet('#intUpper', '3')`);
  await runJs(window, `window.__smokeSet('#exprInput', 'x^2')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(200);
  snap = await runJs(window, `({ exact: window.__smokeText('#resultExactText'), display: window.__smokeText('#resultDisplay'), historyCount: document.querySelectorAll('.history-card').length, badge: window.__smokeText('#resultBadge') })`);
  check('definite integral 0..3 of x² is 9', snap.exact === '9' && snap.badge === 'Definite integral', JSON.stringify(snap));
  check('integral adds a fifth history card', snap.historyCount === 5, snap.historyCount);

  // 10. History persisted with both snapshots.
  const persisted = await runJs(window, `(() => {
    const raw = localStorage.getItem('orbit.history.v1');
    if (!raw) return { count: 0 };
    const list = JSON.parse(raw);
    return {
      count: list.length,
      allHaveSnapshots: list.every((e) => typeof e.raw_result === 'string' && typeof e.simplified_result === 'string' && typeof e.raw_tex === 'string' && typeof e.simplified_tex === 'string' && Array.isArray(e.raw_steps) && Array.isArray(e.simplified_steps)),
      derivativeDistinct: list.some((e) => e.operation === 'derivative' && e.raw_result !== e.simplified_result)
    };
  })()`);
  check('history persists all five entries with both snapshots', persisted.count === 5 && persisted.allHaveSnapshots === true && persisted.derivativeDistinct === true, JSON.stringify(persisted));

  // 11. Friendly error for division by zero, with no new history card.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="standard"]')`);
  await runJs(window, `window.__smokeSet('#exprInput', '1/0')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(100);
  snap = await runJs(window, `({ error: window.__smokeText('#resultError'), hidden: document.querySelector('#resultError').hidden, historyCount: document.querySelectorAll('.history-card').length })`);
  check('division by zero shows a friendly error', !snap.hidden && /Division by zero/.test(snap.error) && snap.historyCount === 5, JSON.stringify(snap));

  // 11b. Third derivative of sin(2x)*cos(x) keeps order 3 in History for both views.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="calculus"]')`);
  await runJs(window, `window.__smokeSet('#calcOperator', 'derivative', 'change')`);
  await runJs(window, `window.__smokeSet('#derivVariable', 'x')`);
  await runJs(window, `window.__smokeSet('#derivOrder', '3')`);
  await runJs(window, `window.__smokeSet('#exprInput', 'sin(2x)*cos(x)')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(250);
  snap = await runJs(window, `(() => {
    const top = document.querySelector('.history-card');
    const list = JSON.parse(localStorage.getItem('orbit.history.v1') || '[]');
    const cardBox = top ? top.getBoundingClientRect() : null;
    const resBox = top && top.querySelector('.history-result') ? top.querySelector('.history-result').getBoundingClientRect() : null;
    const lines = top ? Array.from(top.querySelectorAll('.history-math-line')) : [];
    return {
      exact: window.__smokeText('#resultExactText'),
      meta: top && top.querySelector('.history-meta') ? top.querySelector('.history-meta').textContent : '',
      cardText: top ? top.querySelector('.history-result-text').textContent : '',
      order: list[0] ? list[0].order : null,
      rawText: list[0] ? list[0].raw_text : '',
      simplifiedText: list[0] ? list[0].simplified_text : '',
      linesFit: cardBox !== null && resBox !== null && lines.length > 0 && lines.every((line) => line.getBoundingClientRect().right <= resBox.right + 1.5 && line.getBoundingClientRect().right <= cardBox.right + 1.5)
    };
  })()`);
  check('3rd derivative of sin(2x)*cos(x) returns the order-3 result', snap.order === 3 && /-14/.test(snap.exact) && /13/.test(snap.exact) && /cos\(2 · x\)/.test(snap.exact) && /sin\(2 · x\)/.test(snap.exact), JSON.stringify(snap));
  check('3rd derivative history card shows order 3', /order 3/.test(snap.meta) && snap.cardText === snap.exact, JSON.stringify({ meta: snap.meta, cardText: snap.cardText, exact: snap.exact }));
  check('3rd derivative history card fits without clipping', snap.linesFit === true, JSON.stringify({ linesFit: snap.linesFit }));
  const rawOrder3 = await runJs(window, `(window.__smokeClick('.view-btn[data-view="raw"]'), window.__smokeText('.history-card .history-result-text'))`);
  await runJs(window, `window.__smokeClick('.view-btn[data-view="simplified"]')`);
  check('3rd derivative Raw history matches the order-3 snapshot', rawOrder3 === snap.rawText && snap.rawText === snap.simplifiedText && rawOrder3 === snap.exact, JSON.stringify({ rawOrder3, rawText: snap.rawText, simplifiedText: snap.simplifiedText }));

  // 11c. Recalling History cards loads the right mode and dedicated fields.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="standard"]')`);
  await runJs(window, `Array.from(document.querySelectorAll('.history-card')).find((c) => c.querySelector('.history-op').textContent === 'Definite integral').querySelector('.history-input').click()`);
  await sleep(120);
  snap = await runJs(window, `({
    mode: document.querySelector('.mode-btn.active') ? document.querySelector('.mode-btn.active').dataset.mode : '',
    calcHidden: document.querySelector('#calculusControls').hidden,
    operator: document.querySelector('#calcOperator').value,
    integralShown: !document.querySelector('[data-calc-group="integral"]').hidden,
    expr: document.querySelector('#exprInput').value,
    variable: document.querySelector('#intVariable').value,
    lower: document.querySelector('#intLower').value,
    upper: document.querySelector('#intUpper').value
  })`);
  check('recalling a Definite integral card routes to Calculus integral fields', snap.mode === 'calculus' && snap.calcHidden === false && snap.operator === 'integral' && snap.integralShown === true && snap.expr === 'x^2' && snap.variable === 'x' && snap.lower === '0' && snap.upper === '3', JSON.stringify(snap));

  await runJs(window, `Array.from(document.querySelectorAll('.history-card')).find((c) => c.querySelector('.history-op').textContent === 'Limit').querySelector('.history-result').click()`);
  await sleep(120);
  snap = await runJs(window, `({
    mode: document.querySelector('.mode-btn.active') ? document.querySelector('.mode-btn.active').dataset.mode : '',
    operator: document.querySelector('#calcOperator').value,
    limitShown: !document.querySelector('[data-calc-group="limit"]').hidden,
    expr: document.querySelector('#exprInput').value,
    variable: document.querySelector('#limVariable').value,
    target: document.querySelector('#limTarget').value,
    direction: document.querySelector('#limDirection').value,
    exact: window.__smokeText('#resultExactText')
  })`);
  check('recalling a Limit card routes to Calculus limit fields', snap.mode === 'calculus' && snap.operator === 'limit' && snap.limitShown === true && snap.expr === 'sqrt(4x^2+5x) - 2x' && snap.variable === 'x' && snap.target === '∞' && snap.direction === 'auto' && snap.exact === '(5)/(4)', JSON.stringify(snap));

  // 11d. Calculus fields keep focus after Enter and Tab does not jump to Calculate.
  await runJs(window, `document.querySelector('#limTarget').focus()`);
  await runJs(window, `document.querySelector('#limTarget').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await sleep(180);
  check('Approaches field stays focused after Enter', await runJs(window, `document.querySelector('#limTarget') === document.activeElement`) === true);

  await runJs(window, `document.querySelector('#limTarget').focus()`);
  await runJs(window, `document.querySelector('#limTarget').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))`);
  const tabFocus = await runJs(window, `({ id: document.activeElement && document.activeElement.id, inside: Boolean(document.activeElement && document.activeElement.closest('#calculusControls')) })`);
  check('Tab in Approaches stays inside the Calculus fields', tabFocus.inside === true && tabFocus.id === 'limDirection', JSON.stringify(tabFocus));

  await runJs(window, `Array.from(document.querySelectorAll('.history-card')).find((c) => c.querySelector('.history-op').textContent === 'Definite integral').querySelector('.history-input').click()`);
  await sleep(100);
  await runJs(window, `document.querySelector('#intLower').focus()`);
  await runJs(window, `document.querySelector('#intLower').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await sleep(180);
  snap = await runJs(window, `({ focused: document.querySelector('#intLower') === document.activeElement, exact: window.__smokeText('#resultExactText') })`);
  check('Lower bound field stays focused after Enter and still evaluates', snap.focused === true && snap.exact === '9', JSON.stringify(snap));

  await runJs(window, `document.querySelector('#intUpper').focus()`);
  await runJs(window, `document.querySelector('#intUpper').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))`);
  const wrapFocus = await runJs(window, `({ id: document.activeElement && document.activeElement.id, inside: Boolean(document.activeElement && document.activeElement.closest('#calculusControls')) })`);
  check('Tab from Upper bound stays inside the Calculus fields', wrapFocus.inside === true && wrapFocus.id === 'calcOperator', JSON.stringify(wrapFocus));

  // 11e. Keypad and function keys insert into the focused Calculus field, not the main box.
  const clickInfinityKey = `Array.from(document.querySelectorAll('#functionKeys .fn-key')).find((b) => b.textContent.trim() === '∞').click()`;
  await runJs(window, `Array.from(document.querySelectorAll('.history-card')).find((c) => c.querySelector('.history-op').textContent === 'Limit').querySelector('.history-input').click()`);
  await sleep(100);
  await runJs(window, `window.__smokeSet('#limTarget', '')`);
  await runJs(window, `document.querySelector('#limTarget').focus()`);
  await runJs(window, clickInfinityKey);
  await sleep(80);
  snap = await runJs(window, `({ target: document.querySelector('#limTarget').value, expr: document.querySelector('#exprInput').value, focused: document.querySelector('#limTarget') === document.activeElement })`);
  check('∞ key inserts into the Approaches field and keeps focus', snap.target === '∞' && snap.expr === 'sqrt(4x^2+5x) - 2x' && snap.focused === true, JSON.stringify(snap));

  await runJs(window, `Array.from(document.querySelectorAll('.history-card')).find((c) => c.querySelector('.history-op').textContent === 'Definite integral').querySelector('.history-input').click()`);
  await sleep(100);
  await runJs(window, `window.__smokeSet('#intLower', '')`);
  await runJs(window, `window.__smokeSet('#intUpper', '')`);
  await runJs(window, `document.querySelector('#intLower').focus()`);
  await runJs(window, clickInfinityKey);
  await sleep(80);
  snap = await runJs(window, `({ lower: document.querySelector('#intLower').value, upper: document.querySelector('#intUpper').value, expr: document.querySelector('#exprInput').value, focused: document.querySelector('#intLower') === document.activeElement })`);
  check('∞ key inserts into the Lower bound field and keeps focus', snap.lower === '∞' && snap.upper === '' && snap.expr === 'x^2' && snap.focused === true, JSON.stringify(snap));

  await runJs(window, `document.querySelector('#intUpper').focus()`);
  await runJs(window, clickInfinityKey);
  await sleep(80);
  snap = await runJs(window, `({ lower: document.querySelector('#intLower').value, upper: document.querySelector('#intUpper').value, expr: document.querySelector('#exprInput').value, focused: document.querySelector('#intUpper') === document.activeElement })`);
  check('∞ key inserts into the Upper bound field and keeps focus', snap.lower === '∞' && snap.upper === '∞' && snap.expr === 'x^2' && snap.focused === true, JSON.stringify(snap));

  // One-sided limit: target and direction recall into the limit fields, never the Calculate bar.
  await runJs(window, `window.__smokeSet('#calcOperator', 'limit', 'change')`);
  await runJs(window, `window.__smokeSet('#limVariable', 'x')`);
  await runJs(window, `window.__smokeSet('#limTarget', '0')`);
  await runJs(window, `window.__smokeSet('#limDirection', '+', 'change')`);
  await runJs(window, `window.__smokeSet('#exprInput', '1/x')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(220);
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="standard"]')`);
  await sleep(120);
  await runJs(window, `document.querySelector('.history-card .history-input').click()`);
  await sleep(150);
  snap = await runJs(window, `({
    mode: document.querySelector('.mode-btn.active') ? document.querySelector('.mode-btn.active').dataset.mode : '',
    operator: document.querySelector('#calcOperator').value,
    limitShown: !document.querySelector('[data-calc-group="limit"]').hidden,
    expr: document.querySelector('#exprInput').value,
    target: document.querySelector('#limTarget').value,
    direction: document.querySelector('#limDirection').value,
    meta: window.__smokeText('.history-card .history-meta'),
    exact: window.__smokeText('#resultExactText'),
    focusedInMain: document.activeElement === document.querySelector('#exprInput')
  })`);
  check('recalling a one-sided Limit card restores target 0 and direction + in the limit fields', snap.mode === 'calculus' && snap.operator === 'limit' && snap.limitShown === true && snap.expr === '1/x' && snap.target === '0' && snap.direction === '+' && /→ 0 \(\+\)/.test(snap.meta) && snap.exact === '∞', JSON.stringify(snap));
  await runJs(window, `window.__smokeClick('.history-card .history-result')`);
  await sleep(120);
  const refocused = await runJs(window, `document.querySelector('#limTarget').value === '0' && document.querySelector('#limDirection').value === '+'`);
  check('recalling the one-sided Limit card a second time keeps the same fields', refocused === true);

  // 11f. 2nd derivative of x^2*e^(3x)/(x^2+1) is textbook form and fits both History views.
  await runJs(window, `window.__smokeSet('#calcOperator', 'derivative', 'change')`);
  await runJs(window, `window.__smokeSet('#derivVariable', 'x')`);
  await runJs(window, `window.__smokeSet('#derivOrder', '2')`);
  await runJs(window, `window.__smokeSet('#exprInput', 'x^2 * e^(3x) / (x^2 + 1)')`);
  await runJs(window, `window.__smokeClick('#evaluateBtn')`);
  await sleep(300);
  const measureCard = `(() => {
    const card = document.querySelector('.history-card');
    const res = card.querySelector('.history-result');
    const lines = Array.from(res.querySelectorAll('.history-math-line'));
    const cardBox = card.getBoundingClientRect();
    const resBox = res.getBoundingClientRect();
    const text = card.querySelector('.history-result-text');
    const mainDisplay = document.querySelector('#resultDisplay');
    const mainLines = Array.from(mainDisplay.querySelectorAll('.history-math-line'));
    const contentNoOverflow = lines.every((l) => l.scrollWidth <= l.clientWidth + 1);
    const mainContentNoOverflow = mainLines.length > 0 && mainLines.every((l) => l.scrollWidth <= l.clientWidth + 1);
    return {
      text: text.textContent,
      meta: card.querySelector('.history-meta') ? card.querySelector('.history-meta').textContent : '',
      lines: lines.length,
      lineCount: lines.map((l) => (l.textContent || '').length),
      allLinesFit: lines.length > 0 && lines.every((l) => l.getBoundingClientRect().right <= resBox.right + 1.5),
      withinCard: lines.every((l) => l.getBoundingClientRect().right <= cardBox.right + 1.5),
      resultNoScroll: res.scrollWidth <= res.clientWidth + 1 && contentNoOverflow,
      textNoScroll: text.scrollWidth <= text.clientWidth + 1,
      mainLines: mainLines.length,
      mainNoScroll: mainDisplay.scrollWidth <= mainDisplay.clientWidth + 1 && mainContentNoOverflow,
      mainZooms: mainLines.map((l) => l.style.zoom || '1'),
      zooms: lines.map((l) => l.style.zoom || '1'),
      exact: window.__smokeText('#resultExactText'),
      view: res.dataset.view
    };
  })()`;
  snap = await runJs(window, measureCard);
  check('2nd derivative simplified result is the combined textbook fraction', snap.view === 'simplified' && snap.text === snap.exact && /^\(e\^\(3 · x\) · \(9 · x⁶\+18 · x⁴\+12 · x³\+3 · x²\+12 · x\+2\)\)\/\(\(x²\+1\)³\)$/.test(snap.text) && /order 2/.test(snap.meta), JSON.stringify(snap));
  check('simplified 2nd derivative fits the History card and main display without horizontal overflow', snap.allLinesFit === true && snap.withinCard === true && snap.resultNoScroll === true && snap.textNoScroll === true && snap.mainNoScroll === true, JSON.stringify({ lines: snap.lines, zooms: snap.zooms, allLinesFit: snap.allLinesFit, withinCard: snap.withinCard, resultNoScroll: snap.resultNoScroll, textNoScroll: snap.textNoScroll, mainNoScroll: snap.mainNoScroll, mainZooms: snap.mainZooms }));
  await sleep(250);
  await capturePng(window, path.join(outDir, 'history-simplified.png'));

  await runJs(window, `window.__smokeClick('.view-btn[data-view="raw"]')`);
  await sleep(300);
  snap = await runJs(window, measureCard);
  check('raw 2nd derivative wraps onto multiple lines and fits the card and main display', snap.view === 'raw' && snap.lines > 1 && snap.allLinesFit === true && snap.withinCard === true && snap.resultNoScroll === true && snap.textNoScroll === true && snap.mainLines > 1 && snap.mainNoScroll === true && /8 · e\^\(3 · x\) · x⁴/.test(snap.text), JSON.stringify({ view: snap.view, lines: snap.lines, zooms: snap.zooms, mainLines: snap.mainLines, mainZooms: snap.mainZooms, mainNoScroll: snap.mainNoScroll, allLinesFit: snap.allLinesFit, withinCard: snap.withinCard, resultNoScroll: snap.resultNoScroll, textNoScroll: snap.textNoScroll, text: snap.text.slice(0, 80) }));
  await sleep(250);
  await capturePng(window, path.join(outDir, 'history-raw.png'));
  await runJs(window, `window.__smokeClick('.view-btn[data-view="simplified"]')`);
  await sleep(150);

  // 11g. Study tab: lessons, inline challenges, progress, Send to Calculator, and Practice.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="study"]')`);
  await sleep(250);
  snap = await runJs(window, `({
    activeMode: document.querySelector('.mode-btn.active') ? document.querySelector('.mode-btn.active').dataset.mode : '',
    studyVisible: !document.querySelector('#studyPane').hidden,
    calcHidden: document.querySelector('#calcPane').hidden,
    historyHidden: document.querySelector('#historyPanel').hidden,
    drawerHidden: document.querySelector('#drawerRail').hidden,
    tabs: Array.from(document.querySelectorAll('.study-tab')).map((b) => b.textContent.trim()),
    filters: Array.from(document.querySelectorAll('.study-filter-btn')).map((b) => b.textContent.trim()),
    lessons: document.querySelectorAll('.lesson-card').length,
    sampleTitle: window.__smokeText('.lesson-card .lesson-title'),
    stats: window.__smokeText('.study-stats')
  })`);
  check('Study tab opens with Lessons/Practice tabs and track filter', snap.activeMode === 'study' && snap.studyVisible === true && snap.calcHidden === true && snap.historyHidden === true && snap.drawerHidden === true && JSON.stringify(snap.tabs) === JSON.stringify(['Lessons', 'Practice']) && JSON.stringify(snap.filters) === JSON.stringify(['Standard', 'Algebra', 'Calculus']) && snap.lessons >= 3 && snap.sampleTitle === 'Order of operations', JSON.stringify(snap));
  check('Study Lessons look like a Classroom stream with banner, Upcoming card, and lesson posts', await runJs(window, `(() => {
    const banner = document.querySelector('.class-banner');
    const posts = Array.from(document.querySelectorAll('.class-feed .class-post'));
    return Boolean(banner && banner.querySelector('.class-banner-title')) && Boolean(document.querySelector('.upcoming-card .upcoming-title')) && Boolean(document.querySelector('.classroom-side .upcoming-link')) && posts.length >= 3 && posts.every((p) => Boolean(p.querySelector('.post-icon svg')) && /Orbit Classroom posted a new material/.test(p.querySelector('.post-kicker').textContent) && Boolean(p.querySelector('.start-lesson-btn')));
  })()`) === true);
  await sleep(250);
  await capturePng(window, path.join(outDir, 'study-classroom.png'));

  // Open the first lesson and walk its slides: Introduction, Key facts, Worked example, Activities.
  await runJs(window, `window.__smokeClick('.class-post[data-lesson-id="std-order-ops"] .start-lesson-btn')`);
  await sleep(250);
  snap = await runJs(window, `({
    kind: document.querySelector('.slide-stage').dataset.slideKind,
    title: window.__smokeText('.slide-stage .slide-title'),
    counter: window.__smokeText('.slide-counter'),
    prevDisabled: document.querySelector('.slide-nav-btn[data-slide-nav="prev"]').disabled,
    nextDisabled: document.querySelector('.slide-nav-btn[data-slide-nav="next"]').disabled,
    dots: document.querySelectorAll('.slide-dot').length,
    bullets: document.querySelectorAll('.slide-bullets li').length
  })`);
  check('lesson opens as a slide deck starting with the Introduction slide', snap.kind === 'content' && snap.title === 'Introduction' && snap.counter === 'Slide 1 of 4' && snap.prevDisabled === true && snap.nextDisabled === false && snap.dots === 4 && snap.bullets >= 3, JSON.stringify(snap));

  await runJs(window, `window.__smokeClick('.slide-nav-btn[data-slide-nav="next"]')`);
  await sleep(200);
  snap = await runJs(window, `({
    kind: document.querySelector('.slide-stage').dataset.slideKind,
    title: window.__smokeText('.slide-stage .slide-title'),
    counter: window.__smokeText('.slide-counter'),
    bullets: document.querySelectorAll('.slide-bullets li').length,
    formulaKatex: Boolean(document.querySelector('.slide-formula .katex')),
    text: window.__smokeText('.slide-stage')
  })`);
  check('second slide presents Key facts with a rendered formula', snap.kind === 'content' && snap.title === 'Key facts' && snap.counter === 'Slide 2 of 4' && snap.formulaKatex === true && /left to right|same priority/.test(snap.text), JSON.stringify({ title: snap.title, counter: snap.counter, formulaKatex: snap.formulaKatex }));
  await sleep(250);
  await capturePng(window, path.join(outDir, 'study-lessons.png'));

  await runJs(window, `window.__smokeClick('.slide-nav-btn[data-slide-nav="next"]')`);
  await sleep(250);
  snap = await runJs(window, `({
    kind: document.querySelector('.slide-stage').dataset.slideKind,
    title: window.__smokeText('.slide-stage .slide-title'),
    counter: window.__smokeText('.slide-counter'),
    text: window.__smokeText('.slide-stage'),
    exampleKatex: Boolean(document.querySelector('.slide-example-math .katex')),
    hasSend: Boolean(document.querySelector('.slide-stage .send-calc-btn'))
  })`);
  check('third slide is the worked example with Send to Calculator', snap.kind === 'example' && snap.title === 'Worked example' && snap.counter === 'Slide 3 of 4' && snap.exampleKatex === true && snap.hasSend === true && /77/.test(snap.text), JSON.stringify(snap));
  await sleep(250);
  await capturePng(window, path.join(outDir, 'study-example-slide.png'));

  await runJs(window, `window.__smokeClick('.slide-nav-btn[data-slide-nav="next"]')`);
  await sleep(200);
  snap = await runJs(window, `({
    kind: document.querySelector('.slide-stage').dataset.slideKind,
    title: window.__smokeText('.slide-stage .slide-title'),
    counter: window.__smokeText('.slide-counter'),
    challenges: document.querySelectorAll('.slide-stage .challenge-item').length,
    nextDisabled: document.querySelector('.slide-nav-btn[data-slide-nav="next"]').disabled,
    note: window.__smokeText('.slide-complete-note')
  })`);
  check('last slide holds the activities challenge set', snap.kind === 'activities' && snap.title === 'Challenge set' && snap.counter === 'Slide 4 of 4' && snap.challenges === 3 && snap.nextDisabled === true && /Solve all 3 activities/.test(snap.note), JSON.stringify(snap));

  const stageSel = '.slide-stage';
  await runJs(window, `window.__smokeSet('${stageSel} .challenge-input[data-challenge-index="0"]', '999')`);
  await runJs(window, `window.__smokeClick('${stageSel} .challenge-check-btn[data-challenge-index="0"]')`);
  await sleep(120);
  snap = await runJs(window, `({ feedback: window.__smokeText('${stageSel} .answer-feedback'), note: window.__smokeText('.slide-complete-note'), stored: JSON.parse(localStorage.getItem('orbit.study.v1') || '{}') })`);
  check('a wrong activity answer is rejected and does not complete the lesson', /Not yet/.test(snap.feedback) && /Solve all 3 activities/.test(snap.note) && !(snap.stored.completed && snap.stored.completed['std-order-ops']), JSON.stringify(snap));

  const orderAnswers = ['23', '9', '8'];
  for (let i = 0; i < orderAnswers.length; i += 1) {
    await runJs(window, `window.__smokeSet('${stageSel} .challenge-input[data-challenge-index="${i}"]', '${orderAnswers[i]}')`);
    await runJs(window, `window.__smokeClick('${stageSel} .challenge-check-btn[data-challenge-index="${i}"]')`);
    await sleep(140);
  }
  snap = await runJs(window, `(() => {
    const stage = document.querySelector('.slide-stage');
    const stored = JSON.parse(localStorage.getItem('orbit.study.v1') || '{}');
    return {
      solved: stage.querySelectorAll('.challenge-item.solved').length,
      note: window.__smokeText('.slide-complete-note'),
      completed: stored.completed ? stored.completed['std-order-ops'] === true : false,
      lessonScore: stored.scores ? stored.scores['std-order-ops'] : null,
      streak: stored.streak || null,
      stats: window.__smokeText('.study-stats')
    };
  })()`);
  check('finishing the activities slide marks the lesson done with a persisted score', snap.solved === 3 && /Lesson complete/.test(snap.note) && /Score 2\/3 first try/.test(snap.note) && snap.completed === true && snap.lessonScore && snap.lessonScore.correct === 2 && snap.lessonScore.total === 3 && snap.lessonScore.attempts === 4, JSON.stringify(snap));
  check('lesson completion is persisted with a local streak', snap.streak && snap.streak.count >= 1 && snap.streak.best >= 1 && /Streak\s+[1-9]/.test(snap.stats.replace(/\s+/g, ' ')), JSON.stringify({ streak: snap.streak, stats: snap.stats }));
  await sleep(250);
  await capturePng(window, path.join(outDir, 'study-activities-slide.png'));

  // Back to the Classroom feed: the completed lesson post shows Done and its score.
  await runJs(window, `window.__smokeClick('.back-to-lessons-btn')`);
  await sleep(200);
  snap = await runJs(window, `(() => {
    const post = document.querySelector('.class-post[data-lesson-id="std-order-ops"]');
    return {
      banner: Boolean(document.querySelector('.class-banner')),
      status: post.querySelector('.lesson-status').textContent,
      meta: post.querySelector('.lesson-meta').textContent,
      upcoming: window.__smokeText('.upcoming-body'),
      upcomingNote: window.__smokeText('.upcoming-note')
    };
  })()`);
  check('Classroom feed shows the lesson as Done and moves Upcoming to the next lesson', snap.banner === true && snap.status === 'Done' && /Score 2\/3 first try/.test(snap.meta) && /Next:/.test(snap.upcoming), JSON.stringify(snap));

  // Filter to Algebra and send the worked example from its slide to the calculator.
  await runJs(window, `window.__smokeClick('.study-filter-btn[data-study-track="algebra"]')`);
  await sleep(200);
  const algebraTitles = await runJs(window, `Array.from(document.querySelectorAll('.class-post .lesson-title')).map((el) => el.textContent)`);
  check('track filter shows only Algebra lessons', JSON.stringify(algebraTitles) === JSON.stringify(['Expanding expressions', 'Factoring expressions', 'Quadratic and cubic roots']), JSON.stringify(algebraTitles));
  await runJs(window, `window.__smokeClick('.class-post[data-lesson-id="alg-expand"] .start-lesson-btn')`);
  await sleep(200);
  await runJs(window, `window.__smokeClick('.slide-dot[data-slide-index="2"]')`);
  await sleep(220);
  const exampleSlide = await runJs(window, `({ kind: document.querySelector('.slide-stage').dataset.slideKind, hasSend: Boolean(document.querySelector('.slide-stage .send-calc-btn')) })`);
  check('slide dots jump straight to the worked example slide', exampleSlide.kind === 'example' && exampleSlide.hasSend === true, JSON.stringify(exampleSlide));
  await runJs(window, `window.__smokeClick('.slide-stage .send-calc-btn')`);
  await sleep(300);
  snap = await runJs(window, `({
    mode: document.querySelector('.mode-btn.active') ? document.querySelector('.mode-btn.active').dataset.mode : '',
    studyHidden: document.querySelector('#studyPane').hidden,
    calcVisible: !document.querySelector('#calcPane').hidden,
    algebraActive: Array.from(document.querySelectorAll('.alg-op')).filter((b) => b.classList.contains('active')).map((b) => b.dataset.op),
    expr: document.querySelector('#exprInput').value,
    exact: window.__smokeText('#resultExactText')
  })`);
  check('Send to Calculator loads the worked example into Algebra and evaluates it', snap.mode === 'algebra' && snap.studyHidden === true && snap.calcVisible === true && snap.algebraActive.includes('expand') && snap.expr === '(x+2)^3' && snap.exact === 'x³+6 · x²+12 · x+8', JSON.stringify(snap));

  // Practice view: self-check only, no typed answer box.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="study"]')`);
  await sleep(180);
  await runJs(window, `window.__smokeClick('.study-tab[data-study-tab="practice"]')`);
  await sleep(220);
  snap = await runJs(window, `({
    filters: Array.from(document.querySelectorAll('.study-filter-btn')).map((b) => b.textContent.trim()),
    difficulties: Array.from(document.querySelectorAll('.difficulty-btn')).map((b) => b.textContent.trim()),
    prompt: window.__smokeText('.practice-prompt-text'),
    hasMath: Boolean(document.querySelector('.practice-card .practice-prompt-math .katex')),
    buttons: Array.from(document.querySelectorAll('.practice-card .study-btn')).map((b) => b.textContent.trim()),
    inputs: document.querySelectorAll('.practice-card input, .practice-card textarea, .practice-card select').length,
    practiceAnswer: Boolean(document.querySelector('#practiceAnswer')),
    note: window.__smokeText('.practice-note')
  })`);
  check('Practice view has track filter, difficulties, and self-check controls with no answer input',
    JSON.stringify(snap.filters) === JSON.stringify(['All', 'Standard', 'Algebra', 'Calculus'])
    && JSON.stringify(snap.difficulties) === JSON.stringify(['Easy', 'Medium', 'Hard'])
    && Boolean(snap.prompt) && snap.hasMath === true
    && JSON.stringify(snap.buttons) === JSON.stringify(['Show Answer & Equivalent Forms', 'Send to Calculator', 'Next Problem'])
    && snap.inputs === 0 && snap.practiceAnswer === false && /on your own/i.test(snap.note),
    JSON.stringify(snap));

  // Pick Calculus / Hard to exercise long formulas and reveal the answer.
  await runJs(window, `window.__smokeClick('.study-filter-btn[data-study-track="calculus"]')`);
  await sleep(200);
  await runJs(window, `window.__smokeClick('.difficulty-btn[data-difficulty="hard"]')`);
  await sleep(250);
  const firstPrompt = await runJs(window, `window.__smokeText('.practice-prompt-text')`);
  await runJs(window, `window.__smokeClick('.practice-card [data-practice-action="reveal"]')`);
  await sleep(300);
  snap = await runJs(window, `(() => {
    const card = document.querySelector('.practice-card');
    const box = card.getBoundingClientRect();
    const lines = Array.from(card.querySelectorAll('.history-math-line'));
    const stored = JSON.parse(localStorage.getItem('orbit.study.v1') || '{}');
    const forms = Array.from(card.querySelectorAll('.practice-form'));
    return {
      answerText: window.__smokeText('.practice-answer-text'),
      answerMath: Boolean(card.querySelector('.practice-answer-math .katex')),
      steps: card.querySelectorAll('.practice-step').length,
      stepMath: Boolean(card.querySelector('.practice-step-math .katex')),
      lines: lines.length,
      linesFit: lines.every((line) => line.getBoundingClientRect().right <= box.right + 1.5),
      forms: forms.length,
      formsComplete: forms.every((form) => Boolean(form.querySelector('.practice-form-label')) && Boolean(form.querySelector('.practice-form-math')) && form.textContent.trim().length > 0),
      formsFit: forms.every((form) => form.getBoundingClientRect().right <= box.right + 1.5),
      recent: Array.isArray(stored.recent) ? stored.recent.length : 0,
      streak: stored.streak || null
    };
  })()`);
  check('Show Answer & Equivalent Forms reveals the primary answer, steps, and wrapped math that fits',
    Boolean(snap.answerText) && snap.answerMath === true && snap.steps >= 2 && snap.stepMath === true
    && snap.lines >= 1 && snap.linesFit === true && snap.formsComplete === true && snap.formsFit === true
    && snap.recent >= 1 && snap.streak && snap.streak.count >= 1,
    JSON.stringify(snap));
  await sleep(200);
  await capturePng(window, path.join(outDir, 'study-practice.png'));

  // Next Problem gives a different problem and extends the recent buffer.
  await runJs(window, `window.__smokeClick('.practice-card [data-practice-action="next"]')`);
  await sleep(250);
  snap = await runJs(window, `(() => {
    const stored = JSON.parse(localStorage.getItem('orbit.study.v1') || '{}');
    return {
      prompt: window.__smokeText('.practice-prompt-text'),
      revealed: Boolean(document.querySelector('.practice-solution')),
      recent: Array.isArray(stored.recent) ? stored.recent.length : 0,
      top: Array.isArray(stored.recent) ? stored.recent[0] : ''
    };
  })()`);
  check('Next Problem gives a different problem, hides the answer again, and extends the recent buffer',
    Boolean(snap.prompt) && snap.prompt !== firstPrompt && snap.revealed === false && snap.recent >= 2 && /calculus:hard:/.test(snap.top),
    JSON.stringify({ firstPrompt, secondPrompt: snap.prompt, revealed: snap.revealed, recent: snap.recent, top: snap.top }));

  // Find a problem that shows equivalent forms and check every form.
  let equivalentCheck = null;
  for (let attempt = 0; attempt < 10 && !equivalentCheck; attempt += 1) {
    await runJs(window, `window.__smokeClick('.practice-card [data-practice-action="reveal"]')`);
    await sleep(220);
    equivalentCheck = await runJs(window, `(() => {
      const card = document.querySelector('.practice-card');
      const box = card.getBoundingClientRect();
      const forms = Array.from(card.querySelectorAll('.practice-form'));
      if (!forms.length) return null;
      return {
        prompt: window.__smokeText('.practice-prompt-text'),
        answer: window.__smokeText('.practice-answer-text'),
        forms: forms.map((form) => ({
          label: form.querySelector('.practice-form-label').textContent,
          text: form.querySelector('.practice-form-math').textContent.trim(),
          fits: form.getBoundingClientRect().right <= box.right + 1.5
        }))
      };
    })()`);
    if (!equivalentCheck) {
      await runJs(window, `window.__smokeClick('.practice-card [data-practice-action="next"]')`);
      await sleep(200);
    }
  }
  check('revealed practice answers show equivalent or alternative forms that fit the card',
    Boolean(equivalentCheck) && equivalentCheck.forms.length >= 1 && Boolean(equivalentCheck.answer)
    && equivalentCheck.forms.every((form) => form.label && form.text && form.text !== equivalentCheck.answer && form.fits === true),
    JSON.stringify(equivalentCheck));

  // Send to Calculator opens the calculator with the practice problem and evaluates it.
  const historyBeforeSend = await runJs(window, `document.querySelectorAll('.history-card').length`);
  const sentPrompt = equivalentCheck ? equivalentCheck.prompt : firstPrompt;
  await runJs(window, `window.__smokeClick('.practice-card [data-practice-action="send"]')`);
  await sleep(349);
  snap = await runJs(window, `({
    mode: document.querySelector('.mode-btn.active') ? document.querySelector('.mode-btn.active').dataset.mode : '',
    studyHidden: document.querySelector('#studyPane').hidden,
    calcVisible: !document.querySelector('#calcPane').hidden,
    expr: document.querySelector('#exprInput').value,
    exact: window.__smokeText('#resultExactText'),
    errorHidden: document.querySelector('#resultError').hidden,
    badge: window.__smokeText('#resultBadge'),
    historyCount: document.querySelectorAll('.history-card').length,
    operator: document.querySelector('#calcOperator').value
  })`);
  check('Send to Calculator evaluates the practice problem in the calculator and saves it to History',
    snap.mode === 'calculus' && snap.studyHidden === true && snap.calcVisible === true
    && snap.expr.length > 0 && snap.errorHidden === true && snap.badge !== 'Check input'
    && Boolean(snap.exact) && snap.historyCount === historyBeforeSend + 1 && ['derivative', 'integral', 'limit'].includes(snap.operator),
    JSON.stringify({ ...snap, sentPrompt }));

  // Standard track filter in Practice switches the problem track.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="study"]')`);
  await sleep(200);
  await runJs(window, `if (!document.querySelector('.practice-card')) window.__smokeClick('.study-tab[data-study-tab="practice"]')`);
  await sleep(200);
  const beforeTrackPrompt = await runJs(window, `window.__smokeText('.practice-prompt-text')`);
  await runJs(window, `window.__smokeClick('.study-filter-btn[data-study-track="standard"]')`);
  await sleep(220);
  snap = await runJs(window, `({
    prompt: window.__smokeText('.practice-prompt-text'),
    badges: Array.from(document.querySelectorAll('.practice-card .study-track-badge')).map((b) => b.textContent),
    revealed: Boolean(document.querySelector('.practice-solution')),
    inputs: document.querySelectorAll('.practice-card input').length
  })`);
  check('Practice track filter switches to Standard problems without an answer input',
    snap.badges.includes('Standard') && snap.revealed === false && snap.inputs === 0 && Boolean(snap.prompt),
    JSON.stringify({ beforeTrackPrompt, ...snap }));

  // Back to the calculator for the remaining checks.
  await runJs(window, `window.__smokeClick('.mode-btn[data-mode="standard"]')`);
  await sleep(180);

  // 12. Clear all.
  await runJs(window, `window.__smokeClick('#clearHistoryBtn')`);
  await sleep(100);
  snap = await runJs(window, `({ count: document.querySelectorAll('.history-card').length, emptyVisible: !document.querySelector('#historyEmpty').hidden, stored: localStorage.getItem('orbit.history.v1') })`);
  check('Clear all empties history and storage', snap.count === 0 && snap.emptyVisible === true && snap.stored === '[]', JSON.stringify(snap));

  check('no console or runtime errors during the session', consoleErrors.length === 0, JSON.stringify(consoleErrors.slice(0, 3)));

  const failed = checks.filter((item) => !item.ok);
  const summary = {
    ok: failed.length === 0,
    passed: checks.length - failed.length,
    total: checks.length,
    failed,
    checks,
    screenshot: path.join(outDir, 'smoke.png'),
  };

  try {
    fs.writeFileSync(path.join(outDir, 'smoke-result.json'), JSON.stringify(summary, null, 2));
  } catch (_error) { /* the console log still reports the summary */ }

  return summary;
}

module.exports = { runSmoke };
