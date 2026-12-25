'use strict';
/* Node unit test: state logic with a localStorage shim. Run: node test/test-acceptance-panel.js */
const assert = require('node:assert');
const A = require('../v6/assets/js/acceptance-panel.js');

const shim = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m }; };
let tick = 0;
const now = () => '2026-12-25T20:00:0' + (tick++) + '+03:30';
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

check('seed covers module table + gates, unique ids, valid fields', () => {
  assert.ok(A.ITEMS.length >= 28, 'seed size ' + A.ITEMS.length);
  assert.strictEqual(new Set(A.ITEMS.map((i) => i.id)).size, A.ITEMS.length);
  for (const i of A.ITEMS) {
    assert.ok(i.title && i.module && i.page && i.feature && i.expected && i.actual, i.id);
    assert.ok(i.completion >= 0 && i.completion <= 100, i.id);
    assert.ok(['P0', 'P1', 'P2'].includes(i.priority), i.id);
    assert.ok(A.ENG_FA[i.engStatus], i.id + ' ' + i.engStatus);
  }
  assert.ok(A.ITEMS.some((i) => i.id === 'acc-09' && i.engStatus === 'owner'));
  assert.ok(A.ITEMS.some((i) => i.id === 'acc-16'));
});

check('approve/reject/needs-change persist across store instances', () => {
  const s = shim();
  const a = A.createStore(s, now);
  assert.strictEqual(a.setVerdict('acc-06', 'approved'), true);
  assert.strictEqual(a.setVerdict('acc-09', 'rejected'), true);
  assert.strictEqual(a.setVerdict('acc-16', 'needs-change'), true);
  assert.strictEqual(a.setVerdict('nope', 'approved'), false);
  assert.strictEqual(a.setVerdict('acc-06', 'maybe'), false);
  const b = A.createStore(s, now); // reload from same localStorage
  assert.strictEqual(A.verdictOf(b.state, 'acc-06'), 'approved');
  assert.strictEqual(A.verdictOf(b.state, 'acc-09'), 'rejected');
  assert.strictEqual(A.verdictOf(b.state, 'acc-a'), 'pending');
  assert.ok(s._m.has(A.STORE_KEY));
});

check('feedback saves, trims empty decisions, survives reload', () => {
  const s = shim(); const a = A.createStore(s, now);
  a.setFeedback('acc-a', 'شاخص مالی باید به داده‌ی واقعی وصل شود');
  assert.strictEqual(A.createStore(s, now).decision('acc-a').feedback, 'شاخص مالی باید به داده‌ی واقعی وصل شود');
  a.setFeedback('acc-a', '   ');
  assert.strictEqual(a.state.decisions['acc-a'], undefined);
  a.setVerdict('acc-b', 'approved'); a.setVerdict('acc-b', null);
  assert.strictEqual(a.state.decisions['acc-b'], undefined);
});

check('corrupted storage falls back to empty state', () => {
  const s = shim(); s.setItem(A.STORE_KEY, '{broken');
  assert.deepStrictEqual(A.createStore(s, now).state.decisions, {});
  assert.deepStrictEqual(A.sanitize({ decisions: { 'acc-06': { verdict: 'hack', feedback: 7 }, ghost: { verdict: 'approved' } } }).decisions, {});
});

check('filters: status/module/priority/search (Persian-normalized)', () => {
  const s = shim(); const a = A.createStore(s, now);
  a.setVerdict('acc-09', 'rejected'); a.setVerdict('acc-06', 'approved'); a.setFeedback('acc-a', 'اصلاح شود');
  assert.deepStrictEqual(A.filterItems(a.state, { status: 'rejected' }).map((i) => i.id), ['acc-09']);
  assert.deepStrictEqual(A.filterItems(a.state, { status: 'modified' }).map((i) => i.id).sort(), ['acc-09', 'acc-a']);
  assert.ok(A.filterItems(a.state, { priority: 'P0' }).every((i) => i.priority === 'P0'));
  assert.ok(A.filterItems(a.state, { module: 'موسیقی (F)' }).map((i) => i.id).includes('acc-f'));
  assert.ok(A.filterItems(a.state, { status: 'blocked' }).map((i) => i.id).includes('acc-13'));
  assert.ok(A.filterItems(a.state, { query: 'قفل بصري' }).map((i) => i.id).includes('acc-09')); // Arabic ي normalized
  assert.strictEqual(A.filterItems(a.state, { query: 'چیزی-که-نیست' }).length, 0);
});

check('summary counts and percentages', () => {
  const s = shim(); const a = A.createStore(s, now);
  a.setVerdict('acc-06', 'approved'); a.setVerdict('acc-09', 'rejected'); a.setVerdict('acc-16', 'needs-change');
  const sum = A.summarize(a.state);
  assert.strictEqual(sum.total, A.ITEMS.length);
  assert.deepStrictEqual([sum.approved, sum.rejected, sum.needsChange, sum.pending], [1, 1, 1, sum.total - 3]);
  assert.strictEqual(sum.reviewedPct, Math.round(3 / sum.total * 100));
  assert.ok(sum.avgCompletion > 0 && sum.avgCompletion < 100);
});

check('next/prev navigation wraps within filtered list', () => {
  const list = A.ITEMS.slice(0, 3);
  assert.strictEqual(A.neighbor(list, list[0].id, 1).id, list[1].id);
  assert.strictEqual(A.neighbor(list, list[0].id, -1).id, list[2].id);
  assert.strictEqual(A.neighbor(list, list[2].id, 1).id, list[0].id);
  assert.strictEqual(A.neighbor([], 'x', 1), null);
  assert.strictEqual(A.neighbor(list, 'missing', 1).id, list[0].id);
});

check('correction report includes rejected/modified + feedback, excludes pending', () => {
  const s = shim(); const a = A.createStore(s, now);
  a.setVerdict('acc-09', 'rejected'); a.setFeedback('acc-09', 'ریل پیشرفت مثل رفرنس نیست');
  a.setVerdict('acc-06', 'approved');
  a.setFeedback('acc-a', 'شاخص‌ها واقعی شوند');
  const md = A.buildCorrectionReport(a.state, '2026-12-25');
  assert.ok(md.includes('# گزارش اصلاحات پذیرش مالک'));
  assert.ok(md.includes('قفل بصری UI/UX') && md.includes('ریل پیشرفت مثل رفرنس نیست'));
  assert.ok(md.includes('مرکز فرماندهی') && md.includes('شاخص‌ها واقعی شوند'));
  assert.ok(md.includes('## تأییدشده‌ها') && md.includes('بازیابی و ممیزی مخزن'));
  assert.ok(!md.includes('استودیو کاراکتر')); // pending, no feedback -> excluded
  assert.ok(md.includes('نیازمند اقدام 2'));
});

check('reset clears persisted decisions', () => {
  const s = shim(); const a = A.createStore(s, now);
  a.setVerdict('acc-06', 'approved'); a.reset();
  assert.strictEqual(A.verdictOf(A.createStore(s, now).state, 'acc-06'), 'pending');
});

console.log('\n' + passed + ' tests passed');
