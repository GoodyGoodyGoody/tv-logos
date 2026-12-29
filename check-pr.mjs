// Standalone PR check for GoodyGoodyGoody/tv-logos. No third-party packages.
// Always executed from the base branch checkout; never runs code from the PR.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_CHANNEL_BYTES = 500 * 1024;
export const MIN_DIMENSION = 100;
export const MAX_DIMENSION = 2000;
export const CHANNELS_PREFIX = 'https://logos.broadcastatlas.com/channels/';

const CHANNEL_PATH_RE = /^channels\/([A-Za-z0-9][A-Za-z0-9._-]*\.[a-z]{2})(?:@([A-Za-z0-9][A-Za-z0-9._-]*))?\.(png|jpe?g|webp)$/;

export function parseChannelFilename(relPath) {
  if (typeof relPath !== 'string' || !relPath) {
    return { error: 'Missing file path.' };
  }
  if (relPath.includes('..') || relPath.includes('\\') || relPath.startsWith('/')) {
    return { error: `Invalid file path "${relPath}". Put logo files directly inside channels/ with no subfolders or ".." segments.` };
  }
  if (!relPath.startsWith('channels/')) {
    return { error: `File "${relPath}" is outside channels/.` };
  }
  const base = relPath.slice('channels/'.length);
  if (base.includes('/')) {
    return { error: `Put "${base}" directly inside channels/, not in a subfolder.` };
  }
  if (/\.(svg|svgz)$/i.test(base)) {
    return { error: 'SVG files are not allowed because they can carry scripts. Please upload a PNG, JPEG, or WebP image.' };
  }
  if (/\.gif$/i.test(base)) {
    return { error: 'GIF files are not allowed. Please upload a static PNG, JPEG, or WebP image.' };
  }
  if (/\.(PNG|JPE?G|WEBP)$/.test(base)) {
    return { error: `Use a lowercase file extension (.png, .jpg, .jpeg, or .webp) for "${relPath}".` };
  }
  const match = CHANNEL_PATH_RE.exec(relPath);
  if (!match) {
    return {
      error: `Invalid filename "${relPath}". Name the file using the iptv-org channel ID (and optional @Feed), followed by .png, .jpg, .jpeg, or .webp — for example channels/BBCOne.uk.png or channels/France3.fr@Alpes.png.`,
    };
  }
  return { channelId: match[1], feed: match[2] ?? null, ext: match[3] };
}

function inspectPng(bytes) {
  if (bytes.length < 33) return { error: 'PNG file is incomplete or corrupted.' };
  let offset = 8;
  let width = null;
  let height = null;
  let sawIend = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const nextOffset = dataStart + length + 4;
    if (nextOffset > bytes.length) return { error: 'PNG file is truncated or corrupted.' };
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) return { error: 'PNG file is missing a valid IHDR header.' };
      width = bytes.readUInt32BE(dataStart);
      height = bytes.readUInt32BE(dataStart + 4);
    } else if (type === 'acTL') {
      return { error: 'Animated PNG (APNG) files are not allowed. Please upload a static PNG, JPEG, or WebP image.' };
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }
    offset = nextOffset;
  }
  if (!width || !height || !sawIend) return { error: 'PNG file is incomplete or corrupted.' };
  return { format: 'png', width, height };
}

function inspectJpeg(bytes) {
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xFF) return { error: 'JPEG file is corrupted.' };
    while (offset < bytes.length && bytes[offset] === 0xFF) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0xD9 || marker === 0xDA) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD8)) continue; // Standalone markers
    if (offset + 2 > bytes.length) return { error: 'JPEG file is truncated.' };
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return { error: 'JPEG file is truncated or corrupted.' };
    const isSof = (marker >= 0xC0 && marker <= 0xC3) ||
      (marker >= 0xC5 && marker <= 0xC7) ||
      (marker >= 0xC9 && marker <= 0xCB) ||
      (marker >= 0xCD && marker <= 0xCF);
    if (isSof) {
      if (segmentLength < 7) return { error: 'JPEG header is invalid.' };
      const height = bytes.readUInt16BE(offset + 3);
      const width = bytes.readUInt16BE(offset + 5);
      if (!width || !height) return { error: 'JPEG dimensions are invalid.' };
      return { format: 'jpeg', width, height };
    }
    offset += segmentLength;
  }
  return { error: 'Could not read JPEG image dimensions.' };
}

