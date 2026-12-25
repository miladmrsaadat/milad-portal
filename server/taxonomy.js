'use strict';
// MindVault taxonomy for Toop: 13 seed categories + Inbox, migration-safe from the
// legacy 9 Persian category names. Items carry a stable `categoryId`; `category`
// stays as the current Persian title for display/back-compat, and the first
// migration preserves the original value in `legacyCategory`. Migration is pure
// and idempotent: migrateItem(migrateItem(x)) deep-equals migrateItem(x), and an
// unknown/missing category always lands in Inbox instead of being guessed.
const fs = require('node:fs');
const path = require('node:path');

const TAXONOMY_VERSION = 1;
const INBOX_ID = 'inbox';

// Seed order is the default shelf order; Inbox is always pinned last.
const SEED_CATEGORIES = [
  { id: 'ai-tools', title: 'ابزارهای هوش مصنوعی', titleEn: 'AI Tools & Agents', icon: '🤖', accent: '#38bdf8' },
  { id: 'prompts', title: 'پرامپت‌ها', titleEn: 'Prompts', icon: '✨', accent: '#c084fc' },
  { id: 'app-ideas', title: 'ایده‌های اپ و وب‌سایت', titleEn: 'App & Website Ideas', icon: '💡', accent: '#facc15' },
  { id: 'dev-github', title: 'توسعه و گیت‌هاب', titleEn: 'Development & GitHub', icon: '💻', accent: '#34d399' },
  { id: 'business-marketing', title: 'کسب‌وکار و مارکتینگ', titleEn: 'Business & Marketing', icon: '📈', accent: '#fb923c' },
  { id: 'design-branding', title: 'طراحی و برندینگ', titleEn: 'Design & Branding', icon: '🎨', accent: '#f472b6' },
  { id: 'video-animation', title: 'ویدیو و انیمیشن', titleEn: 'Video & Animation', icon: '🎬', accent: '#f87171' },
  { id: 'music-suno', title: 'موسیقی و سونو', titleEn: 'Music & Suno', icon: '🎵', accent: '#a78bfa' },
  { id: 'education', title: 'آموزش و راهنما', titleEn: 'Education & Tutorials', icon: '🎓', accent: '#2dd4bf' },
  { id: 'research-pdfs', title: 'پژوهش و اسناد', titleEn: 'Research & PDFs', icon: '📚', accent: '#93c5fd' },
  { id: 'images-photography', title: 'تصویر و عکاسی', titleEn: 'Images & Photography', icon: '🖼', accent: '#fda4af' },
  { id: 'personal-notes', title: 'یادداشت‌های شخصی', titleEn: 'Personal Notes', icon: '📝', accent: '#fbbf24' },
  { id: 'projects', title: 'پروژه‌ها', titleEn: 'Projects', icon: '🗂', accent: '#4ade80' },
  { id: INBOX_ID, title: 'صندوق ورودی', titleEn: 'Inbox / Unclassified', icon: '📥', accent: '#94a3b8' },
];
const SEED_BY_ID = new Map(SEED_CATEGORIES.map(c => [c.id, c]));
const isCategoryId = value => typeof value === 'string' && SEED_BY_ID.has(value);

// Legacy 9 -> seed. «لینک»/«متفرقه» carry no topic, so they go to Inbox rather
// than inventing one; «ایده» keeps its idea-ness in app-ideas.
const LEGACY_CATEGORY_MAP = {
  'موسیقی': 'music-suno',
  'پرامپت': 'prompts',
  'ویدیو': 'video-animation',
  'تصویر': 'images-photography',
  'سند و آموزش': 'education',
  'لینک': INBOX_ID,
  'نرم‌افزار': 'dev-github',
  'ایده': 'app-ideas',
  'متفرقه': INBOX_ID,
};

