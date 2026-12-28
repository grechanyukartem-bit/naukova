// Запуск: node tests/test-scoring.js
const assert = require('assert');
const S = require('../site/scoring.js');

let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok  -', name); }

t('25 запитань, кожне належить існуючому блоку', () => {
  assert.strictEqual(S.QUESTIONS.length, 25);
  S.QUESTIONS.forEach((q, i) => {
    assert.strictEqual(q.n, i + 1);
    assert.ok(S.BLOCKS.some(b => b.id === q.block));
  });
});

t('кожне запитання входить або до індексу блоку, або до окремих пунктів — рівно один раз', () => {
  const seen = {};
  S.BLOCKS.forEach(b => {
    b.items.forEach(it => { seen[it.q] = (seen[it.q] || 0) + 1; });
    b.extra.forEach(q => { seen[q] = (seen[q] || 0) + 1; });
  });
  for (let q = 1; q <= 25; q++) assert.strictEqual(seen[q], 1, 'запитання ' + q);
});

t('зворотні пункти: 2, 4, 15, 21', () => {
  const rev = [];
  S.BLOCKS.forEach(b => b.items.forEach(it => { if (it.reverse) rev.push(it.q); }));
  assert.deepStrictEqual(rev.sort((a, b) => a - b), [2, 4, 15, 21]);
});

t('валідація анкети', () => {
  assert.ok(S.validateAnswers(new Array(25).fill(3)));
  assert.ok(!S.validateAnswers(new Array(24).fill(3)));
  assert.ok(!S.validateAnswers(new Array(25).fill(6)));
  assert.ok(!S.validateAnswers(new Array(25).fill(0)));
  assert.ok(!S.validateAnswers(new Array(25).fill(2.5)));
  assert.ok(!S.validateAnswers(new Array(25).fill('3')));
  assert.ok(!S.validateAnswers(null));
});

t('усі відповіді «5»: індекси з урахуванням розвороту', () => {
  const c = S.emptyCounts();
  S.addAnswers(c, new Array(25).fill(5));
  // блок 1: 1,3 -> 5; 2,4 -> 6-5=1 ; середнє (5+1+5+1)/4 = 3
  assert.strictEqual(S.blockIndex(S.BLOCKS[0], c), 3);
  assert.strictEqual(S.blockIndex(S.BLOCKS[1], c), 5);
  assert.strictEqual(S.blockIndex(S.BLOCKS[2], c), 5);
  // блок 4: 13->5, 15->1, 16->5 => 11/3
  assert.ok(Math.abs(S.blockIndex(S.BLOCKS[3], c) - 11 / 3) < 1e-9);
  // блок 5: 17,18,19,20 -> 5, 21 -> 1 => 21/5
  assert.ok(Math.abs(S.blockIndex(S.BLOCKS[4], c) - 4.2) < 1e-9);
});

t('усі відповіді «3»: усі індекси = 3', () => {
  const c = S.emptyCounts();
  S.addAnswers(c, new Array(25).fill(3));
  S.BLOCKS.forEach(b => assert.strictEqual(S.blockIndex(b, c), 3));
  assert.strictEqual(S.overallMean(c), 3);
});

t('середнє по кількох анкетах і відсотки', () => {
  const c = S.emptyCounts();
  S.addAnswers(c, new Array(25).fill(1));
  S.addAnswers(c, new Array(25).fill(5));
  assert.strictEqual(S.itemMean(c[0]), 3);
  assert.deepStrictEqual(S.itemPercents(c[0]), [50, 0, 0, 0, 50]);
  const sh = S.itemShares(c[0]);
  assert.strictEqual(sh.agree, 50); assert.strictEqual(sh.disagree, 50); assert.strictEqual(sh.neutral, 0);
});

t('розподіл блоку при розвороті дзеркалиться', () => {
  const c = S.emptyCounts();
  S.addAnswers(c, new Array(25).fill(5)); // блок 1: два пункти -> 5, два зворотних -> 1
  const d = S.blockDistribution(S.BLOCKS[0], c);
  assert.strictEqual(d[0], 50); assert.strictEqual(d[4], 50);
  assert.ok(Math.abs(d.reduce((a, b) => a + b, 0) - 100) < 1e-9);
});

t('підсумок при малій вибірці не розкриває розподіли', () => {
  const c = S.emptyCounts();
  S.addAnswers(c, new Array(25).fill(4));
  const s = S.buildSummary({ started: 3, completed: 1, by_day: [{ day: '2026-12-21', started: 3, completed: 1 }], counts: null });
  const text = JSON.stringify(s);
  assert.ok(text.includes('Недостатньо даних'));
  assert.ok(!text.includes('Найпоширеніші'));
  assert.ok(text.includes('Обмеження дослідження'));
});

t('підсумок при достатній вибірці містить усі розділи й без діагностичних слів', () => {
  const c = S.emptyCounts();
  for (let i = 0; i < 8; i++) S.addAnswers(c, Array.from({ length: 25 }, (_, k) => ((i + k) % 5) + 1));
  const s = S.buildSummary({ started: 10, completed: 8, by_day: [{ day: '2026-12-21', started: 10, completed: 8 }], counts: c });
  const heads = s.sections.map(x => x.heading);
  ['Вибірка та період', 'Середні показники за тематичними блоками', 'Основні тенденції',
    'Найпоширеніші відповіді', 'Загальний середній показник', 'Обмеження дослідження']
    .forEach(h => assert.ok(heads.includes(h), h));
  const text = JSON.stringify(s).toLowerCase();
  ['високий рівень', 'низький рівень', 'середній рівень', 'висока залежність', 'залежний від', 'діагноз', 'розлад виявлено']
    .forEach(w => assert.ok(!text.includes(w), w));
  // застереження про відсутність діагностичних категорій має бути присутнє
  assert.ok(text.includes('не застосовано'));
  assert.ok(text.includes('8'));
});

console.log('\nУсі тести пройдено: ' + passed);
