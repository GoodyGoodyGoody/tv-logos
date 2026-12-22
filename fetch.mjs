// Standalone public-repository updater. No site credentials or third-party packages.
import { createHash } from 'node:crypto';
import { readFile, readdir, mkdir, writeFile, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const WEEK = 7 * 24 * 60 * 60 * 1000;
export const BUDGET = 980_000_000;
const MAX_IMAGE = 5 * 1024 * 1024;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const unique = values => [...new Set(values.filter(Boolean))].sort(compare);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function imgurFile(url) {
  if (typeof url !== 'string') return null;
  const match = /^https?:\/\/i\.imgur\.com\/([a-z0-9]+\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp))(?:\?[^#\s]*)?(?:#[^\s]*)?$/i.exec(url);
  return match ? `imgur/${match[1]}` : null;
}
const CHANNEL_FILE_RE = /^channels\/([A-Za-z0-9][A-Za-z0-9._-]*\.[a-z]{2})(?:@([A-Za-z0-9][A-Za-z0-9._-]*))?\.(png|jpe?g|webp)$/;
export function channelFile(file) {
  if (typeof file !== 'string' || file.includes('..') || file.includes('\\')) return null;
  const match = CHANNEL_FILE_RE.exec(file);
  return match ? { file, channel_id: match[1], feed: match[2] ?? null } : null;
}
const validFile = file => typeof file === 'string' && file.startsWith('imgur/') && imgurFile(`https://i.imgur.com/${file.slice(6)}`) === file;
const validTakedown = file => validFile(file) || channelFile(file) !== null;
export function catalogSources(logos, channels) {
  if (!Array.isArray(logos) || !Array.isArray(channels) || !channels.length || channels.some(c =>
    !c || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name || !/^[A-Z]{2}$/.test(c.country))) throw new Error('Invalid upstream catalogs');
  const names = new Map(channels.map(c => [c.id, c]));
  const groups = new Map();
  const unsupported = new Set();
  for (const logo of logos) {
    if (!logo || typeof logo.url !== 'string' || typeof logo.channel !== 'string' || !logo.channel) throw new Error('Invalid logo row');
    const file = imgurFile(logo.url);
    if (!file) {
      if (/^https?:\/\/i\.imgur\.com\//i.test(logo.url)) unsupported.add(logo.url);
      continue;
    }
    const group = groups.get(file) ?? { file, imgur_url: `https://i.imgur.com/${file.slice(6)}`, channel_ids: [], channel_names: [], countries: [] };
    // logos.json uses "channel"; channel names/countries come from channels.json.
    const channel = names.get(logo.channel);
    group.channel_ids = unique([...group.channel_ids, logo.channel]);
    group.channel_names = unique([...group.channel_names, channel?.name]);
    group.countries = unique([...group.countries, channel?.country]);
    groups.set(file, group);
  }
  if (!groups.size && !unsupported.size) throw new Error('Empty Imgur catalog refused');
  return { sources: [...groups.values()].sort((a, b) => compare(a.file, b.file)), unsupported: [...unsupported].sort(compare) };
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
export function indexCsv(entries) {
  const cols = ['imgur_url', 'file', 'format', 'width', 'height', 'bytes', 'sha256', 'channel_ids', 'channel_names', 'countries'];
  const cell = value => `"${(/^[=+@\-\t\r]/.test(value) ? "'" : '') + value.replaceAll('"', '""')}"`;
  return cols.join(',') + '\r\n' + [...entries].sort((a, b) => compare(a.file, b.file)).map(e => cols.map(c => {
    const value = e[c];
    return cell(Array.isArray(value) ? unique(value).join(' | ') : value == null ? '' : String(value));
  }).join(',')).join('\r\n') + (entries.length ? '\r\n' : '');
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
export async function run({ dir, logos, channels, apply = false, cap = 1000, budget = BUDGET, now = Date.now(), request = fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), onPublication = () => {} }) {
  if (!Number.isInteger(cap) || cap < 1 || cap > 1000) throw new Error('Cap must be 1..1000');
  if (!Number.isInteger(budget) || budget < 1 || budget > BUDGET) throw new Error('Invalid Pages budget');
  const { sources, unsupported } = catalogSources(logos, channels);
  const coverageForCatalog = (entries, missing) => ({ ...coverageFor(sources, entries, blocked, missing, now), unsupported: unsupported.length });
  const manifest = await optionalJson(join(dir, 'manifest.json'), { version: 1, entries: [] });
  const blocked = await optionalJson(join(dir, 'takedowns.json'), []);
  const missing = await optionalJson(join(dir, 'missing.json'), []);
  const state = await optionalJson(join(dir, 'fetch-state.json'), { cursor: '', retry_after: null });
  if (manifest.version !== 1 || !Array.isArray(manifest.entries) || !Array.isArray(blocked) || !blocked.every(validTakedown) ||
    !Array.isArray(missing) || missing.some(m => !validFile(m.file) || !Number.isFinite(Date.parse(m.checked_at))) ||
    typeof state.cursor !== 'string' || (state.retry_after !== null && !Number.isFinite(Date.parse(state.retry_after)))) throw new Error('Invalid mirror state');
  const entries = new Map();
  for (const entry of manifest.entries) {
    if (!validFile(entry.file) || blocked.includes(entry.file) || entries.has(entry.file)) throw new Error('Invalid manifest file');
    const bytes = await readFile(join(dir, entry.file));
    if (bytes.length !== entry.bytes || digest(bytes) !== entry.sha256) throw new Error('Existing image integrity failed');
    entries.set(entry.file, entry);
  }
  const onDisk = await readdir(join(dir, 'imgur')).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  if (onDisk.some(name => !entries.has(`imgur/${name}`))) throw new Error('Unindexed image; inspect before updating');
  const channelsById = new Map(channels.map(c => [c.id, c]));
  const channelItems = await readdir(join(dir, 'channels'), { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return []; throw error;
  });
  const channelEntries = [];
  for (const item of channelItems) {
    if (item.name.startsWith('.')) continue;
    if (item.isSymbolicLink() || !item.isFile()) throw new Error('Unexpected entry in channels/');
    const rel = `channels/${item.name}`;
    if (blocked.includes(rel)) throw new Error('Taken-down channel logo still on disk');
    const parsed = channelFile(rel);
    if (!parsed) continue;
    const bytes = await readFile(join(dir, rel));
    const meta = channelsById.get(parsed.channel_id);
    channelEntries.push({
      file: rel,
      channel_id: parsed.channel_id,
      feed: parsed.feed,
      channel_ids: [parsed.channel_id],
      channel_names: meta?.name ? [meta.name] : [],
      countries: meta?.country ? [meta.country] : [],
      bytes: bytes.length,
      sha256: digest(bytes),
    });
  }
  channelEntries.sort((a, b) => compare(a.file, b.file));
  const missingByFile = new Map(missing.map(m => [m.file, m]));
  const pending = sources.filter(s => !blocked.includes(s.file) && !entries.has(s.file) &&
    (!missingByFile.has(s.file) || now - Date.parse(missingByFile.get(s.file).checked_at) >= WEEK));
  const ordered = [...pending.filter(s => s.file > state.cursor), ...pending.filter(s => s.file <= state.cursor)];
  const candidates = ordered.slice(0, cap);
  const cooling = state.retry_after !== null && Date.parse(state.retry_after) > now;
  if (!apply) return { mode: 'dry-run', coverage: coverageForCatalog([...entries.values()], missing), unsupported,
    would_fetch: cooling ? [] : candidates.map(s => s.file), pending: pending.length, cooling_until: cooling ? state.retry_after : null };
  const additions = new Map();
  const readme = await readFile(join(dir, 'README.md'), 'utf8');
  if (!/<!-- coverage:start -->[\s\S]*?<!-- coverage:end -->/.test(readme)) throw new Error('README coverage marker missing; nothing written');
  // Measure unchanged files once; rebuild large indexes only near the limit.
  const generated = new Set(['manifest.json', 'missing.json', 'unsupported.json', 'fetch-state.json', 'index.csv', 'README.md']);
  async function overhead(path, relative = '') {
    let total = 0;
    for (const item of await readdir(path, { withFileTypes: true })) {
      if (!relative && (item.name === '.git' || item.name === 'imgur')) continue;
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
    for (const key of ['channel_ids', 'channel_names', 'countries']) entry[key] = unique([...entry[key], ...source[key]]);
  }
  function publication() {
    onPublication();
    const sorted = [...entries.values()].sort((a,b) => compare(a.file,b.file));
    const absent = [...missingByFile.values()].sort((a,b) => compare(a.file,b.file));
    const coverage = coverageForCatalog(sorted, absent);
    const files = new Map();
    const putJson = (file, value) => files.set(file, Buffer.from(JSON.stringify(value, null, 2) + '\n'));
    putJson('manifest.json', { version: 1, entries: sorted, channels: channelEntries, coverage });
    putJson('missing.json', absent);
    putJson('unsupported.json', unsupported);
    putJson('fetch-state.json', state);
    files.set('index.csv', Buffer.from(indexCsv(sorted)));
    const status = `${coverage.status === 'ready' ? 'Coverage' : 'Being filled'}: **${coverage.mirrored.toLocaleString('en-US')} / ${(coverage.total - coverage.taken_down - coverage.missing).toLocaleString('en-US')} (${coverage.percent}%)** of Imgur logos not known to be unavailable; ${coverage.missing} confirmed missing, ${coverage.taken_down} taken down, ${coverage.unsupported} unsupported URLs excluded (see [unsupported.json](unsupported.json)). Unchecked URLs count toward the target. Announced only at 95% coverage.`;
    files.set('README.md', Buffer.from(readme.replace(/<!-- coverage:start -->[\s\S]*?<!-- coverage:end -->/, `<!-- coverage:start -->\n${status}\n<!-- coverage:end -->`)));
    const size = sorted.reduce((sum,e) => sum + e.bytes, 0) + [...files.values()].reduce((sum,b) => sum + b.length, 0) + fixedBytes;
    return { files, coverage, size };
  }
  let attempts = 0, stopped = null;
  state.retry_after = cooling ? state.retry_after : null;
  let published = publication();
  if (published.size > budget) throw new Error('Pages size budget exceeded by existing publication; nothing written');
  let upperSize = published.size;
  const nearLimit = () => upperSize >= budget - 10_000_000;
  for (const source of cooling ? [] : candidates) {
    if (nearLimit()) {
      const current = publication();
      if (current.size > budget) { stopped = 'budget'; break; }
      published = current;
      upperSize = current.size;
      if (published.size === budget) { stopped = 'budget'; break; }
    }
    const previousCursor = state.cursor;
    // Bound cursor/retry/missing rows and changing coverage/README numbers.
    // JSON escaping can expand a filename, so measure that part explicitly.
    upperSize += Buffer.byteLength(JSON.stringify(source.file)) * 2 + 4096;
    // Wait AFTER every response too: even slow transfers cannot create request bursts.
    if (attempts) await sleep(1000);
    attempts++;
    let response;
    try { response = await request(source.imgur_url, { redirect: 'manual', signal: AbortSignal.timeout(20000) }); }
    catch { state.cursor = source.file; continue; }
    if (response.status === 429) {
      await response.body?.cancel();
      const retry = response.headers.get('retry-after');
      const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry ?? '') - now) / 1000;
      state.retry_after = new Date(now + Math.max(3600, Number.isFinite(seconds) ? seconds : 3600) * 1000).toISOString();
      stopped = '429'; break; // Leave cursor before the refused file so next run resumes here.
    }
    state.cursor = source.file;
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
      if (proposed.size > budget) {
        additions.delete(source.file);
        entries.delete(source.file);
        if (previousMissing) missingByFile.set(source.file, previousMissing);
        state.cursor = previousCursor;
        stopped = 'budget';
        break;
      }
      published = proposed;
      upperSize = proposed.size;
    } catch { /* Unknown/oversized responses are left pending, never labelled missing. */ }
  }
  let final = publication();
  // Even a missing verdict or cursor update can grow metadata at the limit.
  // Keep the last fitting publication; omitted verdicts remain pending next run.
  if (final.size > budget) { final = published; stopped = 'budget'; }
  const { files, coverage, size } = final;
  const changed = [];
  for (const [file, bytes] of [...additions, ...files]) {
    const old = await readFile(join(dir,file)).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (old?.equals(bytes)) continue;
    await mkdir(join(dir, file.includes('/') ? 'imgur' : '.'), { recursive: true });
    await writeFile(join(dir,`${file}.tmp`), bytes, { flag: 'wx' });
    await rename(join(dir,`${file}.tmp`), join(dir,file));
    changed.push(file);
  }
  return { mode: 'apply', attempts, added: additions.size, stopped, remaining_mb: (budget - size) / 1_000_000, coverage, changed };
}
export function printResult(result, log = console.log) {
  log(JSON.stringify(result, null, 2));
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
