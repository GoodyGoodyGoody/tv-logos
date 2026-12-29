// Standalone public-repository updater. No site credentials or third-party packages.
import { createHash } from 'node:crypto';
import { readFile, readdir, mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const WEEK = 7 * 24 * 60 * 60 * 1000;
export const BUDGET = 980_000_000;
export const HUMAN_FIX_RESERVE = 40_000_000;
export const PLACEHOLDER_REPEAT_LIMIT = 20;
const MAX_IMAGE = 5 * 1024 * 1024;
const USER_AGENT = 'BroadcastAtlas-TVLogos/1.0 (+https://logos.broadcastatlas.com)';
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const unique = values => [...new Set(values.filter(Boolean))].sort(compare);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function imgurFile(url) {
  if (typeof url !== 'string') return null;
  const match = /^https?:\/\/i\.imgur\.com\/([a-z0-9]+\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp))(?:\?[^#\s]*)?(?:#[^\s]*)?$/i.exec(url);
  return match ? `imgur/${match[1]}` : null;
}
const CHANNEL_FILE_RE = /^channels\/([A-Za-z0-9][A-Za-z0-9._-]*\.[a-z]{2})(?:@([A-Za-z0-9][A-Za-z0-9._-]*))?\.(png|jpe?g|webp)$/;
const CHANNEL_OTHER_FILE_RE = /^channels-other\/([A-Za-z0-9][A-Za-z0-9._-]*)\.(png|jpe?g|webp)$/;
const CHANNEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.[a-z]{2}$/;
const FEED_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SKIP_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.[a-z]{2}(?:@[A-Za-z0-9][A-Za-z0-9._-]*)?$/;
export function channelFile(file) {
  if (typeof file !== 'string' || file.includes('..') || file.includes('\\')) return null;
  const match = CHANNEL_FILE_RE.exec(file);
  return match ? { file, channel_id: match[1], feed: match[2] ?? null } : null;
}
export function channelOtherFile(file) {
  if (typeof file !== 'string' || file.includes('..') || file.includes('\\')) return null;
  const match = CHANNEL_OTHER_FILE_RE.exec(file);
  return match ? { file, channel_id: match[1] } : null;
}
export function channelStem(channelId, feed = null) {
  return feed ? `channels/${channelId}@${feed}` : `channels/${channelId}`;
}
const validFile = file => typeof file === 'string' && file.startsWith('imgur/') && imgurFile(`https://i.imgur.com/${file.slice(6)}`) === file;
const madeFile = file => typeof file === 'string' && !file.includes('..') && /^made\/[A-Za-z0-9][A-Za-z0-9._@-]*\.(png|jpe?g|webp)$/.test(file);
const validTakedown = file => validFile(file) || channelFile(file) !== null || channelOtherFile(file) !== null || madeFile(file);
function isGeneratedAvatarUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const host = new URL(value.trim()).hostname.toLowerCase();
    return host === 'ui-avatars.com' || host.endsWith('.ui-avatars.com');
  } catch { return false; }
}
function validHttpUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 2048) return null;
  let parsed;
  try { parsed = new URL(value.trim()); } catch { return null; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (/^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?fc|\[?fd|\[?fe80)/i.test(host)) return null;
  return parsed.href;
}
export function catalogSources(logos, channels, skipIds = new Set()) {
  if (!Array.isArray(logos) || !Array.isArray(channels) || !channels.length || channels.some(c =>
    !c || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name || !/^[A-Z]{2}$/.test(c.country))) throw new Error('Invalid upstream catalogs');
  const names = new Map(channels.map(c => [c.id, c]));
  const groups = new Map();
  const unsupported = new Set();
  const channelCandidates = new Map();
  const imgurCoveredStems = new Set();
  let skippedRows = 0;
  for (const logo of logos) {
    if (!logo || typeof logo.url !== 'string' || typeof logo.channel !== 'string' || !logo.channel) throw new Error('Invalid logo row');
    const channel = names.get(logo.channel);
    const feed = typeof logo.feed === 'string' && FEED_ID_RE.test(logo.feed) ? logo.feed : null;
    if (skipIds.has(logo.channel) || (feed && skipIds.has(`${logo.channel}@${feed}`))) { skippedRows++; continue; }
    const file = imgurFile(logo.url);
    if (file) {
      const group = groups.get(file) ?? { file, imgur_url: `https://i.imgur.com/${file.slice(6)}`, channel_ids: [], channel_names: [], countries: [] };
      // logos.json uses "channel"; channel names/countries come from channels.json.
      group.channel_ids = unique([...group.channel_ids, feed ? `${logo.channel}@${feed}` : logo.channel]);
      group.channel_names = unique([...group.channel_names, channel?.name]);
      group.countries = unique([...group.countries, channel?.country]);
      groups.set(file, group);
      if (CHANNEL_ID_RE.test(logo.channel)) imgurCoveredStems.add(channelStem(logo.channel, feed));
      continue;
    }
    if (/^https?:\/\/i\.imgur\.com\//i.test(logo.url)) {
      unsupported.add(logo.url);
      continue;
    }
    // Non-Imgur channel logo from iptv-org's logos.json.
    if (channel?.is_nsfw === true) continue;
    if (!CHANNEL_ID_RE.test(logo.channel)) continue;
    const safeUrl = validHttpUrl(logo.url);
    if (!safeUrl || isGeneratedAvatarUrl(safeUrl)) continue;
    const stem = channelStem(logo.channel, feed);
    if (!channelCandidates.has(stem)) {
      channelCandidates.set(stem, {
        stem,
        channel_id: logo.channel,
        feed,
        source_url: safeUrl,
        channel_names: channel?.name ? [channel.name] : [],
        countries: channel?.country ? [channel.country] : [],
      });
    }
  }
  // Exclude repeated placeholder non-Imgur URLs shared across > 20 distinct channels.
  const urlChannels = new Map();
  for (const item of channelCandidates.values()) {
    const set = urlChannels.get(item.source_url) ?? new Set();
    set.add(item.channel_id);
    urlChannels.set(item.source_url, set);
  }
  const channelSources = [...channelCandidates.values()]
    .filter(item => !imgurCoveredStems.has(item.stem) && (urlChannels.get(item.source_url)?.size ?? 0) <= PLACEHOLDER_REPEAT_LIMIT)
    .sort((a, b) => compare(a.stem, b.stem));
  if (!groups.size && !unsupported.size && !channelSources.length && !skippedRows) throw new Error('Empty Imgur catalog refused');
  return {
    sources: [...groups.values()].sort((a, b) => compare(a.file, b.file)),
    unsupported: [...unsupported].sort(compare),
    channelSources,
  };
}
export function coverageFor(sources, entries, blocked, missing, now) {
  const held = new Set(entries.map(e => e.file));
  const takenDown = new Set(blocked);
  const unavailable = new Set(missing.filter(m => now - Date.parse(m.checked_at) < WEEK).map(m => m.file));
  const eligible = sources.filter(s => !takenDown.has(s.file));
  const served = eligible.filter(s => held.has(s.file)).length;
  const absent = eligible.filter(s => !held.has(s.file) && unavailable.has(s.file)).length;
  // Unchecked URLs count as still served: uncertainty must never inflate coverage.
  const denominator = eligible.length - absent;
  const percent = denominator ? Math.floor(served / denominator * 10000) / 100 : 0;
  return { total: sources.length, mirrored: served, missing: absent, taken_down: sources.length - eligible.length,
    remaining: denominator - served, percent, status: percent >= 95 ? 'ready' : 'being filled' };
}
const csvCell = value => `"${(/^[=+@\-\t\r]/.test(value) ? "'" : '') + value.replaceAll('"', '""')}"`;
export function indexCsv(entries) {
  const cols = ['imgur_url', 'file', 'format', 'width', 'height', 'bytes', 'sha256', 'channel_ids', 'channel_names', 'countries'];
  return cols.join(',') + '\r\n' + [...entries].sort((a, b) => compare(a.file, b.file)).map(e => cols.map(c => {
    const value = e[c];
    return csvCell(Array.isArray(value) ? unique(value).join(' | ') : value == null ? '' : String(value));
  }).join(',')).join('\r\n') + (entries.length ? '\r\n' : '');
}
export function channelsIndexCsv(channels, channelsOther = []) {
  const cols = ['file', 'channel_id', 'feed', 'channel_names', 'countries', 'bytes', 'sha256', 'source_url', 'origin'];
  const rows = [
    ...channels.map(c => ({
      file: c.file, channel_id: c.channel_id, feed: c.feed ?? '',
      channel_names: unique(c.channel_names ?? []).join(' | '),
      countries: unique(c.countries ?? []).join(' | '),
      bytes: String(c.bytes), sha256: c.sha256,
      source_url: c.source_url ?? '', origin: c.origin ?? 'sent in',
    })),
    ...channelsOther.map(c => ({
      file: c.file, channel_id: c.channel_id, feed: '',
      channel_names: unique(c.channel_names ?? []).join(' | '),
      countries: unique(c.countries ?? []).join(' | '),
      bytes: String(c.bytes), sha256: c.sha256,
      source_url: c.source_url ?? '', origin: c.origin ?? 'from the station',
    })),
  ].sort((a, b) => compare(a.file, b.file));
  return cols.join(',') + '\r\n' + rows.map(r => cols.map(c => csvCell(r[c])).join(',')).join('\r\n') + (rows.length ? '\r\n' : '');
}
async function optionalJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}
async function boundedBytes(response, limit) {
  if (!response.body) throw new Error('Missing response body');
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error('Response exceeds byte limit'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}
// Verify an image signature rather than accepting HTTP 200 error HTML. No re-encoding.
function imageFormat(bytes) {
  const head = bytes.subarray(0, 512).toString('utf8');
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (/^GIF8[79]a/.test(head)) return 'gif';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (head.startsWith('RIFF') && head.slice(8,12) === 'WEBP') return 'webp';
  if (bytes.subarray(4,8).toString() === 'ftyp' && /avif|avis/.test(head.slice(8,40))) return 'avif';
  if (head.startsWith('BM')) return 'bmp';
  if (bytes.subarray(0,4).equals(Buffer.from([0,0,1,0]))) return 'ico';
  if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(head)) return 'svg';
  throw new Error('Not a recognizable original image');
}
function staticChannelFormat(bytes) {
  const format = imageFormat(bytes);
  if (format === 'png') {
    // Reject APNG.
    let offset = 8;
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset);
      const type = bytes.subarray(offset + 4, offset + 8).toString('ascii');
      const next = offset + 12 + length;
      if (next > bytes.length) return null;
      if (type === 'acTL') return null;
      if (type === 'IEND') break;
      offset = next;
    }
    return { format: 'png', ext: 'png' };
  }
  if (format === 'jpeg') return { format: 'jpeg', ext: 'jpg' };
  if (format === 'webp') {
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const fourCC = bytes.subarray(offset, offset + 4).toString('ascii');
      const chunkSize = bytes.readUInt32LE(offset + 4);
      const dataOffset = offset + 8;
      if (dataOffset + chunkSize > bytes.length) return null;
      if (fourCC === 'ANIM' || fourCC === 'ANMF') return null;
      if (fourCC === 'VP8X' && chunkSize >= 10 && (bytes[dataOffset] & 0x02) !== 0) return null;
      offset = dataOffset + chunkSize + (chunkSize & 1);
    }
    return { format: 'webp', ext: 'webp' };
  }
  return null;
}
export async function run({ dir, logos, channels, apply = false, cap = 1000, budget = BUDGET,
  reserve = budget === BUDGET ? HUMAN_FIX_RESERVE : 0, now = Date.now(), request = fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), onPublication = () => {} }) {
  if (!Number.isInteger(cap) || cap < 1 || cap > 1000) throw new Error('Cap must be 1..1000');
  if (!Number.isInteger(budget) || budget < 1 || budget > BUDGET) throw new Error('Invalid Pages budget');
  if (!Number.isInteger(reserve) || reserve < 0 || reserve > budget) throw new Error('Invalid reserve budget');
  const manifest = await optionalJson(join(dir, 'manifest.json'), { version: 1, entries: [] });
  const blocked = await optionalJson(join(dir, 'takedowns.json'), []);
  const removedList = await optionalJson(join(dir, 'removed.json'), []);
  const skipList = await optionalJson(join(dir, 'skip.json'), []);
  const missing = await optionalJson(join(dir, 'missing.json'), []);
  const state = await optionalJson(join(dir, 'fetch-state.json'), { cursor: '', retry_after: null });
  if (manifest.version !== 1 || !Array.isArray(manifest.entries) || !Array.isArray(blocked) || !blocked.every(validTakedown) ||
    !Array.isArray(removedList) || !removedList.every(validTakedown) ||
    !Array.isArray(skipList) || !skipList.every(id => typeof id === 'string' && SKIP_ID_RE.test(id)) ||
    !Array.isArray(missing) || missing.some(m => (!validFile(m.file) && typeof m.file !== 'string') || !Number.isFinite(Date.parse(m.checked_at))) ||
    typeof state.cursor !== 'string' || (state.retry_after !== null && !Number.isFinite(Date.parse(state.retry_after)))) throw new Error('Invalid mirror state');
  const skipIds = new Set(skipList);
  const { sources, unsupported, channelSources } = catalogSources(logos, channels, skipIds);
  const coverageForCatalog = (entries, missing) => ({ ...coverageFor(sources, entries, blocked, missing, now), unsupported: unsupported.length });
  const hostRetryAfter = state.host_retry_after && typeof state.host_retry_after === 'object' ? { ...state.host_retry_after } : {};
  const entries = new Map();
  const removedFiles = new Set(removedList);
  for (const entry of manifest.entries) {
    if (!validFile(entry.file) || blocked.includes(entry.file) || entries.has(entry.file)) throw new Error('Invalid manifest file');
    const bytes = await readFile(join(dir, entry.file)).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!bytes) { removedFiles.add(entry.file); continue; }
    let format;
    try { format = imageFormat(bytes); } catch { throw new Error('Existing image integrity failed'); }
    if (!bytes.length || bytes.length > MAX_IMAGE) throw new Error('Existing image integrity failed');
    entries.set(entry.file, { ...entry, format, bytes: bytes.length, sha256: digest(bytes) });
  }
  const onDisk = await readdir(join(dir, 'imgur')).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const sourcesByFile = new Map(sources.map(s => [s.file, s]));
  for (const name of onDisk) {
    const file = `imgur/${name}`;
    if (entries.has(file)) continue;
    const source = sourcesByFile.get(file);
    if (!validFile(file) || !source || blocked.includes(file)) throw new Error('Unindexed image; inspect before updating');
    const bytes = await readFile(join(dir, file));
    if (!bytes.length || bytes.length > MAX_IMAGE) throw new Error('Invalid image size');
    entries.set(file, { ...source, format: imageFormat(bytes), width: null, height: null, bytes: bytes.length, sha256: digest(bytes) });
  }

  const channelsById = new Map(channels.map(c => [c.id, c]));
  const prevChannelsByFile = new Map((manifest.channels ?? []).map(c => [c.file, c]));
  const prevOtherByFile = new Map((manifest.channels_other ?? []).map(c => [c.file, c]));
  const blockedStems = new Set(blocked.map(f => {
    const parsed = channelFile(f);
    return parsed ? channelStem(parsed.channel_id, parsed.feed) : null;
  }).filter(Boolean));
  const removedStems = new Set(removedList.map(f => {
    const parsed = channelFile(f);
    return parsed ? channelStem(parsed.channel_id, parsed.feed) : null;
  }).filter(Boolean));

  const channelItems = await readdir(join(dir, 'channels'), { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return []; throw error;
  });
  const channelEntriesMap = new Map();
  const existingChannelStems = new Set();
  const channelShaCounts = new Map();
  for (const item of channelItems) {
    if (item.name.startsWith('.')) continue;
    if (item.isSymbolicLink() || !item.isFile()) throw new Error('Unexpected entry in channels/');
    const rel = `channels/${item.name}`;
    if (blocked.includes(rel)) throw new Error('Taken-down channel logo still on disk');
    const parsed = channelFile(rel);
    if (!parsed) continue;
    const bytes = await readFile(join(dir, rel));
    const sha = digest(bytes);
    const meta = channelsById.get(parsed.channel_id);
    const prev = prevChannelsByFile.get(rel);
    const entry = {
      file: rel,
      channel_id: parsed.channel_id,
      feed: parsed.feed,
      channel_ids: [parsed.channel_id],
      channel_names: unique([...(prev?.channel_names ?? []), meta?.name]),
      countries: unique([...(prev?.countries ?? []), meta?.country]),
      bytes: bytes.length,
      sha256: sha,
      ...(prev?.source_url !== undefined ? { source_url: prev.source_url } : {}),
      ...(prev?.origin !== undefined ? { origin: prev.origin } : {}),
    };
    channelEntriesMap.set(rel, entry);
    existingChannelStems.add(channelStem(parsed.channel_id, parsed.feed));
    channelShaCounts.set(sha, (channelShaCounts.get(sha) ?? 0) + 1);
  }
  // Record previously indexed channels/ files that were deleted on GitHub so we never put them back.
  for (const prev of manifest.channels ?? []) {
    if (!channelEntriesMap.has(prev.file) && !blocked.includes(prev.file)) {
      removedFiles.add(prev.file);
      const parsed = channelFile(prev.file);
      if (parsed) removedStems.add(channelStem(parsed.channel_id, parsed.feed));
    }
  }

  const channelOtherItems = await readdir(join(dir, 'channels-other'), { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return []; throw error;
  });
  const channelOtherEntries = [];
  const onDiskOtherFiles = new Set();
  for (const item of channelOtherItems) {
    if (item.name.startsWith('.')) continue;
    if (item.isSymbolicLink() || !item.isFile()) throw new Error('Unexpected entry in channels-other/');
    const rel = `channels-other/${item.name}`;
    if (blocked.includes(rel)) throw new Error('Taken-down channel logo still on disk');
    const parsed = channelOtherFile(rel);
    if (!parsed) continue;
    onDiskOtherFiles.add(rel);
    const bytes = await readFile(join(dir, rel));
    const prev = prevOtherByFile.get(rel);
    channelOtherEntries.push({
      file: rel,
      channel_id: parsed.channel_id,
      channel_names: prev?.channel_names ?? [],
      countries: prev?.countries ?? [],
      bytes: bytes.length,
      sha256: digest(bytes),
      source_url: prev?.source_url ?? null,
      origin: prev?.origin ?? 'from the station',
    });
  }
  channelOtherEntries.sort((a, b) => compare(a.file, b.file));
  for (const prev of manifest.channels_other ?? []) {
    if (!onDiskOtherFiles.has(prev.file) && !blocked.includes(prev.file)) {
      removedFiles.add(prev.file);
    }
  }

  // Human-made pictures use the same exact ID filename convention. They are
  // indexed for ordinary public users; nobody needs access to this checkout.
  const madeItems = await readdir(join(dir, 'made'), { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const madeEntries = [];
  for (const item of madeItems) {
    if (item.name.startsWith('.')) continue;
    if (!item.isFile() || item.isSymbolicLink()) throw new Error('Unexpected entry in made/');
    const file = `made/${item.name}`;
    if (!madeFile(file) || blocked.includes(file)) throw new Error('Invalid or taken-down made picture');
    const bytes = await readFile(join(dir, file));
    if (!bytes.length || bytes.length > MAX_IMAGE || !staticChannelFormat(bytes)) throw new Error('Invalid made image');
    const upstream = channelFile(file.replace(/^made\//, 'channels/'));
    const internalId = item.name.replace(/\.[^.]+$/, '');
    if (!upstream && !channelOtherFile(`channels-other/${item.name}`)) throw new Error('Invalid made channel ID');
    madeEntries.push({ file, channel_id: upstream?.channel_id ?? internalId, feed: upstream?.feed ?? null,
      internal: !upstream, bytes: bytes.length, sha256: digest(bytes) });
  }
  madeEntries.sort((a, b) => compare(a.file, b.file));
  for (const prev of manifest.made ?? []) if (!madeEntries.some(e => e.file === prev.file) && !blocked.includes(prev.file)) removedFiles.add(prev.file);

  const missingByFile = new Map(missing.map(m => [m.file, m]));
  const pending = sources.filter(s => !blocked.includes(s.file) && !removedFiles.has(s.file) && !entries.has(s.file) &&
    (!missingByFile.has(s.file) || now - Date.parse(missingByFile.get(s.file).checked_at) >= WEEK));
  const ordered = [...pending.filter(s => s.file > state.cursor), ...pending.filter(s => s.file <= state.cursor)];
  const candidates = ordered.slice(0, cap);
  const cooling = state.retry_after !== null && Date.parse(state.retry_after) > now;

  // Non-Imgur channel logos from iptv-org's logos.json not yet in imgur/ or channels/.
  const channelCursor = typeof state.channel_cursor === 'string' ? state.channel_cursor : '';
  const pendingChannels = channelSources.filter(s =>
    !existingChannelStems.has(s.stem) &&
    !blockedStems.has(s.stem) &&
    !removedStems.has(s.stem) &&
    (!missingByFile.has(s.stem) || now - Date.parse(missingByFile.get(s.stem).checked_at) >= WEEK),
  );
  const orderedChannels = [...pendingChannels.filter(s => s.stem > channelCursor), ...pendingChannels.filter(s => s.stem <= channelCursor)];
  const eligibleChannels = orderedChannels.filter(s => {
    const host = new URL(s.source_url).hostname.toLowerCase();
    const until = hostRetryAfter[host];
    return !until || Date.parse(until) <= now;
  });

  if (!apply) {
    const imgurList = cooling ? [] : candidates.map(s => s.file);
    const channelList = eligibleChannels.slice(0, Math.max(0, cap - imgurList.length)).map(s => s.stem);
    return {
      mode: 'dry-run',
      coverage: coverageForCatalog([...entries.values()], missing),
      unsupported,
      would_fetch: imgurList,
      would_fetch_channels: channelList,
      pending: pending.length,
      pending_channels: pendingChannels.length,
      cooling_until: cooling ? state.retry_after : null,
    };
  }
  const additions = new Map();
  const readme = await readFile(join(dir, 'README.md'), 'utf8');
  if (!/<!-- coverage:start -->[\s\S]*?<!-- coverage:end -->/.test(readme)) throw new Error('README coverage marker missing; nothing written');
  // Measure unchanged files once; rebuild large indexes only near the limit.
  const generated = new Set(['manifest.json', 'missing.json', 'unsupported.json', 'removed.json', 'fetch-state.json', 'index.csv', 'channels.csv', 'README.md']);
  async function overhead(path, relative = '') {
    let total = 0;
    for (const item of await readdir(path, { withFileTypes: true })) {
      if (!relative && (item.name === '.git' || item.name === 'imgur' || item.name === 'channels')) continue;
      const name = relative ? `${relative}/${item.name}` : item.name;
      if (item.isSymbolicLink()) throw new Error('Unexpected symlink');
      if (item.isDirectory()) total += await overhead(join(path,item.name), name);
      else if (!generated.has(name)) total += (await readFile(join(path,item.name))).length;
    }
    return total;
  }
  const fixedBytes = await overhead(dir);
  // Metadata is additive too: keep historical names and all old files.
  for (const source of sources) {
    const entry = entries.get(source.file);
    if (!entry) continue;
    // Old manifests lost feed specificity. Replace the mappings for a current
    // upstream channel, retaining historical IDs from unrelated channels.
    const currentIds = new Set(source.channel_ids.map(id => id.split('@')[0]));
    entry.channel_ids = unique([...entry.channel_ids.filter(id => !currentIds.has(id.split('@')[0])), ...source.channel_ids]);
    for (const key of ['channel_names', 'countries']) entry[key] = unique([...entry[key], ...source[key]]);
  }
  for (const [host, until] of Object.entries(hostRetryAfter)) {
    if (!Number.isFinite(Date.parse(until)) || Date.parse(until) <= now) delete hostRetryAfter[host];
  }
  const nextState = {
    cursor: state.cursor,
    retry_after: cooling ? state.retry_after : null,
    ...(channelCursor || pendingChannels.length ? { channel_cursor: channelCursor } : {}),
    ...(Object.keys(hostRetryAfter).length ? { host_retry_after: hostRetryAfter } : {}),
  };
  function publication() {
    onPublication();
    const sorted = [...entries.values()].sort((a,b) => compare(a.file,b.file));
    const sortedChannels = [...channelEntriesMap.values()].sort((a,b) => compare(a.file,b.file));
    const absent = [...missingByFile.values()].sort((a,b) => compare(a.file,b.file));
    const removedSorted = [...removedFiles].sort(compare);
    const coverage = coverageForCatalog(sorted, absent);
    const newlyCoveredByReal = new Set();
    for (const e of sortedChannels) if (additions.has(e.file)) newlyCoveredByReal.add(e.feed ? `${e.channel_id}@${e.feed}` : e.channel_id);
    for (const e of sorted) if (additions.has(e.file)) for (const cid of e.channel_ids) newlyCoveredByReal.add(cid);
    const madeKey = m => m.internal ? `internal:${m.channel_id}` : (m.feed ? `${m.channel_id}@${m.feed}` : m.channel_id);
    const activeMade = madeEntries.filter(m => !newlyCoveredByReal.has(madeKey(m)));
    const supersededMade = madeEntries.filter(m => newlyCoveredByReal.has(madeKey(m)));
    const files = new Map();
    const putJson = (file, value) => files.set(file, Buffer.from(JSON.stringify(value, null, 2) + '\n'));
    const manifestObj = { version: 1, entries: sorted, channels: sortedChannels, coverage };
    if (activeMade.length || manifest.made) manifestObj.made = activeMade;
    if (channelOtherEntries.length) manifestObj.channels_other = channelOtherEntries;
    putJson('manifest.json', manifestObj);
    putJson('missing.json', absent);
    putJson('unsupported.json', unsupported);
    if (removedSorted.length) putJson('removed.json', removedSorted);
    const stateToWrite = {
      cursor: nextState.cursor,
      retry_after: nextState.retry_after,
      ...(nextState.channel_cursor ? { channel_cursor: nextState.channel_cursor } : {}),
      ...(Object.keys(hostRetryAfter).length ? { host_retry_after: hostRetryAfter } : {}),
    };
    putJson('fetch-state.json', stateToWrite);
    files.set('index.csv', Buffer.from(indexCsv(sorted)));
    if (sortedChannels.length || channelOtherEntries.length) {
      files.set('channels.csv', Buffer.from(channelsIndexCsv(sortedChannels, channelOtherEntries)));
    }
    const status = `${coverage.status === 'ready' ? 'Coverage' : 'Being filled'}: **${coverage.mirrored.toLocaleString('en-US')} / ${(coverage.total - coverage.taken_down - coverage.missing).toLocaleString('en-US')} (${coverage.percent}%)** of Imgur logos not known to be unavailable; ${coverage.missing} confirmed missing, ${coverage.taken_down} taken down, ${coverage.unsupported} unsupported URLs excluded (see [unsupported.json](unsupported.json)). Unchecked URLs count toward the target. Announced only at 95% coverage.`;
    files.set('README.md', Buffer.from(readme.replace(/<!-- coverage:start -->[\s\S]*?<!-- coverage:end -->/, `<!-- coverage:start -->\n${status}\n<!-- coverage:end -->`)));
    const imgurSize = sorted.reduce((sum,e) => sum + e.bytes, 0);
    const channelsSize = sortedChannels.reduce((sum,e) => sum + e.bytes, 0);
    const supersededBytes = supersededMade.reduce((sum,e) => sum + e.bytes, 0);
    const size = imgurSize + channelsSize + [...files.values()].reduce((sum,b) => sum + b.length, 0) + Math.max(0, fixedBytes - supersededBytes);
    return { files, coverage, size, supersededMade };
  }
  let attempts = 0, stopped = null;
  let published = publication();
  if (published.size > budget) throw new Error('Pages size budget exceeded by existing publication; nothing written');
  const addLimit = Math.max(0, budget - reserve);
  const stopReason = () => (reserve > 0 ? 'reserve' : 'budget');
  let upperSize = published.size;
  const nearLimit = () => upperSize >= addLimit - 10_000_000;
  for (const source of cooling ? [] : candidates) {
    if (nearLimit()) {
      const current = publication();
      if (current.size > budget) { stopped = 'budget'; break; }
      published = current;
      upperSize = current.size;
      if (published.size >= addLimit) { stopped = stopReason(); break; }
    }
    const previousCursor = nextState.cursor;
    // Bound cursor/retry/missing rows and changing coverage/README numbers.
    // JSON escaping can expand a filename, so measure that part explicitly.
    upperSize += Buffer.byteLength(JSON.stringify(source.file)) * 2 + 4096;
    // Wait AFTER every response too: even slow transfers cannot create request bursts.
    if (attempts) await sleep(1000);
    attempts++;
    let response;
    try { response = await request(source.imgur_url, { redirect: 'manual', signal: AbortSignal.timeout(20000) }); }
    catch { nextState.cursor = source.file; continue; }
    if (response.status === 429) {
      await response.body?.cancel();
      const retry = response.headers.get('retry-after');
      const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry ?? '') - now) / 1000;
      nextState.retry_after = new Date(now + Math.max(3600, Number.isFinite(seconds) ? seconds : 3600) * 1000).toISOString();
      stopped = '429'; break; // Leave cursor before the refused file so next run resumes here.
    }
    nextState.cursor = source.file;
    const location = response.headers.get('location');
    const removedRedirect = response.status >= 300 && response.status < 400 && location &&
      new URL(location, source.imgur_url).href === 'https://i.imgur.com/removed.png';
    if ([404, 410].includes(response.status) || removedRedirect) {
      await response.body?.cancel();
      missingByFile.set(source.file, { file: source.file, checked_at: new Date(now).toISOString() }); continue;
    }
    if (!response.ok) { await response.body?.cancel(); continue; }
    try {
      const bytes = await boundedBytes(response, MAX_IMAGE);
      const format = imageFormat(bytes);
      additions.set(source.file, bytes);
      const entry = { ...source, format, width: null, height: null, bytes: bytes.length, sha256: digest(bytes) };
      entries.set(source.file, entry);
      const previousMissing = missingByFile.get(source.file);
      missingByFile.delete(source.file);
      // Pretty JSON nesting adds indentation; twice the standalone entry size
      // bounds it. A one-row CSV includes its header, another safe overestimate.
      upperSize += bytes.length + 2 * Buffer.byteLength(JSON.stringify(entry, null, 2)) + Buffer.byteLength(indexCsv([entry]));
      if (!nearLimit()) continue;
      const proposed = publication();
      if (proposed.size > addLimit) {
        additions.delete(source.file);
        entries.delete(source.file);
        if (previousMissing) missingByFile.set(source.file, previousMissing);
        nextState.cursor = previousCursor;
        stopped = stopReason();
        break;
      }
      published = proposed;
      upperSize = proposed.size;
    } catch { /* Unknown/oversized responses are left pending, never labelled missing. */ }
  }

  // Fetch new non-Imgur channel logos from iptv-org's logos.json with the remaining run cap.
  let channelsAdded = 0;
  if (stopped !== 'budget' && stopped !== 'reserve' && attempts < cap) {
    for (const source of eligibleChannels) {
      if (attempts >= cap) break;
      if (existingChannelStems.has(source.stem)) continue;
      const host = new URL(source.source_url).hostname.toLowerCase();
      if (hostRetryAfter[host] && Date.parse(hostRetryAfter[host]) > now) continue;
      if (nearLimit()) {
        const current = publication();
        if (current.size > budget) { stopped = 'budget'; break; }
        published = current;
        upperSize = current.size;
        if (published.size >= addLimit) { stopped = stopReason(); break; }
      }
      const previousChannelCursor = nextState.channel_cursor;
      upperSize += 4096;
      if (attempts) await sleep(1000);
      attempts++;
      let response;
      try {
        response = await request(source.source_url, {
          redirect: 'follow',
          signal: AbortSignal.timeout(20000),
          headers: { 'user-agent': USER_AGENT },
        });
      } catch {
        nextState.channel_cursor = source.stem;
        continue;
      }
      if (response.status === 429) {
        await response.body?.cancel();
        const retry = response.headers.get('retry-after');
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry ?? '') - now) / 1000;
        hostRetryAfter[host] = new Date(now + Math.max(3600, Number.isFinite(seconds) ? seconds : 3600) * 1000).toISOString();
        nextState.channel_cursor = source.stem;
        continue;
      }
      nextState.channel_cursor = source.stem;
      if ([404, 410].includes(response.status)) {
        await response.body?.cancel();
        missingByFile.set(source.stem, { file: source.stem, checked_at: new Date(now).toISOString() });
        continue;
      }
      if (!response.ok) { await response.body?.cancel(); continue; }
      try {
        const bytes = await boundedBytes(response, MAX_IMAGE);
        const fmt = staticChannelFormat(bytes);
        if (!fmt) continue;
        const sha = digest(bytes);
        if ((channelShaCounts.get(sha) ?? 0) >= PLACEHOLDER_REPEAT_LIMIT) continue;
        const file = `${source.stem}.${fmt.ext}`;
        if (blocked.includes(file) || removedFiles.has(file) || channelEntriesMap.has(file)) continue;
        const entry = {
          file,
          channel_id: source.channel_id,
          feed: source.feed,
          channel_ids: [source.channel_id],
          channel_names: source.channel_names,
          countries: source.countries,
          bytes: bytes.length,
          sha256: sha,
          source_url: source.source_url,
          origin: 'from the station',
        };
        additions.set(file, bytes);
        channelEntriesMap.set(file, entry);
        existingChannelStems.add(source.stem);
        channelShaCounts.set(sha, (channelShaCounts.get(sha) ?? 0) + 1);
        const previousMissing = missingByFile.get(source.stem);
        missingByFile.delete(source.stem);
        upperSize += bytes.length + 2 * Buffer.byteLength(JSON.stringify(entry, null, 2)) + 512;
        if (nearLimit()) {
          const proposed = publication();
          if (proposed.size > addLimit) {
            additions.delete(file);
            channelEntriesMap.delete(file);
            existingChannelStems.delete(source.stem);
            channelShaCounts.set(sha, Math.max(0, (channelShaCounts.get(sha) ?? 1) - 1));
            if (previousMissing) missingByFile.set(source.stem, previousMissing);
            nextState.channel_cursor = previousChannelCursor;
            stopped = stopReason();
            break;
          }
          published = proposed;
          upperSize = proposed.size;
        }
        channelsAdded++;
      } catch { /* Unknown/oversized responses are left pending, never labelled missing. */ }
    }
  }

  let final = publication();
  // Even a missing verdict or cursor update can grow metadata at the limit.
  // Keep the last fitting publication; omitted verdicts remain pending next run.
  if (final.size > budget) { final = published; stopped = 'budget'; }
  const { files, coverage, size, supersededMade } = final;
  const changed = [];
  for (const [file, bytes] of [...additions, ...files]) {
    const old = await readFile(join(dir,file)).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (old?.equals(bytes)) continue;
    const subdir = file.includes('/') ? file.slice(0, file.indexOf('/')) : '.';
    await mkdir(join(dir, subdir), { recursive: true });
    await writeFile(join(dir,`${file}.tmp`), bytes, { flag: 'wx' });
    await rename(join(dir,`${file}.tmp`), join(dir,file));
    changed.push(file);
  }
  const removedMade = [];
  for (const item of supersededMade) {
    await unlink(join(dir, item.file)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    removedMade.push(item.file);
    changed.push(item.file);
  }
  return { mode: 'apply', attempts, added: additions.size, channels_added: channelsAdded, ...(removedMade.length ? { removed_made: removedMade } : {}), stopped, remaining_mb: (budget - size) / 1_000_000, coverage, changed };
}
export function printResult(result, log = console.log) {
  log(JSON.stringify(result, null, 2));
  if (result.stopped === 'reserve') {
    log('::notice::Automatic logo fetching stopped within 40 MB of the 980 MB Pages limit to leave room for human fixes (' + result.remaining_mb.toFixed(2) + ' MB left).');
  }
  if (result.remaining_mb < 20) log('::warning::Logo collection has ' + result.remaining_mb.toFixed(2) + ' MB left in its Pages budget.');
}
async function main() {
  const args = process.argv.slice(2);
  if (args.some(a => a !== '--apply' && a !== '--dry-run' && !a.startsWith('--fixture=') && !a.startsWith('--cap='))) throw new Error('Unknown flag');
  if (args.includes('--apply') && args.includes('--dry-run')) throw new Error('Choose apply or dry run');
  const fixture = args.find(a => a.startsWith('--fixture='))?.slice(10);
  if (fixture && args.includes('--apply')) throw new Error('Fixture CLI is dry-run only');
  // Production apply is restricted to the public repository's GitHub runner.
  if (args.includes('--apply') && (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== 'GoodyGoodyGoody/tv-logos')) throw new Error('Apply only on the approved public GitHub runner');
  const get = async name => {
    const response = await fetch(`https://iptv-org.github.io/api/${name}.json`, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Catalog unavailable: ${response.status}`);
    return JSON.parse((await boundedBytes(response, 30_000_000)).toString('utf8'));
  };
  const data = fixture ? JSON.parse(await readFile(fixture,'utf8')) : { logos: await get('logos'), channels: await get('channels') };
  const cap = Number(args.find(a => a.startsWith('--cap='))?.slice(6) ?? 1000);
  const result = await run({ dir: process.cwd(), ...data, apply: args.includes('--apply'), cap });
  printResult(result);
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main().catch(error => { console.error(error.message); process.exitCode = 1; });
