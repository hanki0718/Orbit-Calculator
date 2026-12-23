import { prettifyInput } from '../engine/normalize.js';
import {
  LESSONS,
  TRACKS,
  DIFFICULTIES,
  checkAnswer,
  generateNonRepeatingProblem,
  pushRecent,
} from '../engine/study.js';

const STUDY_KEY = 'orbit.study.v1';
const RECENT_LIMIT = 24;
const TRACK_LABELS = { standard: 'Standard', algebra: 'Algebra', calculus: 'Calculus' };
const DIFFICULTY_LABELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function dayString(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dayNumber(date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

function defaultData() {
  return {
    completed: {},
    scores: {},
    streak: { count: 0, best: 0, lastDay: '' },
    recent: [],
  };
}

function loadData(storage) {
  const base = defaultData();
  try {
    const raw = storage && typeof storage.getItem === 'function' ? storage.getItem(STUDY_KEY) : null;
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    const data = defaultData();
    if (parsed.completed && typeof parsed.completed === 'object') {
      for (const lesson of LESSONS) {
        if (parsed.completed[lesson.id] === true) data.completed[lesson.id] = true;
      }
    }
    if (parsed.scores && typeof parsed.scores === 'object') {
      for (const lesson of LESSONS) {
        const score = parsed.scores[lesson.id];
        if (score && Number.isFinite(Number(score.correct)) && Number.isFinite(Number(score.total))) {
          data.scores[lesson.id] = {
            correct: Number(score.correct),
            total: Number(score.total),
            attempts: Number(score.attempts) || Number(score.total),
          };
        }
      }
    }
    if (parsed.streak && typeof parsed.streak === 'object') {
      data.streak = {
        count: Math.max(0, Number(parsed.streak.count) || 0),
        best: Math.max(0, Number(parsed.streak.best) || 0),
        lastDay: typeof parsed.streak.lastDay === 'string' ? parsed.streak.lastDay : '',
      };
    }
    if (Array.isArray(parsed.recent)) {
      data.recent = parsed.recent.filter((item) => typeof item === 'string').slice(0, RECENT_LIMIT);
    }
    return data;
  } catch (_error) {
    return base;
  }
}

function saveData(storage, data) {
  try {
    if (storage && typeof storage.setItem === 'function') storage.setItem(STUDY_KEY, JSON.stringify(data));
  } catch (_error) {
    // Study progress must still work in memory when storage is unavailable.
  }
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function createStudyView({ container, renderWrappedMath, fit, storage, onSendToCalculator }) {
  let data = loadData(storage);
  const ui = {
    view: 'lessons',
    lessonTrack: 'standard',
    practiceTrack: 'all',
    difficulty: 'easy',
    activeLessonId: null,
    slideIndex: 0,
    challengeDrafts: {},
    challengeFeedback: {},
    challengeAttempts: {},
    practice: null,
    practiceRevealed: false,
    practiceLogged: false,
  };

  function recordActivity() {
    const now = new Date();
    const today = dayString(now);
    if (data.streak.lastDay === today) return;
    if (data.streak.lastDay) {
      const [y, m, d] = data.streak.lastDay.split('-').map(Number);
      const last = new Date(y, (m || 1) - 1, d || 1);
      const gap = dayNumber(now) - dayNumber(last);
      data.streak.count = gap === 1 ? data.streak.count + 1 : 1;
    } else {
      data.streak.count = 1;
    }
    data.streak.best = Math.max(data.streak.best, data.streak.count);
    data.streak.lastDay = today;
    saveData(storage, data);
  }

  function completedLessons() {
    return LESSONS.filter((lesson) => data.completed[lesson.id]).length;
  }

  function mathBlock(tex, fallback = '', className = '') {
    const block = makeEl('div', `study-math ${className}`.trim());
    renderWrappedMath(block, tex, fallback);
    return block;
  }

  function streakLabel() {
    const count = data.streak.count;
    return `${plural(count, 'day')}`;
  }

  /* --------------------------- Practice helpers --------------------------- */

  function nextProblem() {
    const problem = generateNonRepeatingProblem(ui.practiceTrack, ui.difficulty, data.recent);
    if (problem) {
      data.recent = pushRecent(data.recent, problem.signature, RECENT_LIMIT);
      saveData(storage, data);
    }
    return problem;
  }

  function resetPractice() {
    ui.practiceRevealed = false;
    ui.practiceLogged = false;
  }

  function ensurePractice() {
    if (!ui.practice) ui.practice = nextProblem();
  }

  /* ------------------------------- Checking ------------------------------- */

  function lessonKey(lessonId, index) {
    return `${lessonId}:${index}`;
  }

  function checkChallenge(lessonId, index) {
    const lesson = LESSONS.find((item) => item.id === lessonId);
    if (!lesson) return;
    const item = lesson.challenges[index];
    const key = lessonKey(lessonId, index);
    if (ui.challengeFeedback[key] && ui.challengeFeedback[key].status === 'correct') return;

    const draft = String(ui.challengeDrafts[key] || '').trim();
    if (!draft) {
      ui.challengeFeedback[key] = { status: 'wrong', message: 'Type an answer first.' };
      render();
      return;
    }
    ui.challengeAttempts[key] = (ui.challengeAttempts[key] || 0) + 1;
    const kind = item.kind || 'expr';
    const ok = checkAnswer(draft, item.answer, kind);
    if (ok) {
      ui.challengeFeedback[key] = { status: 'correct', message: 'Correct' };
    } else {
      ui.challengeFeedback[key] = { status: 'wrong', message: 'Not yet. Check your work and try again.' };
    }

    const allSolved = lesson.challenges.every((_entry, i) => {
      const feedback = ui.challengeFeedback[lessonKey(lessonId, i)];
      return feedback && feedback.status === 'correct';
    });
    if (allSolved && !data.completed[lessonId]) {
      const firstTry = lesson.challenges.reduce((total, _entry, i) => (
        total + ((ui.challengeAttempts[lessonKey(lessonId, i)] || 1) === 1 ? 1 : 0)
      ), 0);
      const attempts = lesson.challenges.reduce((total, _entry, i) => total + (ui.challengeAttempts[lessonKey(lessonId, i)] || 0), 0);
      data.completed[lessonId] = true;
      data.scores[lessonId] = { correct: firstTry, total: lesson.challenges.length, attempts };
      recordActivity();
      saveData(storage, data);
    }
    render();
  }

  function revealPractice() {
    ensurePractice();
    if (!ui.practice) return;
    ui.practiceRevealed = true;
    if (!ui.practiceLogged) {
      ui.practiceLogged = true;
      recordActivity();
    }
    render();
  }

  function sendPracticeToCalculator() {
    ensurePractice();
    if (!ui.practice || !ui.practice.request) return;
    if (typeof onSendToCalculator === 'function') onSendToCalculator(ui.practice.request);
  }

  function newPracticeProblem() {
    ui.practice = nextProblem();
    resetPractice();
    render();
  }

  /* -------------------------------- Rendering ------------------------------ */

  function renderHeader(inner) {
    const head = makeEl('div', 'study-head');
    const tabs = makeEl('div', 'segmented study-subnav');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Study view');
    for (const [view, label] of [['lessons', 'Lessons'], ['practice', 'Practice']]) {
      const button = makeEl('button', `seg-btn study-tab${ui.view === view ? ' active' : ''}`, label);
      button.type = 'button';
      button.dataset.studyTab = view;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', ui.view === view ? 'true' : 'false');
      tabs.appendChild(button);
    }
    head.appendChild(tabs);

    const stats = makeEl('div', 'study-stats');
    const lessonsStat = makeEl('span', 'study-stat');
    lessonsStat.append('Lessons ', makeEl('b', null, `${completedLessons()}/${LESSONS.length}`));
    const streakStat = makeEl('span', 'study-stat');
    streakStat.append('Streak ', makeEl('b', null, streakLabel()));
    const bestStat = makeEl('span', 'study-stat');
    bestStat.append('Best ', makeEl('b', null, plural(data.streak.best, 'day')));
    stats.append(lessonsStat, streakStat, bestStat);
    head.appendChild(stats);
    inner.appendChild(head);
  }

  function renderTrackFilter(inner, { includeAll }) {
    const row = makeEl('div', 'study-filter-row');
    const label = makeEl('span', 'study-filter-label', 'Track');
    row.appendChild(label);
    const group = makeEl('div', 'segmented');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Track filter');
    const options = includeAll ? ['all', ...TRACKS] : TRACKS;
    for (const track of options) {
      const active = includeAll ? ui.practiceTrack === track : ui.lessonTrack === track;
      const button = makeEl('button', `seg-btn study-filter-btn${active ? ' active' : ''}`, track === 'all' ? 'All' : TRACK_LABELS[track]);
      button.type = 'button';
      button.dataset.studyTrack = track;
      button.dataset.includeAll = includeAll ? 'true' : 'false';
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      group.appendChild(button);
    }
    row.appendChild(group);
    inner.appendChild(row);
  }

  /** Lesson slides: built-in intro and facts slides, then the worked example and activities. */
  function lessonSlides(lesson) {
    return [
      ...lesson.slides.map((item) => ({ ...item, kind: 'content' })),
      { kind: 'example', title: 'Worked example' },
      { kind: 'activities', title: 'Activities' },
    ];
  }

  const POST_ICON_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 3h9l3 3v15H6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 9h6M9 12h6M9 15h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const BANNER_ART_SVG = '<svg viewBox="0 0 220 120" width="220" height="120" aria-hidden="true"><rect x="18" y="22" width="118" height="82" rx="12" fill="#1D2429" stroke="#84CC16" stroke-opacity="0.55" stroke-width="2"/><rect x="34" y="40" width="72" height="9" rx="4.5" fill="#84CC16"/><rect x="34" y="58" width="86" height="7" rx="3.5" fill="#3A464E"/><rect x="34" y="74" width="58" height="7" rx="3.5" fill="#3A464E"/><rect x="126" y="44" width="74" height="52" rx="10" fill="#2A333A" stroke="#A3E635" stroke-opacity="0.35" stroke-width="2"/><circle cx="154" cy="62" r="5" fill="#84CC16"/><rect x="142" y="76" width="42" height="6" rx="3" fill="#3A464E"/><path d="M96 104 L120 104 L120 118 Z" fill="#1D2429"/></svg>';

  function renderClassBanner(inner) {
    const banner = makeEl('section', 'class-banner');
    const text = makeEl('div', 'class-banner-text');
    text.appendChild(makeEl('div', 'class-banner-kicker', 'Orbit Classroom'));
    text.appendChild(makeEl('h2', 'class-banner-title', 'Mathematics — Study Slides'));
    text.appendChild(makeEl('p', 'class-banner-sub', 'Standard · Algebra · Calculus. Read the slides, follow the worked example, then finish the activities at the end of each lesson.'));
    banner.appendChild(text);
    const art = makeEl('div', 'class-banner-art');
    art.innerHTML = BANNER_ART_SVG;
    banner.appendChild(art);
    inner.appendChild(banner);
  }

  function renderLessons(inner) {
    renderClassBanner(inner);
    const lessons = LESSONS.filter((lesson) => lesson.track === ui.lessonTrack);
    const trackLessons = LESSONS.filter((lesson) => lesson.track === ui.lessonTrack);
    const trackDone = lessons.filter((lesson) => data.completed[lesson.id]).length;
    const nextLesson = lessons.find((lesson) => !data.completed[lesson.id]) || null;

    const layout = makeEl('div', 'classroom-layout');
    const side = makeEl('aside', 'classroom-side');

    const upcoming = makeEl('div', 'upcoming-card');
    upcoming.appendChild(makeEl('h3', 'upcoming-title', 'Upcoming'));
    upcoming.appendChild(makeEl('p', 'upcoming-body', nextLesson
      ? `Next: ${nextLesson.title}`
      : `All ${TRACK_LABELS[ui.lessonTrack]} lessons are complete. Review any lesson or try Practice.`));
    upcoming.appendChild(makeEl('p', 'upcoming-note', nextLesson
      ? `${lessonSlides(nextLesson).length} slides · ${nextLesson.challenges.length} activities`
      : 'No work due soon!'));
    if (nextLesson) {
      const go = makeEl('button', 'upcoming-link start-lesson-btn', 'Open next lesson');
      go.type = 'button';
      go.dataset.startLesson = nextLesson.id;
      upcoming.appendChild(go);
    }
    side.appendChild(upcoming);

    const progress = makeEl('div', 'upcoming-card class-summary');
    progress.appendChild(makeEl('h3', 'upcoming-title', 'Class progress'));
    progress.appendChild(makeEl('p', 'upcoming-body', `${TRACK_LABELS[ui.lessonTrack]}: ${trackDone} of ${lessons.length} lessons complete.`));
    progress.appendChild(makeEl('p', 'upcoming-note', `Streak: ${streakLabel()} · Best: ${plural(data.streak.best, 'day')}`));
    side.appendChild(progress);
    layout.appendChild(side);

    const stream = makeEl('div', 'classroom-stream');
    renderTrackFilter(stream, { includeAll: false });
    stream.appendChild(makeEl('div', 'study-section-note', `${trackDone} of ${lessons.length} ${TRACK_LABELS[ui.lessonTrack]} lessons complete. Open a lesson to study its slides and finish the activities at the end.`));

    const feed = makeEl('div', 'class-feed');
    for (const lesson of lessons) {
      const done = Boolean(data.completed[lesson.id]);
      const score = data.scores[lesson.id];
      const lessonNumber = trackLessons.indexOf(lesson) + 1;
      const post = makeEl('article', `lesson-card lesson-list-card class-post${done ? ' done' : ''}`);
      post.dataset.lessonId = lesson.id;

      const icon = makeEl('span', 'post-icon');
      icon.innerHTML = POST_ICON_SVG;
      post.appendChild(icon);

      const body = makeEl('div', 'post-body');
      body.appendChild(makeEl('div', 'post-kicker', 'Orbit Classroom posted a new material'));
      const titleRow = makeEl('div', 'lesson-head');
      titleRow.appendChild(makeEl('h3', 'lesson-title', lesson.title));
      titleRow.appendChild(makeEl('span', `lesson-status${done ? ' done' : ''}`, done ? 'Done' : 'Not started'));
      body.appendChild(titleRow);
      body.appendChild(makeEl('p', 'lesson-text post-text', lesson.slides[0].paragraphs[0]));
      const metaLine = makeEl('div', 'lesson-meta', `Lesson ${lessonNumber} · ${TRACK_LABELS[ui.lessonTrack]} · Material · ${lessonSlides(lesson).length} slides · ${lesson.challenges.length} activities`);
      if (done && score) {
        metaLine.appendChild(document.createTextNode(' · '));
        metaLine.appendChild(makeEl('span', 'lesson-score', `Score ${score.correct}/${score.total} first try`));
      }
      body.appendChild(metaLine);
      post.appendChild(body);

      const actions = makeEl('div', 'post-actions');
      const start = makeEl('button', 'start-lesson-btn study-btn primary', done ? 'Review' : 'Open');
      start.type = 'button';
      start.dataset.startLesson = lesson.id;
      actions.appendChild(start);
      post.appendChild(actions);
      feed.appendChild(post);
    }
    stream.appendChild(feed);
    layout.appendChild(stream);
    inner.appendChild(layout);
  }

  function challengeItem(lesson, item, index) {
    const key = lessonKey(lesson.id, index);
    const feedback = ui.challengeFeedback[key];
    const solved = feedback && feedback.status === 'correct';
    const row = makeEl('div', `challenge-item${solved ? ' solved' : ''}`);
    row.appendChild(makeEl('div', 'challenge-prompt', item.prompt));
    row.appendChild(mathBlock(item.promptTex, item.prompt, 'challenge-math'));

    const controls = makeEl('div', 'answer-row');
    const input = makeEl('input', 'answer-input challenge-input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = item.kind === 'set' ? 'Roots, like 2, 3' : 'Your answer';
    input.dataset.challengeLesson = lesson.id;
    input.dataset.challengeIndex = String(index);
    input.setAttribute('aria-label', `Answer for activity ${index + 1} in ${lesson.title}`);
    input.value = ui.challengeDrafts[key] || '';
    input.disabled = solved;
    controls.appendChild(input);

    const checkBtn = makeEl('button', 'study-btn challenge-check-btn', solved ? 'Solved' : 'Check');
    checkBtn.type = 'button';
    checkBtn.dataset.checkChallenge = lesson.id;
    checkBtn.dataset.challengeIndex = String(index);
    checkBtn.disabled = solved;
    controls.appendChild(checkBtn);
    row.appendChild(controls);

    if (feedback) {
      row.appendChild(makeEl('div', `answer-feedback ${feedback.status}`, feedback.status === 'correct' ? '✓ Correct' : feedback.message));
    }
    return row;
  }

  function renderLessonSlides(inner, lesson) {
    const slides = lessonSlides(lesson);
    const total = slides.length;
    const index = Math.max(0, Math.min(total - 1, ui.slideIndex));
    ui.slideIndex = index;
    const current = slides[index];
    const done = Boolean(data.completed[lesson.id]);
    const score = data.scores[lesson.id];

    const top = makeEl('div', 'slide-topbar');
    const back = makeEl('button', 'study-btn back-to-lessons-btn', '← All lessons');
    back.type = 'button';
    back.dataset.backToLessons = 'true';
    top.appendChild(back);
    top.appendChild(makeEl('span', 'study-track-badge', TRACK_LABELS[lesson.track]));
    top.appendChild(makeEl('span', 'slide-lesson-title', lesson.title));
    top.appendChild(makeEl('span', 'slide-counter', `Slide ${index + 1} of ${total}`));
    inner.appendChild(top);

    const stage = makeEl('section', 'slide-stage');
    stage.dataset.slideKind = current.kind;
    stage.dataset.lessonId = lesson.id;
    const kicker = current.kind === 'content'
      ? `${TRACK_LABELS[lesson.track]} · Lesson slide`
      : current.kind === 'example' ? 'Worked example' : 'Activities';
    stage.appendChild(makeEl('div', 'slide-kicker', kicker));

    if (current.kind === 'content') {
      stage.appendChild(makeEl('h2', 'slide-title', current.title));
      for (const paragraph of current.paragraphs) stage.appendChild(makeEl('p', 'slide-text', paragraph));
      if (current.bullets.length) {
        const list = makeEl('ul', 'slide-bullets');
        for (const bullet of current.bullets) list.appendChild(makeEl('li', null, bullet));
        stage.appendChild(list);
      }
      if (current.formulaTex) {
        const formula = makeEl('div', 'slide-formula');
        formula.appendChild(mathBlock(current.formulaTex, '', 'slide-formula-math'));
        stage.appendChild(formula);
      }
    } else if (current.kind === 'example') {
      stage.appendChild(makeEl('h2', 'slide-title', 'Worked example'));
      stage.appendChild(makeEl('p', 'slide-text', lesson.example.statement));
      stage.appendChild(mathBlock(lesson.example.promptTex, lesson.example.statement, 'slide-example-math'));
      stage.appendChild(makeEl('div', 'lesson-example-result', `Result: ${lesson.example.resultText}`));
      const actions = makeEl('div', 'slide-actions');
      const sendBtn = makeEl('button', 'send-calc-btn', 'Send to Calculator');
      sendBtn.type = 'button';
      sendBtn.dataset.sendExample = lesson.id;
      actions.appendChild(sendBtn);
      stage.appendChild(actions);
    } else {
      stage.appendChild(makeEl('h2', 'slide-title', 'Challenge set'));
      stage.appendChild(makeEl('p', 'slide-text', 'Solve every activity below to mark this lesson done.'));
      const bannerText = done
        ? `✓ Lesson complete${score ? ` — Score ${score.correct}/${score.total} first try` : ''}`
        : `Solve all ${lesson.challenges.length} activities to complete this lesson.`;
      stage.appendChild(makeEl('div', `slide-complete-note${done ? ' done' : ''}`, bannerText));
      const set = makeEl('div', 'lesson-challenges slide-activities');
      lesson.challenges.forEach((item, i) => set.appendChild(challengeItem(lesson, item, i)));
      stage.appendChild(set);
    }
    inner.appendChild(stage);

    const footer = makeEl('div', 'slide-footer');
    const dots = makeEl('div', 'slide-dots');
    slides.forEach((item, i) => {
      const dot = makeEl('button', `slide-dot${i === index ? ' active' : ''}${item.kind === 'activities' ? ' activity' : ''}`);
      dot.type = 'button';
      dot.dataset.slideIndex = String(i);
      dot.setAttribute('aria-label', `Go to slide ${i + 1}: ${item.title}`);
      dot.setAttribute('aria-current', i === index ? 'step' : 'false');
      dots.appendChild(dot);
    });
    footer.appendChild(dots);

    const nav = makeEl('div', 'slide-nav');
    const prev = makeEl('button', 'study-btn slide-nav-btn', 'Previous');
    prev.type = 'button';
    prev.dataset.slideNav = 'prev';
    prev.disabled = index === 0;
    nav.appendChild(prev);
    const next = makeEl('button', 'study-btn primary slide-nav-btn', 'Next');
    next.type = 'button';
    next.dataset.slideNav = 'next';
    next.disabled = index === total - 1;
    nav.appendChild(next);
    if (index === total - 1 && done) {
      const finish = makeEl('button', 'study-btn back-to-lessons-btn', 'Back to lessons');
      finish.type = 'button';
      finish.dataset.backToLessons = 'true';
      nav.appendChild(finish);
    }
    footer.appendChild(nav);
    inner.appendChild(footer);
  }

  function renderSolution(inner, problem) {
    const solution = makeEl('div', 'practice-solution');
    solution.appendChild(makeEl('div', 'lesson-block-label', 'Primary answer'));
    solution.appendChild(mathBlock(problem.answerTex, problem.answerText, 'practice-answer-math'));
    solution.appendChild(makeEl('div', 'practice-answer-text', problem.answerText));

    const forms = Array.isArray(problem.equivalents) ? problem.equivalents : [];
    if (forms.length) {
      solution.appendChild(makeEl('div', 'lesson-block-label', 'Equivalent and alternative forms'));
      const formList = makeEl('ul', 'practice-forms');
      for (const form of forms) {
        const item = makeEl('li', 'practice-form');
        item.appendChild(makeEl('span', 'practice-form-label', form.label));
        item.appendChild(mathBlock(form.tex, form.text, 'practice-form-math'));
        formList.appendChild(item);
      }
      solution.appendChild(formList);
    }

    solution.appendChild(makeEl('div', 'lesson-block-label', 'Step summary'));
    const list = makeEl('ol', 'practice-steps');
    for (const step of problem.steps) {
      const li = makeEl('li', 'practice-step');
      li.appendChild(makeEl('div', 'practice-step-title', step.title));
      li.appendChild(mathBlock(step.tex, '', 'practice-step-math'));
      list.appendChild(li);
    }
    solution.appendChild(list);
    inner.appendChild(solution);
  }

  function renderPractice(inner) {
    renderTrackFilter(inner, { includeAll: true });

    const diffRow = makeEl('div', 'study-filter-row');
    diffRow.appendChild(makeEl('span', 'study-filter-label', 'Difficulty'));
    const group = makeEl('div', 'segmented');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Difficulty');
    for (const level of DIFFICULTIES) {
      const button = makeEl('button', `seg-btn difficulty-btn${ui.difficulty === level ? ' active' : ''}`, DIFFICULTY_LABELS[level]);
      button.type = 'button';
      button.dataset.difficulty = level;
      button.setAttribute('aria-pressed', ui.difficulty === level ? 'true' : 'false');
      group.appendChild(button);
    }
    diffRow.appendChild(group);
    inner.appendChild(diffRow);

    ensurePractice();
    const problem = ui.practice;
    const card = makeEl('article', 'practice-card');
    if (!problem) {
      card.appendChild(makeEl('p', 'lesson-text', 'Could not generate a problem. Choose another track or difficulty.'));
      inner.appendChild(card);
      return;
    }

    const head = makeEl('div', 'lesson-head');
    head.appendChild(makeEl('span', 'study-track-badge', TRACK_LABELS[problem.track]));
    head.appendChild(makeEl('span', 'study-track-badge alt', DIFFICULTY_LABELS[problem.difficulty]));
    head.appendChild(makeEl('h3', 'lesson-title', 'Practice problem'));
    card.appendChild(head);
    card.appendChild(makeEl('p', 'practice-prompt-text', prettifyInput(problem.prompt)));
    card.appendChild(mathBlock(problem.promptTex, problem.prompt, 'practice-prompt-math'));

    card.appendChild(makeEl('p', 'practice-note', 'Solve the problem on your own first. Then show the answer and equivalent forms to check your work.'));

    const controls = makeEl('div', 'answer-row practice-answer-row');
    const revealBtn = makeEl('button', 'study-btn primary', 'Show Answer & Equivalent Forms');
    revealBtn.type = 'button';
    revealBtn.dataset.practiceAction = 'reveal';
    revealBtn.setAttribute('aria-expanded', ui.practiceRevealed ? 'true' : 'false');
    controls.appendChild(revealBtn);
    const sendBtn = makeEl('button', 'study-btn', 'Send to Calculator');
    sendBtn.type = 'button';
    sendBtn.dataset.practiceAction = 'send';
    sendBtn.disabled = !problem.request;
    controls.appendChild(sendBtn);
    const nextBtn = makeEl('button', 'study-btn', 'Next Problem');
    nextBtn.type = 'button';
    nextBtn.dataset.practiceAction = 'next';
    controls.appendChild(nextBtn);
    card.appendChild(controls);

    if (ui.practiceRevealed) renderSolution(card, problem);
    inner.appendChild(card);
    inner.appendChild(makeEl('div', 'study-section-note', `Recent problems remembered: ${data.recent.length}. New problems avoid repeating anything in that buffer.`));
  }

  function render() {
    container.textContent = '';
    const inner = makeEl('div', 'study-inner');
    renderHeader(inner);
    if (ui.view === 'practice') {
      renderPractice(inner);
    } else {
      const active = ui.activeLessonId ? LESSONS.find((lesson) => lesson.id === ui.activeLessonId) : null;
      if (active) renderLessonSlides(inner, active);
      else renderLessons(inner);
    }
    container.appendChild(inner);
    if (typeof fit === 'function') fit(container);
  }

  /* -------------------------------- Events -------------------------------- */

  container.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target) return;

    if (target.dataset.studyTab) {
      ui.view = target.dataset.studyTab === 'practice' ? 'practice' : 'lessons';
      render();
      return;
    }
    if (target.dataset.startLesson) {
      ui.activeLessonId = target.dataset.startLesson;
      ui.slideIndex = 0;
      render();
      return;
    }
    if (target.dataset.backToLessons) {
      ui.activeLessonId = null;
      ui.slideIndex = 0;
      render();
      return;
    }
    if (target.dataset.slideNav) {
      const active = LESSONS.find((lesson) => lesson.id === ui.activeLessonId);
      if (!active) return;
      const total = lessonSlides(active).length;
      ui.slideIndex = Math.max(0, Math.min(total - 1, ui.slideIndex + (target.dataset.slideNav === 'next' ? 1 : -1)));
      render();
      return;
    }
    if (target.dataset.slideIndex !== undefined) {
      ui.slideIndex = Number(target.dataset.slideIndex) || 0;
      render();
      return;
    }
    if (target.dataset.studyTrack) {
      const includeAll = target.dataset.includeAll === 'true';
      if (includeAll) {
        ui.practiceTrack = target.dataset.studyTrack;
        ui.practice = null;
        resetPractice();
      } else {
        ui.lessonTrack = target.dataset.studyTrack;
      }
      render();
      return;
    }
    if (target.dataset.difficulty) {
      ui.difficulty = target.dataset.difficulty;
      ui.practice = null;
      resetPractice();
      render();
      return;
    }
    if (target.dataset.sendExample) {
      const lesson = LESSONS.find((item) => item.id === target.dataset.sendExample);
      if (lesson && typeof onSendToCalculator === 'function') onSendToCalculator(lesson.example.request);
      return;
    }
    if (target.dataset.checkChallenge) {
      checkChallenge(target.dataset.checkChallenge, Number(target.dataset.challengeIndex));
      return;
    }
    if (target.dataset.practiceAction === 'reveal') {
      revealPractice();
      return;
    }
    if (target.dataset.practiceAction === 'send') {
      sendPracticeToCalculator();
      return;
    }
    if (target.dataset.practiceAction === 'next') {
      newPracticeProblem();
    }
  });

  container.addEventListener('input', (event) => {
    const target = event.target;
    if (!target || target.tagName !== 'INPUT') return;
    if (target.classList.contains('challenge-input')) {
      const key = lessonKey(target.dataset.challengeLesson, target.dataset.challengeIndex);
      ui.challengeDrafts[key] = target.value;
    }
  });

  container.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const target = event.target;
    if (!target || target.tagName !== 'INPUT') return;
    if (target.classList.contains('challenge-input')) {
      event.preventDefault();
      checkChallenge(target.dataset.challengeLesson, Number(target.dataset.challengeIndex));
    }
  });

  return {
    render,
    fit: () => {
      if (typeof fit === 'function') fit(container);
    },
    getState: () => ({ data, ui }),
  };
}