function inspectWebp(bytes) {
  if (bytes.length < 20) return { error: 'WebP file is incomplete or corrupted.' };
  let offset = 12;
  let width = null;
  let height = null;
  while (offset + 8 <= bytes.length) {
    const fourCC = bytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    if (dataOffset + chunkSize > bytes.length) return { error: 'WebP file is truncated or corrupted.' };
    if (fourCC === 'ANIM' || fourCC === 'ANMF') {
      return { error: 'Animated WebP files are not allowed. Please upload a static PNG, JPEG, or WebP image.' };
    }
    if (fourCC === 'VP8X') {
      if (chunkSize < 10) return { error: 'WebP VP8X header is invalid.' };
      if ((bytes[dataOffset] & 0x02) !== 0) {
        return { error: 'Animated WebP files are not allowed. Please upload a static PNG, JPEG, or WebP image.' };
      }
      width = 1 + (bytes[dataOffset + 4] | (bytes[dataOffset + 5] << 8) | (bytes[dataOffset + 6] << 16));
      height = 1 + (bytes[dataOffset + 7] | (bytes[dataOffset + 8] << 8) | (bytes[dataOffset + 9] << 16));
    } else if (fourCC === 'VP8 ' && width === null) {
      if (chunkSize < 10) return { error: 'WebP VP8 header is invalid.' };
      if ((bytes[dataOffset] & 1) !== 0 || bytes[dataOffset + 3] !== 0x9D || bytes[dataOffset + 4] !== 0x01 || bytes[dataOffset + 5] !== 0x2A) {
        return { error: 'WebP VP8 header is invalid.' };
      }
      width = bytes.readUInt16LE(dataOffset + 6) & 0x3FFF;
      height = bytes.readUInt16LE(dataOffset + 8) & 0x3FFF;
    } else if (fourCC === 'VP8L' && width === null) {
      if (chunkSize < 5 || bytes[dataOffset] !== 0x2F) return { error: 'WebP VP8L header is invalid.' };
      const bits = bytes.readUInt32LE(dataOffset + 1);
      width = (bits & 0x3FFF) + 1;
      height = ((bits >> 14) & 0x3FFF) + 1;
    }
    offset = dataOffset + chunkSize + (chunkSize & 1);
  }
  if (!width || !height) return { error: 'Could not read WebP image dimensions.' };
  return { format: 'webp', width, height };
}

export function inspectImage(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length === 0) return { error: 'File is empty.' };
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return inspectPng(bytes);
  }
  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return inspectJpeg(bytes);
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return inspectWebp(bytes);
  }
  const head = bytes.subarray(0, 512).toString('utf8');
  if (/^GIF8[79]a/.test(head)) {
    return { error: 'GIF files are not allowed. Please upload a static PNG, JPEG, or WebP image.' };
  }
  if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!doctype\s+svg[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) {
    return { error: 'SVG files are not allowed because they can carry scripts. Please upload a PNG, JPEG, or WebP image.' };
  }
  return { error: 'File is not a valid PNG, JPEG, or WebP image (checked by file contents, not its name).' };
}

function extensionMatchesFormat(ext, format) {
  if (format === 'png') return ext === 'png';
  if (format === 'jpeg') return ext === 'jpg' || ext === 'jpeg';
  if (format === 'webp') return ext === 'webp';
  return false;
}

