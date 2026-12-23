'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LESSONS,
  TRACKS,
  DIFFICULTIES,
  checkAnswer,
  generateNonRepeatingProblem,
  pushRecent,
  equivalentForms,
} = require('../src/engine/study');
const { calculate } = require('../src/engine/calculate');

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test('Study: lessons cover every track with valid worked examples and solvable challenges', () => {
  for (const track of TRACKS) {
    const count = LESSONS.filter((lesson) => lesson.track === track).length;
    assert.ok(count >= 3, `expected at least 3 lessons for ${track}, got ${count}`);
  }
  for (const lesson of LESSONS) {
    assert.ok(lesson.id && lesson.title && lesson.summary.length > 0, `lesson incomplete: ${lesson.id}`);
    assert.ok(Array.isArray(lesson.slides) && lesson.slides.length >= 2, `slides missing: ${lesson.id}`);
    for (const item of lesson.slides) {
      assert.ok(item.title && Array.isArray(item.paragraphs) && item.paragraphs.length > 0, `slide incomplete in ${lesson.id}`);
      assert.ok(Array.isArray(item.bullets), `slide bullets missing in ${lesson.id}`);
      assert.equal(typeof item.formulaTex, 'string', `slide formula missing in ${lesson.id}`);
    }
    assert.equal(lesson.slides[0].title, 'Introduction', `first slide must be Introduction in ${lesson.id}`);
    assert.equal(lesson.slides[1].title, 'Key facts', `second slide must be Key facts in ${lesson.id}`);
    assert.equal(lesson.slides[0].bullets.length + lesson.slides[0].paragraphs.length >= 2, true, `intro slide too thin in ${lesson.id}`);
    assert.ok(lesson.slides[1].bullets.length > 0 || lesson.slides[1].formulaTex, `facts slide needs facts or a formula in ${lesson.id}`);
    assert.ok(lesson.example && lesson.example.promptTex && lesson.example.request, `example incomplete: ${lesson.id}`);
    const exampleResult = calculate(lesson.example.request);
    assert.equal(exampleResult.ok, true, `example failed for ${lesson.id}: ${exampleResult.error}`);
    assert.ok(lesson.challenges.length >= 2, `challenge set too small for ${lesson.id}`);

    for (const item of lesson.challenges) {
      assert.ok(item.prompt && item.promptTex && item.answer !== undefined, `challenge incomplete in ${lesson.id}`);
      if (item.kind === 'set') {
        const listed = item.answer.map((value) => `x = ${value}`).join(', ');
        assert.equal(checkAnswer(listed, item.answer, 'set'), true, `set answer rejected in ${lesson.id}: ${item.prompt}`);
        assert.equal(checkAnswer(item.answer.slice().reverse().join(', '), item.answer, 'set'), true, `reordered set rejected in ${lesson.id}: ${item.prompt}`);
        assert.equal(checkAnswer(String(item.answer[0]), item.answer, 'set'), false, `partial set accepted in ${lesson.id}: ${item.prompt}`);
      } else {
        const kind = item.kind || 'expr';
        assert.equal(checkAnswer(String(item.answer), item.answer, kind), true, `answer rejected in ${lesson.id}: ${item.prompt}`);
        assert.equal(checkAnswer('424242', item.answer, kind), false, `wrong answer accepted in ${lesson.id}: ${item.prompt}`);
        if (kind === 'antiderivative') {
          assert.equal(checkAnswer(`${item.answer} + C`, item.answer, 'antiderivative'), true, `+ C rejected in ${lesson.id}: ${item.prompt}`);
          assert.equal(checkAnswer(`${item.answer} + 7`, item.answer, 'antiderivative'), true, `constant rejected in ${lesson.id}: ${item.prompt}`);
        }
      }
    }
  }
});

