/*
 * scoring.js — запитання, кодування та розрахунки (спільний модуль для index.html, admin.html і тестів Node).
 *
 * ВАЖЛИВО: це авторська дослідницька анкета, а не стандартизована психодіагностична методика.
 * Порогів «норма / залежність / розлад» та рівнів «низький / середній / високий» немає.
 * Усі показники — описові середні бали за шкалою 1–5.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scoring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MIN_N = 5; // мінімальна кількість завершених анкет для показу розподілів (має збігатися з schema.sql)

  var SCALE = [
    { value: 1, label: 'Зовсім не погоджуюся' },
    { value: 2, label: 'Скоріше не погоджуюся' },
    { value: 3, label: 'Важко відповісти / Нейтрально' },
    { value: 4, label: 'Скоріше погоджуюся' },
    { value: 5, label: 'Повністю погоджуюся' }
  ];

  /*
   * Блоки. Для кожного: які пункти входять до індексу (reverse = зворотне кодування 6 − x),
   * які показуються окремо (extra).
   * Вищий бал індексу = більше того, що вказано в indexName.
   */
  var BLOCKS = [
    {
      id: 1, title: 'Самосприйняття та самооцінка',
      indexName: 'Стабільність і автономність самооцінки',
      items: [
        { q: 1, reverse: false }, { q: 2, reverse: true },
        { q: 3, reverse: false }, { q: 4, reverse: true }
      ],
      extra: [],
      note: 'Пункти 2 і 4 описують складність помічати досягнення та залежність самоставлення від оцінок інших, тому кодуються зворотно.'
    },
    {
      id: 2, title: 'Соціальне порівняння',
      indexName: 'Інтенсивність соціального порівняння',
      items: [
        { q: 5, reverse: false }, { q: 6, reverse: false },
        { q: 7, reverse: false }, { q: 8, reverse: false }
      ],
      extra: [],
      note: 'Усі пункти спрямовані в один бік; зворотне кодування не потрібне.'
    },
    {
      id: 3, title: 'Зовнішнє схвалення',
      indexName: 'Орієнтація на зовнішнє схвалення',
      items: [
        { q: 9, reverse: false }, { q: 10, reverse: false },
        { q: 11, reverse: false }, { q: 12, reverse: false }
      ],
      extra: [],
      note: 'Усі пункти спрямовані в один бік; зворотне кодування не потрібне.'
    },
    {
      id: 4, title: 'Цифрова ідентичність і самопрезентація',
      indexName: 'Автентичність цифрової самопрезентації',
      items: [
        { q: 13, reverse: false }, { q: 15, reverse: true }, { q: 16, reverse: false }
      ],
      extra: [14],
      note: 'Пункт 15 (показ лише кращих моментів) кодується зворотно. Пункт 14 описує самомоніторинг, а не відповідність образу реальності, тому до індексу не входить і показується окремо.'
    },
    {
      id: 5, title: 'Використання соціальних мереж',
      indexName: 'Інтенсивність і залученість у соціальних мережах',
      items: [
        { q: 17, reverse: false }, { q: 18, reverse: false }, { q: 19, reverse: false },
        { q: 20, reverse: false }, { q: 21, reverse: true }
      ],
      extra: [22, 23, 24, 25],
      note: 'Пункт 21 кодується зворотно. Пункти 22–25 описують саморегуляцію, критичність до контенту та усвідомлення впливу — це окремі конструкти, тому вони показуються окремо.'
    }
  ];

  var QUESTIONS = [
    { n: 1, block: 1, text: 'Я можу позитивно оцінювати себе незалежно від думки оточення.' },
    { n: 2, block: 1, text: 'Мені складно помічати власні досягнення, коли я бачу успіхи інших.' },
    { n: 3, block: 1, text: 'Я розумію власні сильні сторони та особливості.' },
    { n: 4, block: 1, text: 'Моє ставлення до себе може змінюватися залежно від того, як мене оцінюють інші.' },
    { n: 5, block: 2, text: 'Я звертаю увагу на те, чого досягли люди мого віку.' },
    { n: 6, block: 2, text: 'Переглядаючи успіхи інших, я мимоволі оцінюю власні досягнення.' },
    { n: 7, block: 2, text: 'Публікації інших людей у соціальних мережах іноді викликають у мене відчуття, що моє життя менш цікаве.' },
    { n: 8, block: 2, text: 'Я порівнюю власну зовнішність, спосіб життя або досягнення з тим, що бачу в інтернеті.' },
    { n: 9, block: 3, text: 'Мені важливо отримувати позитивні реакції на власні публікації.' },
    { n: 10, block: 3, text: 'Кількість вподобань і коментарів може впливати на моє сприйняття власної публікації.' },
    { n: 11, block: 3, text: 'Я можу засмутитися, якщо моя публікація отримує менше уваги, ніж я очікував(-ла).' },
    { n: 12, block: 3, text: 'Я іноді змінюю свою поведінку або думку, щоб отримати схвалення інших.' },
    { n: 13, block: 4, text: 'Образ, який я демонструю в соціальних мережах, повністю відповідає тому, яким я є в реальному житті.' },
    { n: 14, block: 4, text: 'Перед публікацією фотографії або допису я замислююся над тим, як мене сприймуть інші.' },
    { n: 15, block: 4, text: 'Я іноді публікую лише ті моменти життя, які демонструють мене з кращого боку.' },
    { n: 16, block: 4, text: 'Мені важливо, щоб моє онлайн-представлення відповідало моєму реальному «Я».' },
    { n: 17, block: 5, text: 'Я регулярно переглядаю соціальні мережі протягом дня.' },
    { n: 18, block: 5, text: 'Я можу проводити в соціальних мережах більше часу, ніж планував(-ла).' },
    { n: 19, block: 5, text: 'Контент у соціальних мережах впливає на мій настрій.' },
    { n: 20, block: 5, text: 'Я відчуваю потребу регулярно перевіряти нові повідомлення, публікації або оновлення.' },
    { n: 21, block: 5, text: 'Я можу спокійно обходитися без соціальних мереж протягом тривалого часу.' },
    { n: 22, block: 5, text: 'Я свідомо обмежую час, який проводжу в цифровому середовищі.' },
    { n: 23, block: 5, text: 'Я намагаюся критично оцінювати інформацію та образи людей, які бачу в інтернеті.' },
    { n: 24, block: 5, text: 'Я розумію, що контент у соціальних мережах не завжди відображає реальне життя людей.' },
    { n: 25, block: 5, text: 'Я вважаю, що соціальні мережі впливають на формування мого уявлення про себе.' }
  ];

  var QUESTION_COUNT = QUESTIONS.length;

  function round(x, d) {
    var p = Math.pow(10, d == null ? 2 : d);
    return Math.round(x * p) / p;
  }

  function fmt(x, d) {
    return round(x, d == null ? 2 : d).toFixed(d == null ? 2 : d).replace('.', ',');
  }

  function pct(part, total) {
    return total > 0 ? (part / total) * 100 : 0;
  }

  /** Перевірка однієї анкети: масив із 25 цілих чисел 1..5. */
  function validateAnswers(answers) {
    if (!Array.isArray(answers) || answers.length !== QUESTION_COUNT) return false;
    return answers.every(function (v) { return Number.isInteger(v) && v >= 1 && v <= 5; });
  }

  /** counts[q-1] = [c1..c5] → кількість відповідей на питання. */
  function itemN(c) {
    return c.reduce(function (a, b) { return a + b; }, 0);
  }

  /** Середній бал (сире кодування) для запитання за лічильниками. */
  function itemMean(c) {
    var n = itemN(c);
    if (!n) return null;
    var s = 0;
    for (var i = 0; i < 5; i++) s += (i + 1) * c[i];
    return s / n;
  }

  function itemSD(c) {
    var n = itemN(c);
    if (n < 2) return null;
    var m = itemMean(c), s = 0;
    for (var i = 0; i < 5; i++) s += c[i] * Math.pow(i + 1 - m, 2);
    return Math.sqrt(s / (n - 1));
  }

  /** Відсотки по варіантах 1..5. */
  function itemPercents(c) {
    var n = itemN(c);
    return c.map(function (x) { return pct(x, n); });
  }

  /** Частки: незгода (1–2), нейтрально (3), згода (4–5), у відсотках. */
  function itemShares(c) {
    var n = itemN(c);
    return {
      disagree: pct(c[0] + c[1], n),
      neutral: pct(c[2], n),
      agree: pct(c[3] + c[4], n)
    };
  }

  /** Середній бал індексу блоку з урахуванням зворотного кодування. */
  function blockIndex(block, counts) {
    var sum = 0, k = 0;
    block.items.forEach(function (it) {
      var m = itemMean(counts[it.q - 1]);
      if (m === null) return;
      sum += it.reverse ? 6 - m : m;
      k++;
    });
    return k ? sum / k : null;
  }

  /** Розподіл (%) для 1..5 за індексом блоку: усереднення відсотків за пунктами з урахуванням розвороту. */
  function blockDistribution(block, counts) {
    var acc = [0, 0, 0, 0, 0], k = 0;
    block.items.forEach(function (it) {
      var p = itemPercents(counts[it.q - 1]);
      if (itemN(counts[it.q - 1]) === 0) return;
      if (it.reverse) p = p.slice().reverse();
      for (var i = 0; i < 5; i++) acc[i] += p[i];
      k++;
    });
    return k ? acc.map(function (x) { return x / k; }) : acc;
  }

  /** Загальний середній за п'ятьма індексами (технічна довідка; без психологічного змісту). */
  function overallMean(counts) {
    var vals = BLOCKS.map(function (b) { return blockIndex(b, counts); })
      .filter(function (v) { return v !== null; });
    if (!vals.length) return null;
    return vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
  }

  function emptyCounts() {
    var a = [];
    for (var i = 0; i < QUESTION_COUNT; i++) a.push([0, 0, 0, 0, 0]);
    return a;
  }

  /** Додає одну анкету до лічильників (використовується лише в тестах). */
  function addAnswers(counts, answers) {
    answers.forEach(function (v, i) { counts[i][v - 1] += 1; });
    return counts;
  }

  function questionLabel(n) {
    return QUESTIONS[n - 1].text;
  }

  function shortDate(iso) {
    // iso: 'YYYY-MM-DD'
    var p = String(iso).split('-');
    return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : iso;
  }

  /**
   * Структурований аналітичний підсумок за агрегатами.
   * agg = { started, completed, by_day: [{day, started, completed}], counts: [[..5] x25] }
   * Повертає { title, sections: [{heading, paragraphs[], bullets[]}] }.
   * Лише описові твердження, що прямо випливають з даних.
   */
  function buildSummary(agg) {
    var n = agg.completed || 0;
    var counts = agg.counts;
    var sections = [];

    // 1. Вибірка
    var days = (agg.by_day || []).filter(function (d) { return d.completed > 0 || d.started > 0; })
      .map(function (d) { return d.day; }).sort();
    var period = days.length
      ? (days[0] === days[days.length - 1]
        ? shortDate(days[0])
        : shortDate(days[0]) + ' — ' + shortDate(days[days.length - 1]))
      : 'дані відсутні';
    var started = agg.started || 0;
    var drop = started > 0 ? pct(Math.max(started - n, 0), started) : 0;

    sections.push({
      heading: 'Вибірка та період',
      paragraphs: [
        'У дослідженні розпочали анкету ' + started + ' учасників, завершили — ' + n +
        (started > 0 ? ' (' + fmt(pct(n, started), 1) + '%; не завершили ' + fmt(drop, 1) + '%).' : '.') +
        ' Період збору даних: ' + period + '.'
      ],
      bullets: []
    });

    if (!counts || n < MIN_N) {
      sections.push({
        heading: 'Недостатньо даних',
        paragraphs: [
          'Для збереження анонімності розподіли та середні показники не відображаються, поки кількість завершених анкет менша за ' +
          MIN_N + '. Наразі завершено: ' + n + '.'
        ],
        bullets: []
      });
      sections.push(limitationsSection(n));
      return { title: 'Загальний підсумок дослідження', sections: sections };
    }

    // 2. Показники за блоками
    var indices = BLOCKS.map(function (b) {
      return { block: b, value: blockIndex(b, counts) };
    });
    var bullets = indices.map(function (x) {
      return x.block.title + ' — «' + x.block.indexName + '»: ' + fmt(x.value) + ' з 5.';
    });
    sections.push({
      heading: 'Середні показники за тематичними блоками',
      paragraphs: [
        'Середні розраховано за шкалою 1–5 з урахуванням зворотного кодування, де це методологічно виправдано. ' +
        'Вищий бал означає більшу вираженість саме того, що вказано в назві показника. ' +
        'Значення 3 — це середина шкали, а не поріг норми чи відхилення.'
      ],
      bullets: bullets
    });

    // 3. Порівняння блоків
    var sorted = indices.slice().sort(function (a, b) { return b.value - a.value; });
    var hi = sorted[0], lo = sorted[sorted.length - 1];
    sections.push({
      heading: 'Основні тенденції',
      paragraphs: [
        'Найвищий середній бал отримав показник «' + hi.block.indexName + '» (' + fmt(hi.value) +
        '), найнижчий — «' + lo.block.indexName + '» (' + fmt(lo.value) +
        '). Порівняння між блоками є описовим: показники вимірюють різні аспекти і не мають спільного еталона.'
      ],
      bullets: []
    });

    // 4. Запитання: найпоширеніші результати
    var items = QUESTIONS.map(function (q) {
      var c = counts[q.n - 1];
      return { q: q, mean: itemMean(c), shares: itemShares(c), c: c };
    });
    var byAgree = items.slice().sort(function (a, b) { return b.shares.agree - a.shares.agree; });
    var byDisagree = items.slice().sort(function (a, b) { return b.shares.disagree - a.shares.disagree; });

    function line(it, share, label) {
      return '№' + it.q.n + ' «' + it.q.text + '» — ' + label + ': ' + fmt(share, 1) + '% (середній бал ' + fmt(it.mean) + ').';
    }

    sections.push({
      heading: 'Найпоширеніші відповіді',
      paragraphs: ['Нижче наведено твердження з найбільшою часткою згоди (варіанти 4–5) та незгоди (варіанти 1–2).'],
      bullets: byAgree.slice(0, 3).map(function (it) { return line(it, it.shares.agree, 'згода'); })
        .concat(byDisagree.slice(0, 3).map(function (it) { return line(it, it.shares.disagree, 'незгода'); }))
    });

    // 5. Поляризовані
    var polar = items.filter(function (it) { return it.shares.agree >= 30 && it.shares.disagree >= 30; })
      .sort(function (a, b) { return Math.min(b.shares.agree, b.shares.disagree) - Math.min(a.shares.agree, a.shares.disagree); });
    sections.push({
      heading: 'Запитання з розбіжністю відповідей',
      paragraphs: polar.length
        ? ['У цих запитаннях і згоду, і незгоду висловили щонайменше 30% учасників, тобто відповіді розподілилися нерівномірно.']
        : ['Запитань, де і згоду, і незгоду одночасно висловили щонайменше 30% учасників, не виявлено.'],
      bullets: polar.slice(0, 5).map(function (it) {
        return '№' + it.q.n + ' «' + it.q.text + '» — згода ' + fmt(it.shares.agree, 1) + '%, незгода ' + fmt(it.shares.disagree, 1) + '%.';
      })
    });

    // 6. Окремі показники
    var extras = [];
    BLOCKS.forEach(function (b) {
      b.extra.forEach(function (qn) {
        var it = items[qn - 1];
        extras.push('№' + qn + ' «' + it.q.text + '»: середній бал ' + fmt(it.mean) +
          ', згода ' + fmt(it.shares.agree, 1) + '%, нейтрально ' + fmt(it.shares.neutral, 1) +
          '%, незгода ' + fmt(it.shares.disagree, 1) + '%.');
      });
    });
    sections.push({
      heading: 'Пункти, що не входять до індексів',
      paragraphs: ['Ці твердження описують окремі аспекти і розглядаються самостійно (пункт 14 — самомоніторинг; 22–25 — саморегуляція, критичність, усвідомлення впливу).'],
      bullets: extras
    });

    // 7. Загальна довідка
    var om = overallMean(counts);
    sections.push({
      heading: 'Загальний середній показник',
      paragraphs: [
        'Середнє п’яти індексів становить ' + fmt(om) + ' з 5. Це суто технічна довідка: блоки мають різний зміст і напрям, тому цей показник не має самостійної психологічної інтерпретації.'
      ],
      bullets: []
    });

    sections.push(limitationsSection(n));
    return { title: 'Загальний підсумок дослідження', sections: sections };
  }

  function limitationsSection(n) {
    return {
      heading: 'Обмеження дослідження',
      paragraphs: [],
      bullets: [
        'Кількість завершених анкет: ' + n + (n < 30 ? ' — вибірка мала, результати не можна узагальнювати.' : '.'),
        'Анкета авторська, не валідована та не стандартизована; це не психодіагностичний інструмент, тому категорій «норма / залежність / розлад» і порогових рівнів не застосовано.',
        'Дані самозвітні й залежать від щирості та розуміння формулювань учасниками.',
        'Вибірка не є репрезентативною: участь добровільна, спосіб залучення респондентів не контролювався.',
        'Результати агрегованого характеру; кореляції між відповідями однієї особи не розраховуються, оскільки індивідуальні анкети не зберігаються.',
        'Висновки описують розподіл відповідей і не є причинно-наслідковими або клінічними.'
      ]
    };
  }

  return {
    MIN_N: MIN_N,
    SCALE: SCALE,
    BLOCKS: BLOCKS,
    QUESTIONS: QUESTIONS,
    QUESTION_COUNT: QUESTION_COUNT,
    validateAnswers: validateAnswers,
    itemN: itemN,
    itemMean: itemMean,
    itemSD: itemSD,
    itemPercents: itemPercents,
    itemShares: itemShares,
    blockIndex: blockIndex,
    blockDistribution: blockDistribution,
    overallMean: overallMean,
    emptyCounts: emptyCounts,
    addAnswers: addAnswers,
    questionLabel: questionLabel,
    buildSummary: buildSummary,
    fmt: fmt,
    round: round,
    shortDate: shortDate
  };
});