export function checkChannelFile({ file, bytes, channelIds, takedowns = new Set() }) {
  const errors = [];
  const parsed = parseChannelFilename(file);
  if (parsed.error) {
    errors.push(parsed.error);
    return { ok: false, file, errors };
  }
  // Any extension: a taken-down .png must not come back as a .webp.
  const stem = file.replace(/[^.]+$/, '');
  if ([...takedowns].some(t => t.startsWith(stem) && !t.slice(stem.length).includes('.'))) {
    errors.push('This logo was previously removed by a takedown request and cannot be re-added.');
  }
  if (!channelIds.has(parsed.channelId)) {
    errors.push(`Channel ID "${parsed.channelId}" was not found in iptv-org's channel list. Check the exact ID in iptv-org/database (including capital letters and country code).`);
  }
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buf.length === 0) {
    errors.push('File is empty.');
  } else if (buf.length > MAX_CHANNEL_BYTES) {
    const kb = Math.ceil(buf.length / 1024);
    errors.push(`File is too large (${kb} KB). Maximum size is 500 KB.`);
  }
  const image = inspectImage(buf);
  if (image.error) {
    errors.push(image.error);
  } else {
    if (!extensionMatchesFormat(parsed.ext, image.format)) {
      const expected = image.format === 'jpeg' ? '.jpg or .jpeg' : `.${image.format}`;
      errors.push(`File contents are ${image.format.toUpperCase()}, but the name ends in .${parsed.ext}. Please rename it to end in ${expected}.`);
    }
    if (image.width < MIN_DIMENSION || image.height < MIN_DIMENSION) {
      errors.push(`Image is too small (${image.width}×${image.height} px). Both width and height must be at least ${MIN_DIMENSION} pixels.`);
    }
    if (image.width > MAX_DIMENSION || image.height > MAX_DIMENSION) {
      errors.push(`Image is too large (${image.width}×${image.height} px). Both width and height must be at most ${MAX_DIMENSION.toLocaleString('en-US')} pixels.`);
    }
  }
  if (errors.length) return { ok: false, file, errors };
  return {
    ok: true,
    file,
    channelId: parsed.channelId,
    feed: parsed.feed,
    format: image.format,
    width: image.width,
    height: image.height,
    bytes: buf.length,
    url: `${CHANNELS_PREFIX}${file.slice('channels/'.length)}`,
  };
}

export async function checkPullRequest({ repoDir, changes, channelIds, takedowns = new Set() }) {
  const accepted = [];
  const errors = [];
  const reviewFiles = [];
  for (const change of changes) {
    const file = change.path;
    const status = change.status;
    if (typeof file !== 'string' || !file) continue;
    if (file.includes('..') || file.includes('\\') || file.startsWith('/')) {
      errors.push({ file, messages: [`Invalid path "${file}". Put logo files directly inside channels/.`] });
      continue;
    }
    if (!file.startsWith('channels/')) {
      reviewFiles.push({ file, status, reason: 'Outside channels/' });
      continue;
    }
    if (status === 'D') {
      reviewFiles.push({ file, status, reason: 'Deletes an existing logo' });
      continue;
    }
    const fullPath = join(repoDir, file);
    let stat;
    try { stat = await lstat(fullPath); }
    catch {
      errors.push({ file, messages: ['File could not be read from the pull request.'] });
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      errors.push({ file, messages: ['Only regular image files are allowed in channels/ (no symlinks or folders).'] });
      continue;
    }
    if (stat.size > MAX_CHANNEL_BYTES) {
      const kb = Math.ceil(stat.size / 1024);
      const parsed = parseChannelFilename(file);
      const messages = [`File is too large (${kb} KB). Maximum size is 500 KB.`];
      if (parsed.error) messages.unshift(parsed.error);
      else if (!channelIds.has(parsed.channelId)) messages.push(`Channel ID "${parsed.channelId}" was not found in iptv-org's channel list.`);
      errors.push({ file, messages });
      continue;
    }
    const bytes = await readFile(fullPath);
    const result = checkChannelFile({ file, bytes, channelIds, takedowns });
    if (result.ok) accepted.push(result);
    else errors.push({ file, messages: result.errors });
  }
  const needsHumanReview = reviewFiles.length > 0;
  const ok = errors.length === 0 && !needsHumanReview;
  return { ok, needsHumanReview, accepted, errors, reviewFiles };
}