test('Study: practice generators avoid repeats and produce valid answers across tracks and difficulties', () => {
  for (const track of TRACKS) {
    for (const difficulty of DIFFICULTIES) {
      const rng = seeded(1000 + track.length * 37 + difficulty.length * 91);
      let recent = [];
      let last = null;
      const signatures = [];

      for (let index = 0; index < 45; index += 1) {
        const problem = generateNonRepeatingProblem(track, difficulty, recent, rng);
        assert.ok(problem, `no problem generated for ${track}/${difficulty} #${index}`);
        assert.equal(problem.track, track, `wrong track: ${problem.signature}`);
        assert.equal(problem.difficulty, difficulty, `wrong difficulty: ${problem.signature}`);
        assert.ok(problem.prompt && problem.promptTex, `missing prompt: ${problem.signature}`);
        assert.ok(Array.isArray(problem.steps) && problem.steps.length >= 2, `missing steps: ${problem.signature}`);
        assert.ok(!recent.includes(problem.signature), `repeated a recent problem in ${track}/${difficulty}: ${problem.signature}`);
        assert.notEqual(problem.signature, last, `back-to-back repeat in ${track}/${difficulty}`);

        const kind = problem.kind || 'expr';
        assert.equal(checkAnswer(String(problem.answer), problem.answer, kind), true, `own answer rejected: ${problem.signature} => ${problem.answer}`);
        if (kind === 'expr' && !/Infinity/.test(problem.answer)) {
          assert.equal(checkAnswer(`(${problem.answer})`, problem.answer, kind), true, `parenthesized answer rejected: ${problem.signature}`);
          assert.equal(checkAnswer(`0 + ${problem.answer}`, problem.answer, kind), true, `equivalent form rejected: ${problem.signature}`);
          assert.equal(checkAnswer('424242', problem.answer, kind), false, `wrong answer accepted: ${problem.signature}`);
        } else if (kind === 'antiderivative') {
          assert.equal(checkAnswer(`${problem.answer} + C`, problem.answer, kind), true, `+ C rejected: ${problem.signature}`);
          assert.equal(checkAnswer(`${problem.answer} + 5`, problem.answer, kind), true, `constant rejected: ${problem.signature}`);
          assert.equal(checkAnswer('424242', problem.answer, kind), false, `wrong antiderivative accepted: ${problem.signature}`);
        } else if (kind === 'set') {
          const shuffled = problem.answer.slice().reverse().map((value) => `x = ${value}`).join(', ');
          assert.equal(checkAnswer(shuffled, problem.answer, 'set'), true, `reordered roots rejected: ${problem.signature}`);
          assert.equal(checkAnswer(String(problem.answer[0]), problem.answer, 'set'), false, `partial roots accepted: ${problem.signature}`);
        } else {
          assert.equal(checkAnswer('424242', problem.answer, kind), false, `wrong answer accepted: ${problem.signature}`);
        }

        recent = pushRecent(recent, problem.signature, 10);
        last = problem.signature;
        signatures.push(problem.signature);
      }

      assert.ok(new Set(signatures).size >= Math.ceil(signatures.length * 0.6), `not enough variety for ${track}/${difficulty}`);
    }
  }
});

test('Study: equivalence checking accepts equivalent forms in every difficulty', () => {
  assert.equal(checkAnswer('0.5', '1/2'), true);
  assert.equal(checkAnswer('2/4', '1/2'), true);
  assert.equal(checkAnswer('3(x+1)', '3x+3'), true);
  assert.equal(checkAnswer('(x+2)(x+3)', 'x^2+5x+6'), true);
  assert.equal(checkAnswer('x^2+5x+6', '(x+2)(x+3)'), true);
  assert.equal(checkAnswer('5 cos(5x)', '5*cos(5*x)'), true);
  assert.equal(checkAnswer('sqrt(50)', '5*sqrt(2)'), true);
  assert.equal(checkAnswer('∞', 'Infinity'), true);
  assert.equal(checkAnswer('-∞', '-Infinity'), true);
  assert.equal(checkAnswer('Inf', '-Infinity'), false);
  assert.equal(checkAnswer('x = 3, 2', ['2', '3'], 'set'), true);
  assert.equal(checkAnswer('x = 2, 2', ['2', '3'], 'set'), false);
  assert.equal(checkAnswer('3x^3', 'x^4'), false);
  assert.equal(checkAnswer('', '5'), false);

  const rng = seeded(7);
  const easy = generateNonRepeatingProblem('standard', 'easy', [], rng);
  const medium = generateNonRepeatingProblem('algebra', 'medium', [], rng);
  const hard = generateNonRepeatingProblem('calculus', 'hard', [], rng);
  assert.ok(easy && medium && hard);
  for (const problem of [easy, medium, hard]) {
    const kind = problem.kind || 'expr';
    if (kind === 'expr') {
      assert.equal(checkAnswer(`${problem.answer} + 0`, problem.answer, kind), true, `easy/medium/hard equivalent form: ${problem.signature}`);
    }
  }
});

function engineMatchesInStudyAnswer(result, answer, kind) {
  if (kind === 'set') return checkAnswer(result.simplified_result, answer, 'set');
  if (kind === 'antiderivative') {
    return /\+C$/.test(result.simplified_result) && checkAnswer(String(answer), result.simplified_result.replace(/\+C$/, ''), 'antiderivative');
  }
  return checkAnswer(result.simplified_result, String(answer), 'expr');
}

test('Study: every lesson example and challenge answer key matches the symbolic engine', () => {
  for (const lesson of LESSONS) {
    const exampleResult = calculate(lesson.example.request);
    assert.equal(exampleResult.ok, true, `example failed in ${lesson.id}: ${exampleResult.error}`);
    assert.equal(lesson.example.resultText, exampleResult.simplified_text, `example resultText mismatch in ${lesson.id}`);

    for (const item of lesson.challenges) {
      assert.ok(item.request, `challenge has no calculator request in ${lesson.id}: ${item.prompt}`);
      const result = calculate(item.request);
      assert.equal(result.ok, true, `challenge engine failed in ${lesson.id}: ${item.prompt} (${result.error})`);
      const kind = item.kind || 'expr';
      assert.equal(engineMatchesInStudyAnswer(result, item.answer, kind), true,
        `challenge answer key mismatch in ${lesson.id}: ${item.prompt} | engine ${result.simplified_result} | key ${JSON.stringify(item.answer)}`);
    }
  }
});

