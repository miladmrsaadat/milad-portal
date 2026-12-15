'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

const SCHEMA_VERSION = 'milad-cover-art/1';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const IMAGE_MODES = Object.freeze(['Fast', 'Standard', 'Max']);
const ASPECT_RATIOS = Object.freeze(['1:1', '9:16', '16:9']);
const GENERATION_TYPES = Object.freeze(['new', 'edit', 'song-context', 'reference-based']);
const REFERENCE_ROLES = Object.freeze(['subject', 'style', 'color_lighting', 'composition']);
const COVER_STATUSES = Object.freeze(['draft', 'candidate', 'approved', 'applied']);
const IMAGE_TYPES = Object.freeze({
  'image/png': { extension: 'png', test: b => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  'image/jpeg': { extension: 'jpg', test: b => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/webp': { extension: 'webp', test: b => b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
});

function fail(code, message, status = 422) {
  const error = new Error(message); error.code = code; error.status = status; return error;
}
function validId(value) { return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value); }
function text(value, name, max, { required = false } = {}) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw fail('cover_invalid_field', `${name} must be a string${required ? ' with content' : ''} of at most ${max} characters.`);
  return value.trim();
}
function validatePromptParts(value) {
  if (value == null) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('cover_prompt_parts_invalid', 'promptParts must be an object.');
  const keys = ['mainSubject', 'scene', 'mood', 'palette', 'lighting', 'style', 'culturalHints', 'avoid'];
  const result = {};
  for (const key of keys) result[key] = text(value[key], `promptParts.${key}`, 500);
  result.includeText = value.includeText === true;
  result.includeLogo = value.includeLogo === true;
  return result;
}
function validateReferences(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 4) throw fail('cover_reference_limit', 'At most four reference images are allowed.', 413);
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || !validId(item.assetId) || !REFERENCE_ROLES.includes(item.role)) throw fail('cover_reference_invalid', `references[${index}] must contain an assetId and a supported role.`);
    return { assetId: item.assetId, role: item.role };
  });
}
function validateCoverInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('cover_input_invalid', 'Cover input must be a JSON object.');
  const projectId = input.projectId;
  const songId = input.songId || projectId;
  if (!validId(projectId) || !validId(songId) || songId !== projectId) throw fail('cover_song_binding_invalid', 'songId must bind to the canonical music project ID.');
  const mode = input.mode || 'Standard';
  const aspectRatio = input.aspectRatio || '1:1';
  const generationType = input.generationType || 'new';
  if (!IMAGE_MODES.includes(mode)) throw fail('cover_mode_invalid', 'mode must be Fast, Standard, or Max.');
  if (!ASPECT_RATIOS.includes(aspectRatio)) throw fail('cover_aspect_ratio_invalid', 'aspectRatio must be 1:1, 9:16, or 16:9.');
  if (!GENERATION_TYPES.includes(generationType)) throw fail('cover_generation_type_invalid', 'generationType is unsupported.');
  const coverAssetId = input.coverAssetId == null || input.coverAssetId === '' ? null : input.coverAssetId;
  const parentCoverId = input.parentCoverId == null || input.parentCoverId === '' ? null : input.parentCoverId;
  const audioVersionId = input.audioVersionId == null || input.audioVersionId === '' ? null : input.audioVersionId;
  if (coverAssetId && !validId(coverAssetId)) throw fail('cover_asset_id_invalid', 'coverAssetId is invalid.');
  if (parentCoverId && !validId(parentCoverId)) throw fail('cover_parent_id_invalid', 'parentCoverId is invalid.');
  if (audioVersionId && !validId(audioVersionId)) throw fail('cover_audio_version_invalid', 'audioVersionId is invalid.');
  if (generationType === 'edit' && !parentCoverId) throw fail('cover_parent_required', 'An edit must create a child candidate and reference its parent cover.');
  const importedFrom = input.importedFrom === 'suno-visuals' ? 'suno-visuals' : null;
  return {
    projectId, songId, audioVersionId, title: text(input.title, 'title', 200),
    prompt: text(input.prompt, 'prompt', 4000), refinedPrompt: text(input.refinedPrompt, 'refinedPrompt', 4000),
    promptParts: validatePromptParts(input.promptParts), mode, aspectRatio, generationType,
    references: validateReferences(input.references), coverAssetId, parentCoverId,
    importedFrom, notes: text(input.notes, 'notes', 1200),
  };
}
function inspectImage({ filename, mimeType, size, header }) {
  if (!Number.isSafeInteger(size) || size <= 0) throw fail('cover_image_missing', 'A non-empty image is required.');
  if (size > MAX_IMAGE_BYTES) throw fail('cover_image_too_large', 'Image exceeds the 15 MiB limit.', 413);
  if (typeof filename !== 'string' || !/^[^\\/]{1,180}$/.test(filename) || filename === '.' || filename === '..') throw fail('cover_filename_invalid', 'Image filename is invalid.');
  const spec = IMAGE_TYPES[mimeType];
  if (!spec || !Buffer.isBuffer(header) || !spec.test(header)) throw fail('cover_image_format_unsupported', 'Image must be a supported PNG, JPEG, or WebP file with matching bytes.');
  const extension = filename.split('.').pop().toLowerCase();
  const validExtension = spec.extension === 'jpg' ? ['jpg', 'jpeg'].includes(extension) : extension === spec.extension;
  if (!validExtension) throw fail('cover_image_extension_mismatch', 'Image extension does not match its verified MIME type.');
  return { filename, mimeType, extension };
}
async function decodeImageFile(filePath) {
  const decoderError = (code, message, status = 422) => fail(code, message, status);
  const run = async (command, args) => {
    try { return await execFileAsync(command, args, { encoding: 'utf8', timeout: 8000, maxBuffer: 64 * 1024, windowsHide: true }); }
    catch (error) {
      if (error.code === 'ENOENT') throw decoderError('cover_image_decoder_unavailable', 'The server image decoder is unavailable; image storage is disabled.', 503);
      if (error.killed || error.signal === 'SIGTERM' || error.signal === 'SIGKILL') throw decoderError('cover_image_decode_timeout', 'Image decoding exceeded the server time limit.');
      throw decoderError('cover_image_decode_failed', 'Image content is invalid or could not be fully decoded.');
    }
  };
  const probe = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', filePath]);
  const dimensions = String(probe.stdout || '').trim().match(/^(\d+)x(\d+)$/);
  if (!dimensions) throw decoderError('cover_image_decode_failed', 'Image dimensions could not be decoded.');
  const width = Number(dimensions[1]); const height = Number(dimensions[2]);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw decoderError('cover_image_decode_failed', 'Image dimensions are invalid.');
  if (width > 12000 || height > 12000 || width * height > MAX_IMAGE_PIXELS) {
    throw decoderError('cover_image_dimensions_unsupported', 'Image dimensions exceed the server limits.', 413);
  }
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1', '-max_pixels', String(MAX_IMAGE_PIXELS), '-protocol_whitelist', 'file,pipe', '-i', path.resolve(filePath), '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-']);
  return { width, height };
}
function assetId({ projectId, role, sha256 }) {
  return `casset_${crypto.createHash('sha256').update(`${projectId}\n${role}\n${sha256}`).digest('hex').slice(0, 40)}`;
}
function promptText(parts) {
  const labels = [['mainSubject', 'Subject'], ['scene', 'Scene'], ['mood', 'Mood'], ['palette', 'Palette'], ['lighting', 'Lighting'], ['style', 'Style'], ['culturalHints', 'Cultural / architectural cues'], ['avoid', 'Avoid']];
  const output = labels.filter(([key]) => parts[key]).map(([key, label]) => `${label}: ${parts[key]}`);
  if (parts.includeText) output.push('Include text only if the exact wording is supplied by the user.');
  if (parts.includeLogo) output.push('Include a logo only from an explicitly provided, authorized asset.');
  return output.join('\n');
}

module.exports = { SCHEMA_VERSION, MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, IMAGE_MODES, ASPECT_RATIOS, GENERATION_TYPES, REFERENCE_ROLES, COVER_STATUSES, inspectImage, decodeImageFile, validateCoverInput, validatePromptParts, validateReferences, assetId, promptText };