const normText = value => String(value || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه')
  .replace(/[\u064b-\u0652\u0670]/g, '').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

// Resolve any historical spelling (id, Persian title, English title, legacy
// name) to a seed id, or null when it is not a known category at all.
function resolveCategoryId(value) {
  if (isCategoryId(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const wanted = normText(value);
  for (const c of SEED_CATEGORIES) {
    if (wanted === normText(c.title) || wanted === normText(c.titleEn) || wanted === c.id) return c.id;
  }
  for (const [legacy, id] of Object.entries(LEGACY_CATEGORY_MAP)) {
    if (wanted === normText(legacy)) return id;
  }
  return null;
}

// User edits (rename / icon / accent / reorder) live as overrides on the seed,
// never as a replacement taxonomy, so a reset always returns to a known state
// and no item can be orphaned by an edit. Unknown ids/fields are dropped.
function normalizeTaxonomy(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const order = [];
  if (Array.isArray(raw.order)) {
    for (const id of raw.order) if (isCategoryId(id) && id !== INBOX_ID && !order.includes(id)) order.push(id);
  }
  for (const c of SEED_CATEGORIES) if (c.id !== INBOX_ID && !order.includes(c.id)) order.push(c.id);
  order.push(INBOX_ID);
  const overrides = {};
  if (raw.overrides && typeof raw.overrides === 'object') {
    for (const [id, value] of Object.entries(raw.overrides)) {
      if (!isCategoryId(id) || !value || typeof value !== 'object') continue;
      const clean = {};
      if (typeof value.title === 'string' && value.title.trim()) clean.title = value.title.trim().slice(0, 60);
      if (typeof value.icon === 'string' && value.icon.trim()) clean.icon = [...value.icon.trim()].slice(0, 4).join('');
      if (typeof value.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.accent)) clean.accent = value.accent.toLowerCase();
      const seed = SEED_BY_ID.get(id);
      for (const key of Object.keys(clean)) if (clean[key] === seed[key]) delete clean[key];
      if (Object.keys(clean).length) overrides[id] = clean;
    }
  }
  return { version: TAXONOMY_VERSION, order, overrides };
}
const isDefaultTaxonomy = stored => {
  const n = normalizeTaxonomy(stored);
  return !Object.keys(n.overrides).length && n.order.every((id, i) => id === SEED_CATEGORIES[i].id);
};
// Effective category list (seed + overrides, in stored order) for API/UI.
function applyTaxonomy(stored) {
  const n = normalizeTaxonomy(stored);
  return n.order.map(id => ({ ...SEED_BY_ID.get(id), ...(n.overrides[id] || {}) }));
}
const titleOf = (id, categories) => {
  const list = categories || SEED_CATEGORIES;
  const found = list.find(c => c.id === id) || SEED_BY_ID.get(id) || SEED_BY_ID.get(INBOX_ID);
  return found.title;
};

// Pure migration of one stored row. A valid categoryId wins (it is the user's
// latest explicit choice); otherwise the legacy/current title is mapped;
// anything unknown goes to Inbox. The original title is kept once in
// legacyCategory so the migration is auditable and reversible by hand.
function migrateItem(item, categories) {
  const source = item && typeof item === 'object' ? item : {};
  const categoryId = isCategoryId(source.categoryId) ? source.categoryId
    : resolveCategoryId(source.category) || INBOX_ID;
  const title = titleOf(categoryId, categories);
  const out = { ...source, categoryId, category: title };
  if (typeof source.legacyCategory === 'string' && source.legacyCategory) {
    out.legacyCategory = source.legacyCategory;
  } else if (typeof source.category === 'string' && source.category.trim() && normText(source.category) !== normText(title)) {
    out.legacyCategory = source.category.trim().slice(0, 120);
  } else {
    delete out.legacyCategory;
  }
  return out;
}
const migrateItems = (items, categories) => (Array.isArray(items) ? items : []).map(x => migrateItem(x, categories));

// Deterministic auto-categorization for new captures. Rule order is the spec:
// strong format signals (music, prompt, research, tutorial) beat topic signals,
// so «آموزش سونو» is music and «دوره‌ی هوش مصنوعی» is education. No keyword and
// no kind signal means Inbox — never a guessed topic.
const RULES = [
  ['music-suno', /suno|سونو|\bmusic\b|\bsong\b|lyric|آهنگ|موسیقی|ترانه|ملودی|خواننده/],
  ['prompts', /\bprompt\b|پرامپت/],
  ['research-pdfs', /مقاله|پژوهش|تحقیق|\bresearch\b|\bpaper\b|\bdoi\b|چکیده/],
  ['education', /آموزش|دوره|tutorial|درس|یادگیری|راهنمای|کلاس/],
  ['ai-tools', /chatgpt|gemini|claude|هوش مصنوعی|مدل زبانی|\bagent\b|ایجنت|چت بات|چت‌بات/],
  ['dev-github', /github|gitlab|گیت هاب|گیت‌هاب|\brepo\b|برنامه نویسی|برنامه‌نویسی|javascript|typescript|python|\bapi\b|باگ|دیپلوی|deploy|سرور|کدنویسی|\.(exe|apk|msi|zip|js|py)\b/],
  ['video-animation', /youtube|یوتیوب|آپارات|ویدیو|انیمیشن|موشن|تدوین|runway|kling|ریلز/],
  ['design-branding', /figma|فیگما|لوگو|برندینگ|هویت بصری|گرافیک|بنر|پوستر|طراحی رابط|ui\/ux/],
  ['business-marketing', /مارکتینگ|بازاریابی|کسب و کار|کسب‌وکار|تبلیغات|\bseo\b|سئو|فروشگاه|مشتری/],
  ['app-ideas', /ایده|اپلیکیشن|وب سایت|وب‌سایت|\bapp\b|استارتاپ/],
  ['projects', /پروژه/],
  ['personal-notes', /یادداشت شخصی|خاطره|روزانه|شخصی/],
  ['images-photography', /عکس|تصویر|عکاسی|\bphoto\b|پرتریت|پرتره/],
];
const KIND_FALLBACK = { image: 'images-photography', video: 'video-animation', audio: 'music-suno', pdf: 'research-pdfs' };
function categorize(kind, words) {
  const text = normText(words);
  for (const [id, pattern] of RULES) if (pattern.test(text)) return id;
  return KIND_FALLBACK[kind] || INBOX_ID;
}

// Persisted overrides next to items.json (toop-box/taxonomy.json), atomic write,
// same permissions as the rest of the Toop store.
function createTaxonomyStore({ dir, error }) {
  const file = path.join(dir, 'taxonomy.json');
  function load() {
    try { return normalizeTaxonomy(JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) {
      if (e.code === 'ENOENT') return normalizeTaxonomy(null);
      throw error('toop_taxonomy_unreadable', 'دسته‌بندی توپ خوانده نشد. فایل اصلی دست‌نخورده ماند.', 500);
    }
  }
  function save(stored) {
    const clean = normalizeTaxonomy(stored);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file + '.tmp', JSON.stringify(clean), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    return clean;
  }
  return {
    file,
    stored: load,
    list: () => applyTaxonomy(load()),
    isDefault: () => isDefaultTaxonomy(load()),
    update: input => save(input),
    reset: () => save(null),
  };
}

module.exports = { TAXONOMY_VERSION, INBOX_ID, SEED_CATEGORIES, LEGACY_CATEGORY_MAP, isCategoryId,
  resolveCategoryId, normalizeTaxonomy, isDefaultTaxonomy, applyTaxonomy, titleOf,
  migrateItem, migrateItems, categorize, createTaxonomyStore };