test('Study: every practice generator carries a verified calculator request and equivalent forms', () => {
  const seenLabels = new Set();
  for (const track of TRACKS) {
    for (const difficulty of DIFFICULTIES) {
      const rng = seeded(4000 + track.length * 53 + difficulty.length * 19);
      let recent = [];
      for (let index = 0; index < 30; index += 1) {
        const problem = generateNonRepeatingProblem(track, difficulty, recent, rng);
        assert.ok(problem, `no problem for ${track}/${difficulty}`);
        assert.ok(problem.request, `missing calculator request: ${problem.signature}`);
        const result = calculate(problem.request);
        assert.equal(result.ok, true, `request failed: ${problem.signature} (${result.error})`);
        const kind = problem.kind || 'expr';
        assert.equal(engineMatchesInStudyAnswer(result, problem.answer, kind), true,
          `generator mismatch: ${problem.signature} | engine ${result.simplified_result} | key ${problem.answer}`);

        assert.ok(Array.isArray(problem.equivalents), `equivalents missing: ${problem.signature}`);
        for (const form of problem.equivalents) {
          assert.ok(form.label && form.text, `equivalent form incomplete: ${problem.signature}`);
          assert.notEqual(form.text, String(problem.answer), `equivalent repeats the primary answer: ${problem.signature}`);
          seenLabels.add(form.label);
          if (kind === 'set') {
            for (const root of problem.answer) assert.ok(form.text.includes(String(root)), `set form missing root ${root}: ${problem.signature}`);
          } else if (/Infinity/.test(String(problem.answer))) {
            assert.match(form.text, /∞|Inf/, `infinity form invalid: ${problem.signature}`);
          } else {
            const value = kind === 'antiderivative' ? form.text.replace(/\+\s*C\s*$/i, '') : form.text;
            assert.equal(checkAnswer(value, String(problem.answer), kind), true,
              `equivalent form is not equal to the primary answer: ${problem.signature} | ${form.label} ${form.text} | ${problem.answer}`);
          }
        }
        recent = pushRecent(recent, problem.signature, 24);
      }
    }
  }
  // The generator must produce the different equivalent-form kinds requested.
  for (const label of ['Factored form', 'Expanded form', 'Unreduced fraction', 'Un-simplified radical', 'Decimal (S<=>D)', 'Without the constant (+C omitted)', 'Different constant (+5)', 'Set notation', 'Infinity symbol']) {
    assert.ok(seenLabels.has(label), `expected equivalent forms labeled ${label}`);
  }
});

test('Study: equivalent forms cover fractions, radicals, sets, infinity, and antiderivatives', () => {
  const fraction = equivalentForms({ kind: 'expr', answer: '5/4' });
  assert.ok(fraction.some((form) => form.label === 'Decimal (S<=>D)' && form.text === '1.25'));
  assert.ok(fraction.some((form) => form.label === 'Unreduced fraction' && form.text === '10/8'));

  const radical = equivalentForms({ kind: 'expr', answer: '3*5^(1/2)' });
  assert.ok(radical.some((form) => form.label === 'Un-simplified radical' && form.text === 'sqrt(45)'));
  assert.ok(radical.some((form) => form.label === 'Decimal (S<=>D)' && /^6\.708/.test(form.text)));

  const polynomial = equivalentForms({ kind: 'expr', answer: 'x^2+5*x+6' });
  assert.ok(polynomial.some((form) => form.label === 'Factored form' && form.text === '(x+2)*(x+3)'));
  const factored = equivalentForms({ kind: 'expr', answer: '(x+2)*(x+3)' });
  assert.ok(factored.some((form) => form.label === 'Expanded form' && form.text === 'x^2+5*x+6'));

  const roots = equivalentForms({ kind: 'set', answer: ['2', '3'] });
  assert.deepEqual(roots.map((form) => form.text), ['x = 2, 3', '{2, 3}']);

  const infinity = equivalentForms({ kind: 'expr', answer: '-Infinity' });
  assert.ok(infinity.some((form) => form.text === '-∞'));
  assert.ok(infinity.some((form) => form.text === '-Inf'));

  const anti = equivalentForms({ kind: 'antiderivative', answer: 'x^4-2*x+C' });
  assert.ok(anti.some((form) => form.label === 'Different constant (+5)'));
  for (const form of anti) {
    const bare = form.text.replace(/\+\s*C\s*$/i, '');
    assert.equal(checkAnswer(bare, 'x^4-2*x', 'antiderivative'), true, `antiderivative form not equivalent: ${form.text}`);
  }
});

 test('Study: practice generators never show an integer as its own decimal form', () => {
  const forms = equivalentForms({ kind: 'expr', answer: '14' });
  assert.equal(forms.length, 0);
});

