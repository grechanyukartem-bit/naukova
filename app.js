/*
 * app.js — сторінка опитування.
 * Залежності: config.js (APP_CONFIG), scoring.js (Scoring).
 * Відповіді надсилаються як масив із 25 чисел (1–5) у функцію survey_submit бази даних.
 * Жодних персональних даних не збирається; прогрес зберігається лише в sessionStorage цього браузера.
 */
(function () {
  'use strict';

  var S = window.Scoring;
  var CFG = window.APP_CONFIG || {};
  var TOTAL = S.QUESTION_COUNT;
  var PROGRESS_KEY = 'mirror.progress.v1';
  var DONE_KEY = 'mirror.done.v1';

  var configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY &&
    CFG.SUPABASE_URL.indexOf('YOUR_') === -1 && CFG.SUPABASE_ANON_KEY.indexOf('YOUR_') === -1);

  var state = {
    idx: 0,
    answers: new Array(TOTAL).fill(null),
    token: null,      // випадковий одноразовий ідентифікатор відправки (захист від дублів)
    startReported: false,
    submitting: false
  };

  /* ---------- допоміжне ---------- */

  function $(id) { return document.getElementById(id); }

  function store(kind, key, value) {
    try {
      var st = kind === 'local' ? window.localStorage : window.sessionStorage;
      if (value === undefined) return st.getItem(key);
      if (value === null) st.removeItem(key); else st.setItem(key, value);
    } catch (e) { /* сховище недоступне — працюємо без нього */ }
    return null;
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function saveProgress() {
    store('session', PROGRESS_KEY, JSON.stringify({ idx: state.idx, answers: state.answers, token: state.token, startReported: state.startReported }));
  }

  function loadProgress() {
    var raw = store('session', PROGRESS_KEY);
    if (!raw) return false;
    try {
      var p = JSON.parse(raw);
      if (!p || !Array.isArray(p.answers) || p.answers.length !== TOTAL) return false;
      var okAnswers = p.answers.every(function (v) { return v === null || (Number.isInteger(v) && v >= 1 && v <= 5); });
      if (!okAnswers || typeof p.token !== 'string') return false;
      state.answers = p.answers;
      state.idx = Math.min(Math.max(parseInt(p.idx, 10) || 0, 0), TOTAL - 1);
      state.token = p.token;
      state.startReported = !!p.startReported;
      return true;
    } catch (e) { return false; }
  }

  function show(id) {
    ['screen-welcome', 'screen-quiz', 'screen-saving', 'screen-done'].forEach(function (s) {
      $(s).hidden = (s !== id);
    });
    var focusTarget = { 'screen-welcome': 'welcome-title', 'screen-quiz': 'q-title', 'screen-saving': 'saving-title', 'screen-done': 'done-title' }[id];
    var el = $(focusTarget);
    if (el) el.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ---------- мережа ---------- */

  function rpc(name, body) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
    return fetch(CFG.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { 'apikey': CFG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.status === 204 ? null : res.json().catch(function () { return null; });
    }, function (err) { clearTimeout(timer); throw err; });
  }

  function reportStart() {
    if (!configured || state.startReported) return;
    state.startReported = true;
    saveProgress();
    rpc('survey_start', {}).catch(function () { state.startReported = false; saveProgress(); });
  }

  /* ---------- відображення запитання ---------- */

  function renderQuestion() {
    var q = S.QUESTIONS[state.idx];
    var block = S.BLOCKS.filter(function (b) { return b.id === q.block; })[0];
    var answered = state.answers.filter(function (v) { return v !== null; }).length;
    var percent = Math.round((state.idx / TOTAL) * 100);

    $('q-block').textContent = 'Блок ' + block.id + ' з ' + S.BLOCKS.length + ' · ' + block.title;
    $('q-counter').textContent = 'Запитання ' + q.n + ' з ' + TOTAL;
    $('progress-bar').style.width = percent + '%';
    $('progress').setAttribute('aria-valuenow', String(percent));
    $('progress').setAttribute('aria-valuetext', 'Відповіли на ' + answered + ' з ' + TOTAL);
    $('q-title').textContent = q.n + '. ' + q.text;
    $('q-error').hidden = true;

    var box = $('q-options');
    box.textContent = '';
    S.SCALE.forEach(function (opt) {
      var label = document.createElement('label');
      label.className = 'option';

      var input = document.createElement('input');
      input.type = 'radio';
      input.name = 'answer';
      input.value = String(opt.value);
      input.checked = state.answers[state.idx] === opt.value;
      input.addEventListener('change', function () { selectAnswer(opt.value); });

      var body = document.createElement('span');
      body.className = 'option-body';
      var num = document.createElement('span');
      num.className = 'option-num';
      num.setAttribute('aria-hidden', 'true');
      num.textContent = String(opt.value);
      var text = document.createElement('span');
      text.className = 'option-label';
      text.textContent = opt.label;
      body.appendChild(num);
      body.appendChild(text);

      label.appendChild(input);
      label.appendChild(body);
      box.appendChild(label);
    });

    $('btn-prev').disabled = state.idx === 0;
    $('btn-next').textContent = state.idx === TOTAL - 1 ? 'Завершити ✓' : 'Далі →';
    saveProgress();
  }

  function selectAnswer(value) {
    state.answers[state.idx] = value;
    $('q-error').hidden = true;
    saveProgress();
  }

  function goNext() {
    if (state.answers[state.idx] === null) {
      $('q-error').hidden = false;
      var first = document.querySelector('#q-options input');
      if (first) first.focus();
      return;
    }
    if (state.idx < TOTAL - 1) {
      state.idx++;
      renderQuestion();
      $('q-title').focus({ preventScroll: true });
    } else {
      finish();
    }
  }

  function goPrev() {
    if (state.idx > 0) {
      state.idx--;
      renderQuestion();
      $('q-title').focus({ preventScroll: true });
    }
  }

  /* ---------- завершення і збереження ---------- */

  function firstUnanswered() {
    for (var i = 0; i < TOTAL; i++) if (state.answers[i] === null) return i;
    return -1;
  }

  function setSaving(mode, text) {
    var failed = mode === 'error';
    $('saving-title').textContent = failed ? 'Не вдалося зберегти' : 'Зберігаємо результат…';
    $('saving-text').textContent = text;
    $('saving-spinner').classList.toggle('stopped', failed);
    $('saving-actions').hidden = !failed;
  }

  function finish() {
    var missing = firstUnanswered();
    if (missing !== -1) {            // страховка: завершити без усіх відповідей не можна
      state.idx = missing;
      renderQuestion();
      $('q-error').hidden = false;
      return;
    }
    if (!S.validateAnswers(state.answers)) {
      setSaving('error', 'Відповіді мають некоректний формат. Поверніться до анкети й перевірте їх.');
      show('screen-saving');
      return;
    }
    submit();
  }

  function submit() {
    if (state.submitting) return;       // захист від подвійного кліку
    state.submitting = true;
    setSaving('progress', 'Будь ласка, зачекайте кілька секунд.');
    show('screen-saving');

    if (!configured) {
      state.submitting = false;
      setSaving('error', 'Сервер збереження ще не налаштований (config.js). Результат не збережено.');
      return;
    }
    if (!state.token) { state.token = uuid(); saveProgress(); }

    rpc('survey_submit', { p_token: state.token, p_answers: state.answers })
      .then(function (res) {
        // status: "ok" або "duplicate" (попередня спроба вже була збережена) — обидва означають успіх
        var status = res && res.status;
        if (status !== 'ok' && status !== 'duplicate') throw new Error('unexpected response');
        store('local', DONE_KEY, '1');
        store('session', PROGRESS_KEY, null);
        try { renderResult(state.answers.slice()); } catch (e) { /* результат — додатковий, його збій не має заважати */ }
        state.answers = new Array(TOTAL).fill(null);
        state.token = null;
        show('screen-done');
      })
      .catch(function () {
        setSaving('error', 'Перевірте підключення до інтернету й спробуйте ще раз. Ваші відповіді збережено лише у вашому браузері, тож їх не потрібно вводити заново.');
      })
      .then(function () { state.submitting = false; });
  }

  /* ---------- особистий результат (рахується лише в браузері, не зберігається) ---------- */

  function position(v) {
    if (v < 2.34) return 'у нижній третині шкали';
    if (v <= 3.66) return 'у середній частині шкали';
    return 'у верхній третині шкали';
  }

  function renderResult(answers) {
    var box = $('result');
    var list = $('result-list');
    if (!box || !list || !S.validateAnswers(answers)) return;

    var counts = S.emptyCounts();
    S.addAnswers(counts, answers);
    list.textContent = '';

    S.BLOCKS.forEach(function (b) {
      var v = S.blockIndex(b, counts);
      if (v === null) return;

      var item = document.createElement('div');
      item.className = 'result-item';

      var head = document.createElement('div');
      head.className = 'result-head';
      var name = document.createElement('span');
      name.className = 'result-name';
      name.textContent = b.title;
      var score = document.createElement('span');
      score.className = 'result-score';
      score.textContent = S.fmt(v) + ' з 5';
      head.appendChild(name);
      head.appendChild(score);

      var sub = document.createElement('p');
      sub.className = 'result-sub';
      sub.textContent = 'Показник: ' + b.indexName.toLowerCase();

      var track = document.createElement('div');
      track.className = 'result-track';
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', b.indexName + ': ' + S.fmt(v) + ' з 5');
      var fill = document.createElement('div');
      fill.className = 'result-fill';
      fill.style.width = Math.max(0, Math.min(100, ((v - 1) / 4) * 100)) + '%';
      track.appendChild(fill);

      var scale = document.createElement('div');
      scale.className = 'result-scale';
      ['1', '3', '5'].forEach(function (t) {
        var s = document.createElement('span');
        s.textContent = t;
        scale.appendChild(s);
      });

      var pos = document.createElement('p');
      pos.className = 'result-pos';
      pos.textContent = 'Ваші відповіді за цим блоком — ' + position(v) + '.';

      item.appendChild(head);
      item.appendChild(sub);
      item.appendChild(track);
      item.appendChild(scale);
      item.appendChild(pos);
      list.appendChild(item);
    });

    box.hidden = false;
  }

  /* ---------- події ---------- */

  function begin() {
    if (!state.token) state.token = uuid();
    reportStart();
    renderQuestion();
    show('screen-quiz');
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!configured) $('config-warning').hidden = false;
    if (store('local', DONE_KEY) === '1') $('done-before').hidden = false;

    var resumed = loadProgress();
    if (resumed && state.answers.some(function (v) { return v !== null; })) {
      renderQuestion();
      show('screen-quiz');
    } else {
      show('screen-welcome');
    }

    $('btn-start').addEventListener('click', begin);
    $('btn-prev').addEventListener('click', goPrev);
    $('q-form').addEventListener('submit', function (e) { e.preventDefault(); goNext(); });
    $('btn-retry').addEventListener('click', submit);
    $('btn-back-to-quiz').addEventListener('click', function () {
      state.idx = TOTAL - 1;
      renderQuestion();
      show('screen-quiz');
    });

    document.addEventListener('keydown', function (e) {
      if ($('screen-quiz').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key >= '1' && e.key <= '5') {
        var input = document.querySelector('#q-options input[value="' + e.key + '"]');
        if (input) { input.checked = true; selectAnswer(parseInt(e.key, 10)); }
      }
    });
  });
})();
