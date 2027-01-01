'use strict';

const COLORS = new Set(['amber', 'rose', 'mint', 'sky', 'lavender']);
const LIMIT = 300;

function createStickerBoard({ loadDb, persistDb, withWriteLock, readJsonBody, json, error, now, createTask }) {
  return async (req, res, actor) => {
    if (req.method === 'GET') {
      const { db } = loadDb();
      return json(res, 200, { revision: db.stickerRevision || 0, notes: (db.stickers || []).filter(note => !note.archived) });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, POST' });
    const origin = req.headers.origin;
    if (origin && !['http://' + req.headers.host, 'https://' + req.headers.host].includes(origin)) {
      throw error('invalid_origin', 'درخواست باید از همین پورتال بیاید.', 403);
    }
    const data = await readJsonBody(req);
    if (!data || !/^[a-f0-9-]{36}$/.test(data.id) || !['save', 'archive', 'move', 'task'].includes(data.action)) {
      throw error('invalid_sticker_action', 'اطلاعات عملیات یادداشت معتبر نیست.', 422);
    }
    return withWriteLock(() => {
      const { db } = loadDb();
      const notes = db.stickers ||= [];
      const note = notes.find(entry => entry.id === data.id);
      if (data.action === 'task' && note?.taskId) {
        return json(res, 200, { note, duplicate: true });
      }
      if (db.emergencyStop) throw error('emergency_stop', 'توقف اضطراری فعال است.', 423);
      const revision = db.stickerRevision || 0;
      if (data.expectedRevision !== revision) throw error('sticker_revision_conflict', 'دیوار در پنجرهٔ دیگری تغییر کرد. فهرست را تازه کنید.', 409);
      if (note?.archived || (!note && data.action !== 'save')) throw error('sticker_not_found', 'یادداشت پیدا نشد.', 404);
      const at = now();
      db.stickerRevision = revision + 1;
      if (data.action === 'save') {
        if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 2000 ||
            typeof data.category !== 'string' || data.category.length > 60 || !COLORS.has(data.color) ||
            (data.projectId !== null && !db.projects.some(project => project.id === data.projectId))) {
          throw error('invalid_sticker', 'متن، رنگ یا پروژهٔ یادداشت معتبر نیست.', 422);
        }
        const changes = { text: data.text.trim(), category: data.category.trim(), color: data.color, projectId: data.projectId, updatedAt: at };
        if (note) Object.assign(note, changes);
        else {
          if (notes.length >= LIMIT) throw error('sticker_limit', 'ظرفیت دیوار یادداشت پر شده است.', 409);
          notes.unshift({ ...changes, id: data.id, createdAt: at });
        }
      } else if (data.action === 'archive') {
        note.archived = true;
        note.updatedAt = at;
      } else if (data.action === 'move') {
        const target = notes.find(entry => !entry.archived && entry.id === data.targetId);
        if (!target || target === note) throw error('invalid_sticker_target', 'جایگاه مقصد معتبر نیست.', 422);
        const index = notes.indexOf(target);
        notes.splice(notes.indexOf(note), 1);
        notes.splice(index, 0, note);
      } else {
        const key = 'sticker-task-' + note.id;
        if (db.idempotency[key]) throw error('sticker_task_conflict', 'رسید تبدیل با این یادداشت سازگار نیست.', 409);
        const result = createTask(db, {
          title: note.text.split('\n')[0].slice(0, 300),
          notes: note.text, category: note.category, projectId: note.projectId,
        }, key, actor, ({ task, receipt }) => {
          note.taskId = task.id;
          note.receiptId = receipt.id;
          note.updatedAt = at;
        });
        return json(res, 201, { ...result, note });
      }
      persistDb(db);
      return json(res, 200, { revision: db.stickerRevision, notes: notes.filter(entry => !entry.archived) });
    });
  };
}

module.exports = { createStickerBoard };
