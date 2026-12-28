/*
 * admin.js — адміністративна панель.
 * Вхід через Supabase Auth (e-mail + пароль; паролі зберігає Supabase у вигляді хешів).
 * Дані надходять лише з функції admin_get_aggregates(): це агрегати без індивідуальних анкет.
 * У frontend немає жодних секретних ключів — лише публічний anon-ключ із config.js.
 */
(function () {
  'use strict';

  var S = window.Scoring;
  var CFG = window.APP_CONFIG || {};
  var IDLE_MS = 30 * 60 * 1000;
  var TZ = 'Europe/Kyiv';

  var configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY &&
    CFG.SUPABASE_URL.indexOf('YOUR_') === -1 && CFG.SUPABASE_ANON_KEY.indexOf('YOUR_') === -1);

  var client = null;
  var agg = null;
  var charts = [];
  var idleTimer = null;
  var summaryData = null;
  var summaryChart = null;

  // Дивергентна палітра для шкали 1…5 (оранжевий → нейтральний → синій), читається в світлій і темній темі
  var SCALE_COLORS = ['#c2410c', '#fb923c', '#cbd5e1', '#60a5fa', '#1d4ed8'];
  var SERIES = { started: '#94a3b8', completed: '#4f46e5', index: '#4f46e5' };

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function fmtDateTime(iso) {
    try {
      return new Date(iso).toLocaleString('uk-UA', {
        timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (e) { return String(iso); }
  }

  function destroyCharts() {
    charts.forEach(function (c) { try { c.destroy(); } catch (e) { /* ігноруємо */ } });
    charts = [];
  }

  function chartDefaults() {
    var text = css('--text') || '#1c1e2e';
    var muted = css('--muted') || '#5d6178';
    var grid = css('--border') || '#dfe1ee';
    Chart.defaults.color = muted;
    Chart.defaults.font.family = css('--font') || 'system-ui, sans-serif';
    return { text: text, muted: muted, grid: grid };
  }

  /* ---------- екрани ---------- */

  function showLogin(msg) {
    $('view-login').hidden = false;
    $('view-dashboard').hidden = true;
    $('user-box').hidden = true;
    destroyCharts();
    if (summaryChart) { try { summaryChart.destroy(); } catch (e) { /* ігноруємо */ } summaryChart = null; }
    agg = null;
    summaryData = null;
    $('summary').hidden = true;
    $('blocks').textContent = '';
    var err = $('login-error');
    if (msg) { err.textContent = msg; err.hidden = false; } else { err.hidden = true; }
    $('btn-login').disabled = false;
    $('login-password').value = '';
  }

  function showDashboard(email) {
    $('view-login').hidden = true;
    $('view-dashboard').hidden = false;
    $('user-box').hidden = false;
    $('user-email').textContent = email || '';
    resetIdle();
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    if (!client || $('view-dashboard').hidden) return;
    idleTimer = setTimeout(function () { logout('Сеанс завершено через тривалу бездіяльність.'); }, IDLE_MS);
  }

  function logout(msg) {
    clearTimeout(idleTimer);
    var done = function () { showLogin(msg); };
    if (client) client.auth.signOut().then(done, done); else done();
  }

  /* ---------- завантаження даних ---------- */

  function isForbidden(err) {
    if (!err) return false;
    var m = (err.message || '') + ' ' + (err.code || '');
    return /forbidden|42501|permission denied|JWT/i.test(m);
  }

  function verifyAndLoad(session) {
    return client.rpc('admin_check').then(function (res) {
      if (res.error || res.data !== true) {
        return client.auth.signOut().then(function () {
          showLogin('Цей обліковий запис не має прав адміністратора.');
        });
      }
      showDashboard(session && session.user ? session.user.email : '');
      return loadData();
    });
  }

  function loadData() {
    $('btn-refresh').disabled = true;
    $('dash-error').hidden = true;
    return client.rpc('admin_get_aggregates').then(function (res) {
      $('btn-refresh').disabled = false;
      if (res.error) {
        if (isForbidden(res.error)) { logout('Доступ заборонено. Увійдіть знову.'); return; }
        $('dash-error').textContent = 'Не вдалося отримати дані: ' + (res.error.message || 'невідома помилка');
        $('dash-error').hidden = false;
        return;
      }
      agg = normalize(res.data);
      $('updated').textContent = 'Оновлено: ' + new Date().toLocaleString('uk-UA', { timeZone: TZ });
      render();
      resetIdle();
    }, function () {
      $('btn-refresh').disabled = false;
      $('dash-error').textContent = 'Немає зв’язку із сервером. Перевірте інтернет і натисніть «Оновити дані».';
      $('dash-error').hidden = false;
    });
  }

  function normalize(d) {
    d = d || {};
    var counts = Array.isArray(d.counts) && d.counts.length === S.QUESTION_COUNT
      ? d.counts.map(function (row) { return row.map(Number); })
      : null;
    return {
      started: Number(d.started) || 0,
      completed: Number(d.completed) || 0,
      min_n: Number(d.min_n) || S.MIN_N,
      counts: counts,
      by_day: (d.by_day || []).map(function (x) {
        return { day: x.day, started: Number(x.started) || 0, completed: Number(x.completed) || 0 };
      }),
      activity: (d.activity || []).map(function (x) {
        return { hour: x.hour, started: Number(x.started) || 0, completed: Number(x.completed) || 0 };
      })
    };
  }

  /* ---------- відображення ---------- */

  function render() {
    destroyCharts();
    var pal = chartDefaults();
    renderKpis();
    renderDaysChart(pal);
    renderActivityTable();

    var gate = $('privacy-gate');
    if (!agg.counts) {
      gate.textContent = 'Розподіли відповідей і середні показники приховано, доки не завершено щонайменше ' +
        agg.min_n + ' анкет (зараз: ' + agg.completed + '). Це захищає анонімність перших учасників.';
      gate.hidden = false;
      $('box-overview').hidden = true;
      $('blocks').textContent = '';
      var ov = $('card-overview');
      var old = ov.querySelector('.gate-note');
      if (old) old.remove();
      var note = el('p', 'hint gate-note', 'Показники з’являться після досягнення мінімальної кількості завершених анкет.');
      ov.appendChild(note);
    } else {
      gate.hidden = true;
      var oldNote = $('card-overview').querySelector('.gate-note');
      if (oldNote) oldNote.remove();
      $('box-overview').hidden = false;
      renderOverviewChart(pal);
      renderBlocks(pal);
    }

    if (summaryData) buildSummary(true); // оновити вже сформований підсумок новими даними без прокрутки
  }

  function renderKpis() {
    var box = $('kpis');
    box.textContent = '';
    var rate = agg.started > 0 ? Math.min(100, (agg.completed / agg.started) * 100) : null;

    var days = agg.by_day.filter(function (d) { return d.started > 0 || d.completed > 0; }).map(function (d) { return d.day; });
    var period = days.length
      ? (days[0] === days[days.length - 1] ? S.shortDate(days[0]) : S.shortDate(days[0]) + ' — ' + S.shortDate(days[days.length - 1]))
      : '—';

    var lastHour = null;
    agg.activity.forEach(function (a) { if (a.completed > 0) lastHour = a.hour; });

    [
      ['Учасників (розпочали)', String(agg.started), 'відкрили першу сторінку анкети'],
      ['Завершених опитувань', String(agg.completed), 'відповіли на всі 25 запитань'],
      ['Частка завершення', rate === null ? '—' : S.fmt(rate, 1) + '%', 'завершені / розпочаті'],
      ['Період опитування', period, lastHour ? 'остання завершена анкета: ' + fmtDateTime(lastHour) : 'часові мітки без прив’язки до особи']
    ].forEach(function (k) {
      var c = el('div', 'kpi');
      c.appendChild(el('div', 'kpi-label', k[0]));
      var v = el('div', 'kpi-value', k[1]);
      if (k[0] === 'Період опитування') v.style.fontSize = '1.25rem';
      c.appendChild(v);
      c.appendChild(el('div', 'kpi-sub', k[2]));
      box.appendChild(c);
    });
  }

  function renderDaysChart(pal) {
    var labels = agg.by_day.map(function (d) { return S.shortDate(d.day); });
    var ctx = $('chart-days').getContext('2d');
    charts.push(new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          { label: 'Розпочато', data: agg.by_day.map(function (d) { return d.started; }), backgroundColor: SERIES.started, borderRadius: 4 },
          { label: 'Завершено', data: agg.by_day.map(function (d) { return d.completed; }), backgroundColor: SERIES.completed, borderRadius: 4 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: pal.grid } }
        },
        plugins: { legend: { position: 'bottom' } }
      }
    }));
  }

  function renderActivityTable() {
    var t = $('table-activity');
    t.textContent = '';
    var thead = el('thead');
    var hr = el('tr');
    ['Дата і година (Київ)', 'Розпочато', 'Завершено'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
    thead.appendChild(hr);
    t.appendChild(thead);
    var tb = el('tbody');
    if (!agg.activity.length) {
      var r0 = el('tr');
      var td0 = el('td', null, 'Даних ще немає');
      td0.colSpan = 3;
      r0.appendChild(td0);
      tb.appendChild(r0);
    }
    agg.activity.slice().reverse().forEach(function (a) {
      var r = el('tr');
      r.appendChild(el('td', null, fmtDateTime(a.hour)));
      r.appendChild(el('td', null, String(a.started)));
      r.appendChild(el('td', null, String(a.completed)));
      tb.appendChild(r);
    });
    t.appendChild(tb);
  }

  function renderOverviewChart(pal) {
    var ctx = $('chart-overview').getContext('2d');
    var labels = S.BLOCKS.map(function (b) { return 'Блок ' + b.id; });
    var data = S.BLOCKS.map(function (b) { return S.round(S.blockIndex(b, agg.counts), 2); });
    charts.push(new Chart(ctx, {
      type: 'bar',
      data: { labels: labels, datasets: [{ label: 'Середній бал', data: data, backgroundColor: SERIES.index, borderRadius: 6 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          y: { min: 1, max: 5, ticks: { stepSize: 1 }, grid: { color: pal.grid } },
          x: { grid: { display: false } }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: function (items) { return S.BLOCKS[items[0].dataIndex].title; },
              label: function (item) { return S.BLOCKS[item.dataIndex].indexName + ': ' + S.fmt(item.parsed.y) + ' з 5'; }
            }
          }
        }
      }
    }));
  }

  function renderBlocks(pal) {
    var root = $('blocks');
    root.textContent = '';

    S.BLOCKS.forEach(function (b) {
      var card = el('section', 'card block-card');
      card.setAttribute('aria-labelledby', 'bt-' + b.id);

      var head = el('div', 'block-head');
      var left = el('div');
      var h = el('h2', null, 'Блок ' + b.id + '. ' + b.title);
      h.id = 'bt-' + b.id;
      left.appendChild(h);
      head.appendChild(left);
      var idx = el('div', 'block-index');
      idx.appendChild(el('span', 'num', S.fmt(S.blockIndex(b, agg.counts))));
      idx.appendChild(el('span', 'lbl', b.indexName + ' (середній бал, шкала 1–5)'));
      head.appendChild(idx);
      card.appendChild(head);
      card.appendChild(el('p', 'block-note', b.note));

      // діаграма розподілу (сирі відповіді, без розвороту)
      var qs = S.QUESTIONS.filter(function (q) { return q.block === b.id; });
      var box = el('div', 'chart-box');
      box.style.height = (qs.length * 38 + 110) + 'px';
      var canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Розподіл відповідей у відсотках для блоку ' + b.id);
      box.appendChild(canvas);
      card.appendChild(box);

      var datasets = S.SCALE.map(function (opt, i) {
        return {
          label: opt.value + ' — ' + opt.label,
          data: qs.map(function (q) { return S.round(S.itemPercents(agg.counts[q.n - 1])[i], 1); }),
          backgroundColor: SCALE_COLORS[i],
          borderWidth: 0
        };
      });
      charts.push(new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels: qs.map(function (q) { return '№' + q.n; }), datasets: datasets },
        options: {
          indexAxis: 'y', responsive: true, maintainAspectRatio: false,
          scales: {
            x: { stacked: true, min: 0, max: 100, ticks: { callback: function (v) { return v + '%'; } }, grid: { color: pal.grid } },
            y: { stacked: true, grid: { display: false } }
          },
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 12 } },
            tooltip: {
              callbacks: {
                title: function (items) { return S.questionLabel(qs[items[0].dataIndex].n); },
                label: function (item) { return item.dataset.label + ': ' + S.fmt(item.parsed.x, 1) + '%'; }
              }
            }
          }
        }
      }));

      // таблиця розподілу
      var wrap = el('div', 'table-wrap');
      var table = el('table', 'data');
      var thead = el('thead');
      var hr = el('tr');
      ['Запитання', '1', '2', '3', '4', '5', 'Сер. бал'].forEach(function (t) { hr.appendChild(el('th', null, t)); });
      thead.appendChild(hr);
      table.appendChild(thead);

      var tb = el('tbody');
      qs.forEach(function (q) {
        var c = agg.counts[q.n - 1];
        var pc = S.itemPercents(c);
        var tr = el('tr');
        var first = el('td', null, q.n + '. ' + q.text);
        var item = b.items.filter(function (it) { return it.q === q.n; })[0];
        if (item && item.reverse) first.appendChild(el('span', 'tag rev', 'зворотний'));
        if (!item) first.appendChild(el('span', 'tag', 'поза індексом'));
        tr.appendChild(first);
        pc.forEach(function (p, i) {
          var td = el('td', null, S.fmt(p, 1) + '%');
          td.title = 'Кількість: ' + c[i];
          tr.appendChild(td);
        });
        tr.appendChild(el('td', null, S.fmt(S.itemMean(c))));
        tb.appendChild(tr);
      });

      var dist = S.blockDistribution(b, agg.counts);
      var total = el('tr');
      var tdName = el('td', null, 'Разом за індексом блоку (після кодування)');
      tdName.style.fontWeight = '700';
      total.appendChild(tdName);
      dist.forEach(function (p) { var td = el('td', null, S.fmt(p, 1) + '%'); td.style.fontWeight = '700'; total.appendChild(td); });
      var tdMean = el('td', null, S.fmt(S.blockIndex(b, agg.counts)));
      tdMean.style.fontWeight = '700';
      total.appendChild(tdMean);
      tb.appendChild(total);

      table.appendChild(tb);
      wrap.appendChild(table);
      card.appendChild(wrap);
      root.appendChild(card);
    });
  }

  /* ---------- загальний підсумок ---------- */

  function buildSummary(silent) {
    summaryData = S.buildSummary({
      started: agg.started, completed: agg.completed, by_day: agg.by_day, counts: agg.counts
    });
    var body = $('summary-body');
    body.textContent = '';
    summaryData.sections.forEach(function (sec) {
      body.appendChild(el('h3', null, sec.heading));
      sec.paragraphs.forEach(function (p) { body.appendChild(el('p', null, p)); });
      if (sec.bullets.length) {
        var ul = el('ul');
        sec.bullets.forEach(function (t) { ul.appendChild(el('li', null, t)); });
        body.appendChild(ul);
      }
    });
    $('summary-stamp').textContent = 'Сформовано: ' + new Date().toLocaleString('uk-UA', { timeZone: TZ }) +
      ' · завершених анкет: ' + agg.completed;
    $('summary').hidden = false;

    // діаграма підсумку: частки низьких (1–2), нейтральних (3) та високих (4–5) балів за індексами блоків
    var chartBox = $('box-summary');
    if (summaryChart) { try { summaryChart.destroy(); } catch (e) { /* ігноруємо */ } summaryChart = null; }
    if (agg.counts) {
      chartBox.hidden = false;
      var pal = chartDefaults();
      var dists = S.BLOCKS.map(function (b) { return S.blockDistribution(b, agg.counts); });
      summaryChart = new Chart($('chart-summary').getContext('2d'), {
        type: 'bar',
        data: {
          labels: S.BLOCKS.map(function (b) { return 'Блок ' + b.id; }),
          datasets: [
            { label: 'Бали 1–2', data: dists.map(function (d) { return S.round(d[0] + d[1], 1); }), backgroundColor: SCALE_COLORS[1] },
            { label: 'Бал 3', data: dists.map(function (d) { return S.round(d[2], 1); }), backgroundColor: SCALE_COLORS[2] },
            { label: 'Бали 4–5', data: dists.map(function (d) { return S.round(d[3] + d[4], 1); }), backgroundColor: SCALE_COLORS[4] }
          ]
        },
        options: {
          indexAxis: 'y', responsive: true, maintainAspectRatio: false,
          scales: {
            x: { stacked: true, min: 0, max: 100, ticks: { callback: function (v) { return v + '%'; } }, grid: { color: pal.grid } },
            y: { stacked: true, grid: { display: false } }
          },
          plugins: {
            legend: { position: 'bottom' },
            title: { display: true, text: 'Розподіл балів за індексами блоків (після зворотного кодування), %' },
            tooltip: {
              callbacks: {
                title: function (items) { return S.BLOCKS[items[0].dataIndex].indexName; },
                label: function (item) { return item.dataset.label + ': ' + S.fmt(item.parsed.x, 1) + '%'; }
              }
            }
          }
        }
      });
    } else {
      chartBox.hidden = true;
    }
    if (!silent) {
      $('summary-title').focus();
      $('summary').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function summaryAsText() {
    if (!summaryData) return '';
    var out = [summaryData.title, $('summary-stamp').textContent, ''];
    summaryData.sections.forEach(function (sec) {
      out.push(sec.heading.toUpperCase());
      sec.paragraphs.forEach(function (p) { out.push(p); });
      sec.bullets.forEach(function (b) { out.push('• ' + b); });
      out.push('');
    });
    return out.join('\n');
  }

  function copySummary() {
    var text = summaryAsText();
    var btn = $('btn-copy');
    var ok = function () { btn.textContent = 'Скопійовано ✓'; setTimeout(function () { btn.textContent = 'Копіювати текст'; }, 2000); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, function () { window.prompt('Скопіюйте текст підсумку:', text); });
    } else {
      window.prompt('Скопіюйте текст підсумку:', text);
    }
  }

  /* ---------- події ---------- */

  function init() {
    if (!configured) {
      $('config-warning').hidden = false;
      $('btn-login').disabled = true;
      return;
    }
    if (!window.supabase || !window.supabase.createClient) {
      showLogin('Не вдалося завантажити бібліотеку авторизації. Оновіть сторінку.');
      return;
    }

    client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: window.sessionStorage   // сеанс закривається разом із вкладкою
      }
    });

    $('login-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('btn-login');
      btn.disabled = true;
      $('login-error').hidden = true;
      client.auth.signInWithPassword({
        email: $('login-email').value.trim(),
        password: $('login-password').value
      }).then(function (res) {
        if (res.error || !res.data || !res.data.session) {
          showLogin('Невірна пошта або пароль.');
          return;
        }
        return verifyAndLoad(res.data.session);
      }, function () {
        showLogin('Немає зв’язку із сервером. Спробуйте пізніше.');
      });
    });

    $('btn-logout').addEventListener('click', function () { logout(); });
    $('btn-refresh').addEventListener('click', loadData);
    $('btn-summary').addEventListener('click', function () {
      if (!agg) return;
      buildSummary();
    });
    $('btn-copy').addEventListener('click', copySummary);
    $('btn-print').addEventListener('click', function () { window.print(); });

    ['click', 'keydown', 'touchstart'].forEach(function (ev) {
      document.addEventListener(ev, resetIdle, { passive: true });
    });

    client.auth.getSession().then(function (res) {
      var session = res && res.data && res.data.session;
      if (session) return verifyAndLoad(session);
      showLogin();
    }, function () { showLogin(); });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
