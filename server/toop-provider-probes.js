'use strict';

// Only owner-configured read-only tokens are used. Requests carry no inbox data.
const endpoints = {
  'google-tasks': {
    env: 'MILAD_TOOP_GOOGLE_TASKS_READ_TOKEN',
    url: 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=1',
    scope: 'task_lists_preview', field: 'items', optional: true,
  },
  'google-drive': {
    env: 'MILAD_TOOP_GOOGLE_DRIVE_READ_TOKEN',
    url: 'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=nextPageToken,files(id)&q=trashed%20%3D%20false',
    scope: 'drive_file_metadata_preview', field: 'files',
  },
  youtube: {
    env: 'MILAD_TOOP_YOUTUBE_READ_TOKEN',
    url: 'https://www.googleapis.com/youtube/v3/playlists?part=id&mine=true&maxResults=1',
    scope: 'owned_playlists_preview', field: 'items',
  },
  github: {
    env: 'MILAD_TOOP_GITHUB_READ_TOKEN',
    url: 'https://api.github.com/user/repos?per_page=1',
    scope: 'accessible_repositories_preview',
  },
};

function createToopProviderProbes(env, request = fetch) {
  const probes = {};
  for (const [id, config] of Object.entries(endpoints)) {
    const token = env[config.env]?.trim();
    if (!token) continue;
    probes[id] = async () => {
      const { scope } = config;
      let response;
      let data;
      try {
        response = await request(config.url, {
          method: 'GET',
          headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
        });
        if (response.ok) data = await response.json();
        else await response.body?.cancel();
      } catch (err) {
        return { ok: false, scope, code: err.name === 'TimeoutError' ? 'timeout' : err instanceof SyntaxError ? 'invalid_response' : 'network_error' };
      }
      if (!response.ok) return { ok: false, scope, code: 'http_' + response.status };
      const rows = config.field
        ? data?.[config.field] ?? (config.optional && data?.kind === 'tasks#taskLists' ? [] : null)
        : data;
      if (!Array.isArray(rows) || rows.length > 1) return { ok: false, scope, code: 'invalid_response' };
      return { ok: true, scope, count: rows.length, limited: !!data?.nextPageToken || /rel="next"/.test(response.headers.get('link') || '') };
    };
  }
  return probes;
}

module.exports = { createToopProviderProbes };
