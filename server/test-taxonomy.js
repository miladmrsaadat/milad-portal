'use strict';
// Unit tests: taxonomy seed, legacy mapping, migration idempotence,
// deterministic auto-categorization, editable/reorderable overrides.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const t = require('./taxonomy');

// Seed: 13 categories + Inbox, unique ids/titles, valid accents, Inbox last.
assert.equal(t.SEED_CATEGORIES.length, 14);
assert.equal(t.SEED_CATEGORIES.at(-1).id, 'inbox');
assert.equal(new Set(t.SEED_CATEGORIES.map(c => c.id)).size, 14);
assert.equal(new Set(t.SEED_CATEGORIES.map(c => c.title)).size, 14);
for (const c of t.SEED_CATEGORIES) {
  assert.match(c.accent, /^#[0-9a-f]{6}$/);
  assert.ok(c.title && c.titleEn && c.icon, c.id);
}

// Legacy 9 mapping table is complete and lands on real seed ids.
assert.deepEqual(t.LEGACY_CATEGORY_MAP, {
  'موسیقی': 'music-suno', 'پرامپت': 'prompts', 'ویدیو': 'video-animation',
  'تصویر': 'images-photography', 'سند و آموزش': 'education', 'لینک': 'inbox',
  'نرم‌افزار': 'dev-github', 'ایده': 'app-ideas', 'متفرقه': 'inbox',
});
for (const id of Object.values(t.LEGACY_CATEGORY_MAP)) assert.ok(t.isCategoryId(id));

// Resolution accepts id / Persian / English / legacy, rejects unknowns.
assert.equal(t.resolveCategoryId('prompts'), 'prompts');
assert.equal(t.resolveCategoryId('پرامپت‌ها'), 'prompts');
assert.equal(t.resolveCategoryId('Music & Suno'), 'music-suno');
assert.equal(t.resolveCategoryId('نرم افزار'), 'dev-github'); // ZWNJ-less spelling
assert.equal(t.resolveCategoryId('چیز نامعلوم'), null);
assert.equal(t.resolveCategoryId(''), null);
assert.equal(t.resolveCategoryId(42), null);

// Migration: every legacy value maps, original preserved, idempotent.
for (const [legacy, id] of Object.entries(t.LEGACY_CATEGORY_MAP)) {
  const once = t.migrateItem({ id: 'x', title: 'نمونه', category: legacy });
  assert.equal(once.categoryId, id, legacy);
  assert.equal(once.category, t.titleOf(id));
  if (once.category !== legacy) assert.equal(once.legacyCategory, legacy);
  assert.deepEqual(t.migrateItem(once), once, 'idempotent: ' + legacy);
}
// Unknown / missing -> Inbox, never guessed; other fields untouched.
assert.deepEqual(t.migrateItem({ title: 'a', category: 'نامعلوم', tags: ['x'] }),
  { title: 'a', category: 'صندوق ورودی', tags: ['x'], categoryId: 'inbox', legacyCategory: 'نامعلوم' });
assert.equal(t.migrateItem({ title: 'a' }).categoryId, 'inbox');
assert.equal(t.migrateItem(null).categoryId, 'inbox');
// A valid categoryId wins over a stale title; title re-syncs to the taxonomy.
const renamed = t.applyTaxonomy({ overrides: { prompts: { title: 'پرامپت‌های من' } } });
const kept = t.migrateItem({ categoryId: 'prompts', category: 'پرامپت' }, renamed);
assert.deepEqual([kept.categoryId, kept.category, kept.legacyCategory], ['prompts', 'پرامپت‌های من', 'پرامپت']);
assert.deepEqual(t.migrateItem(kept, renamed), kept);
// Invalid categoryId falls back to the title mapping.
assert.equal(t.migrateItem({ categoryId: 'nope', category: 'ویدیو' }).categoryId, 'video-animation');

// Deterministic auto-categorization: format beats topic, kind fallback, Inbox.
const cases = [
  ['link', 'آموزش سونو https://example.com', 'music-suno'],
  ['text', 'پرامپت ساخت عکس پرتره', 'prompts'],
  ['pdf', 'مقاله‌ی هوش مصنوعی', 'research-pdfs'],
  ['link', 'دوره‌ی هوش مصنوعی', 'education'],
  ['link', 'ابزار هوش مصنوعی تازه', 'ai-tools'],
  ['link', 'https://github.com/x/y', 'dev-github'],
  ['link', 'ویدیوی یوتیوب', 'video-animation'],
  ['text', 'لوگو و برندینگ شرکت', 'design-branding'],
  ['text', 'بازاریابی و تبلیغات', 'business-marketing'],
  ['text', 'ایده‌ی اپلیکیشن تازه', 'app-ideas'],
  ['text', 'پروژه‌ی ویرا', 'projects'],
  ['text', 'یادداشت شخصی امروز', 'personal-notes'],
  ['image', 'عکس پرتره', 'images-photography'],
  ['image', 'IMG_001', 'images-photography'],
  ['video', 'clip', 'video-animation'],
  ['audio', 'track', 'music-suno'],
  ['pdf', 'document', 'research-pdfs'],
  ['link', 'https://example.com/unknown', 'inbox'],
  ['text', 'چیز بی‌ربط', 'inbox'],
  ['file', 'archive.bin', 'inbox'],
];
for (const [kind, words, id] of cases) assert.equal(t.categorize(kind, words), id, words);

// Overrides: reorder + rename/icon/accent, unknown dropped, Inbox pinned last.
const edited = t.normalizeTaxonomy({
  order: ['prompts', 'inbox', 'prompts', 'bogus', 'music-suno'],
  overrides: { prompts: { title: 'پرامپت‌های من', icon: '🔥', accent: '#FF0000' }, bogus: { title: 'x' }, inbox: { accent: 'red' } },
});
assert.deepEqual(edited.order.slice(0, 2), ['prompts', 'music-suno']);
assert.equal(edited.order.at(-1), 'inbox');
assert.equal(edited.order.length, 14);
assert.equal(new Set(edited.order).size, 14);
const applied = t.applyTaxonomy(edited);
assert.deepEqual([applied[0].title, applied[0].icon, applied[0].accent], ['پرامپت‌های من', '🔥', '#ff0000']);
assert.equal(applied.at(-1).accent, '#94a3b8'); // invalid accent dropped
assert.equal(t.isDefaultTaxonomy(null), true);
assert.equal(t.isDefaultTaxonomy(edited), false);
assert.deepEqual(t.normalizeTaxonomy(edited), edited); // normalize is idempotent
// Overrides identical to the seed are dropped (client saves every row).
assert.equal(t.isDefaultTaxonomy({ overrides: { prompts: { title: 'پرامپت‌ها', icon: '✨', accent: '#c084fc' } } }), true);

// Store: persists, reloads, resets to seed.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-taxonomy-'));
try {
  const error = (code, message, status) => Object.assign(Error(message), { code, status });
  const store = t.createTaxonomyStore({ dir, error });
  assert.equal(store.list()[0].id, 'ai-tools');
  store.update({ order: ['music-suno'], overrides: { 'music-suno': { title: 'آهنگ‌ها' } } });
  const reloaded = t.createTaxonomyStore({ dir, error });
  assert.deepEqual([reloaded.list()[0].id, reloaded.list()[0].title], ['music-suno', 'آهنگ‌ها']);
  assert.equal(reloaded.isDefault(), false);
  reloaded.reset();
  assert.equal(reloaded.isDefault(), true);
  assert.equal(reloaded.list()[0].id, 'ai-tools');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

console.log('test-taxonomy: PASS');
