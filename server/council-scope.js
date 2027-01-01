'use strict';

const fs = require('node:fs');
const {createHash} = require('node:crypto');

const identity = id => id === 'jb' ? 'gp' : id;
const hash = data => createHash('sha256').update(data).digest('hex');
const keyFor = id => {
  const key = process.env['TEAM_CHAT_' + identity(id).toUpperCase()] || '';
  if (identity(id) !== 'gp') return key;
  const legacy = process.env.TEAM_CHAT_JB || '';
  return key && legacy && key !== legacy ? '' : key || legacy;
};

// Only write a migration backup immediately before replacing a legacy file.
// An interrupted retry accepts an existing backup only with identical bytes.
function archive(file) {
  if (!fs.existsSync(file)) return;
  const bytes = fs.readFileSync(file);
  const target = file + '.pre-v2-' + hash(bytes);
  try { fs.writeFileSync(target, bytes, {flag:'wx', mode:0o600, flush:true}); }
  catch(e) {
    if (e.code !== 'EEXIST' || !fs.lstatSync(target).isFile() ||
        !bytes.equals(fs.readFileSync(target))) throw e;
  }
}

function migrate(db) {
  if (db.schemaVersion === 2) {
    if (!Array.isArray(db.grants)) throw Error('Invalid council grants');
    return db;
  }
  if (db.schemaVersion != null && db.schemaVersion !== 1) throw Error('Unknown council schema');
  if (db.extra.some(a => a.id === 'gp')) throw Error('Owner reconciliation required for GP');
  db.schemaVersion = 2;
  db.grants = [];
  for (const t of db.tasks) {
    t.by = identity(t.by);
    t.owner = identity(t.owner);
    if (t.updatedBy) t.updatedBy = identity(t.updatedBy);
    Object.assign(t, {
      taskId:t.id, agentId:t.owner, executorId:null, projectId:null, projectTitle:null,
      scope:'shared', correlationId:'legacy-' + hash(t.id), revision:1, approvedBy:null,
      audit:[{action:'legacy', by:t.by, at:t.at, revision:1, title:t.title, status:t.status}]
    });
  }
  for (const post of db.posts) post.from = identity(post.from);
  for (const r of db.receipts) {
    r.actor = identity(r.actor);
    r.receiptId ||= 'legacy-' + hash(JSON.stringify([r.actor,r.key,r.digest]));
  }
  Object.defineProperty(db, 'needsBackup', {value:true});
  return db;
}

function allowed(db, actor, projectId, projects) {
  if (actor === 'owner') return true;
  if (!projectId) return false;
  const grant = db.grants.find(g => g.actor === actor && g.projectId === projectId);
  return !!grant && !grant.revokedAt && Date.parse(grant.expiresAt) > Date.now() &&
    projects.some(p => p.id === projectId);
}

function visible(db, actor, task, projects) {
  return actor === 'owner' || (task.scope === 'shared' && !task.projectId) ||
    allowed(db, actor, task.projectId, projects);
}

module.exports = {identity,keyFor,migrate,archive,allowed,visible};
