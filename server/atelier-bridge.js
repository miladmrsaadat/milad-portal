'use strict';

const defaultOrigin = 'http://127.0.0.1:4747';
const stageCode = /^[A-Z][A-Z0-9_]{0,63}$/;
const isBoolean = value => typeof value === 'boolean';

function config(env) {
  try {
    const url = new URL(env.MILAD_ATELIER_ORIGIN || defaultOrigin);
    const token = env.MILAD_ATELIER_PORTAL_TOKEN;
    if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        !token || !/^[!-~]{1,512}$/.test(token)) return null;
    return { origin: url.origin, browserAlias: 'http://localhost' + (url.port ? ':' + url.port : ''), token };
  } catch {
    return null;
  }
}

async function boundedJson(response) {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    await response.body?.cancel();
    throw new Error('Atelier content type');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(Buffer.concat(chunks).toString('utf8'));
      size += value.length;
      if (size > 24 * 1024) throw new Error('Atelier response size');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function projectStatus(source, projectId, origin) {
  const id = source.atelier_project_id;
  const music = source.music;
  const video = source.music_video;
  const clips = video?.clips;
  if (source.project_id !== projectId || !Number.isSafeInteger(id) || id < 1 ||
      typeof source.title !== 'string' || !source.title.trim() || source.title.length > 240 ||
      typeof source.stage !== 'string' || !stageCode.test(source.stage) ||
      !(source.manifest_status == null ||
        (typeof source.manifest_status === 'string' && stageCode.test(source.manifest_status))) ||
      !isBoolean(music?.winner_locked) || !isBoolean(music.mix_completed) ||
      !isBoolean(music.final_archived) || !isBoolean(video?.teaser_ready) ||
      !Number.isSafeInteger(clips) || clips < 0 || clips > 4) {
    throw new Error('Atelier status contract');
  }
  return {
    atelierProjectId: id,
    title: source.title,
    stage: source.stage,
    manifestStatus: source.manifest_status ?? null,
    music: {
      winnerLocked: music.winner_locked,
      mixCompleted: music.mix_completed,
      finalArchived: music.final_archived
    },
    musicVideo: { teaserReady: video.teaser_ready, clips },
    links: {
      music: origin + '/#/project/' + id,
      musicVideo: origin + '/#/project/' + id + '?studio=video',
      mix: origin + '/#/master/' + id
    }
  };
}

function createAtelierBridge({ loadDb, json, env = process.env, fetcher = fetch }) {
  const service = config(env);
  return async function atelierBridge(req, res, pathname) {
    const id = /^\/api\/v1\/atelier\/projects\/([A-Za-z0-9][A-Za-z0-9_-]{0,79})$/.exec(pathname)?.[1];
    if (!id) return json(res, 404, { error: 'not_found' });
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET');
      return json(res, 405, { error: 'read_only' });
    }
    if (!loadDb().db.projects.some(project => project.id === id && ['music', 'film'].includes(project.kind))) {
      return json(res, 404, { error: 'project_not_found' });
    }
    if (!service) return json(res, 200, { state: 'not_configured' });
    // Cookies are scoped by host, not port. Keep the two browser sessions on separate loopback names.
    const browserOrigin = /^localhost(?::\d+)?$/i.test(req.headers.host || '') ? service.origin : service.browserAlias;
    try {
      const response = await fetcher(service.origin + '/api/portal/studio/' + id, {
        headers: { authorization: 'Bearer ' + service.token, accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 404) return json(res, 200, { state: 'unlinked', launch: browserOrigin + '/' });
        if (response.status === 401 || response.status === 403) {
          return json(res, 503, { error: 'atelier_access_denied' });
        }
        return json(res, 503, { error: 'atelier_unavailable' });
      }
      const data = projectStatus(await boundedJson(response), id, browserOrigin);
      return json(res, 200, { state: 'linked', ...data });
    } catch {
      return json(res, 503, { error: 'atelier_unavailable' });
    }
  };
}

module.exports = { createAtelierBridge };