export function formatSummary(result) {
  const lines = ['## Channel logo check', ''];
  if (result.errors.length) {
    lines.push('### Please fix these files', '');
    for (const item of result.errors) {
      lines.push(`- **\`${item.file}\`**`);
      for (const message of item.messages) lines.push(`  - ${message}`);
    }
    lines.push('');
  }
  if (result.reviewFiles.length) {
    lines.push('### Needs maintainer review', '');
    lines.push('This pull request changes files outside `channels/` or deletes an existing logo. A person must review these changes before merging:', '');
    for (const item of result.reviewFiles) {
      lines.push(`- \`${item.file}\` (${item.reason})`);
    }
    lines.push('');
  }
  if (result.accepted.length) {
    lines.push('### Checked logos', '');
    for (const item of result.accepted) {
      lines.push(`- \`${item.file}\` — ${item.format.toUpperCase()}, ${item.width}×${item.height} px, ${Math.ceil(item.bytes / 1024)} KB → \`${item.url}\``);
    }
    lines.push('');
    if (result.ok) {
      lines.push('All automatic checks passed. A maintainer will look at the picture(s) before merging.');
    }
  } else if (!result.errors.length && !result.reviewFiles.length) {
    lines.push('No changed files found in this pull request.');
  }
  return lines.join('\n') + '\n';
}

export function parseGitNameStatusZ(output) {
  const tokens = output.split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    changes.push({ status: tokens[i][0], path: tokens[i + 1] });
  }
  return changes;
}

async function loadChannels(channelsFile) {
  let raw;
  if (channelsFile) {
    raw = await readFile(channelsFile, 'utf8');
  } else {
    const response = await fetch('https://iptv-org.github.io/api/channels.json', {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Could not download iptv-org channel list (HTTP ${response.status})`);
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > 30_000_000) throw new Error('iptv-org channel list exceeded size limit');
    raw = text;
  }
  const channels = JSON.parse(raw);
  if (!Array.isArray(channels) || !channels.length) throw new Error('iptv-org channel list is empty or invalid');
  const ids = new Set();
  for (const ch of channels) {
    if (ch && typeof ch.id === 'string' && ch.id) ids.add(ch.id);
  }
  if (!ids.size) throw new Error('iptv-org channel list has no valid IDs');
  return ids;
}

async function loadTakedowns(file) {
  if (!file) return new Set();
  try {
    const list = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(list)) throw new Error('Invalid takedowns.json');
    return new Set(list.filter(item => typeof item === 'string'));
  } catch (error) {
    if (error.code === 'ENOENT') return new Set();
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const flag = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const repoDir = flag('repo');
  const baseSha = flag('base');
  const takedownsFile = flag('takedowns');
  const channelsFile = flag('channels');
  if (!repoDir || !baseSha) {
    throw new Error('Usage: node check-pr.mjs --repo=DIR --base=SHA [--takedowns=FILE] [--channels=FILE]');
  }
  if (!/^[a-f0-9]{7,40}$/i.test(baseSha)) {
    throw new Error('Base commit must be a hexadecimal SHA');
  }
  const diff = execFileSync(
    'git',
    ['-C', repoDir, '-c', 'core.hooksPath=/dev/null', 'diff', '--name-status', '--no-renames', '-z', `${baseSha}...HEAD`],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  const changes = parseGitNameStatusZ(diff);
  const [channelIds, takedowns] = await Promise.all([loadChannels(channelsFile), loadTakedowns(takedownsFile)]);
  const result = await checkPullRequest({ repoDir, changes, channelIds, takedowns });
  const summary = formatSummary(result);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary, 'utf8');
  }
  for (const item of result.errors) {
    for (const message of item.messages) {
      console.log(`::error file=${item.file}::${message}`);
    }
  }
  for (const item of result.reviewFiles) {
    console.log(`::warning file=${item.file}::Needs maintainer review: ${item.reason}`);
  }
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : 'Logo check failed');
    process.exitCode = 1;
  });
}
