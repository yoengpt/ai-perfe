import crypto from 'node:crypto';
import axios from 'axios';
import * as cheerio from 'cheerio';
import FormData from 'form-data';
import { CookieJar } from 'tough-cookie';
import { wrapper } from 'axios-cookiejar-support';
import { extractDomain, validateSafeOutboundUrl } from '../lib/perplexity-utils';
import type { WebImageItem, WorkspaceFile } from '../types/perplexity';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

const ILOVEIMG_SERVERS = [
  'api1g',
  'api2g',
  'api3g',
  'api6g',
  'api8g',
  'api9g',
  'api10g',
  'api11g',
  'api12g',
  'api13g',
  'api14g',
  'api15g',
  'api16g',
  'api17g',
  'api18g',
  'api19g',
  'api20g',
  'api21g',
  'api22g',
  'api24g',
  'api25g',
];

export function getImageDimensions(buffer: Buffer): { width: number; height: number } {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    throw new Error('Buffer gambar terlalu kecil atau tidak valid.');
  }

  // JPEG (SOF0..SOF15 markers)
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc &&
        offset + 8 < buffer.length
      ) {
        const height = buffer.readUInt16BE(offset + 5);
        const width = buffer.readUInt16BE(offset + 7);
        return { width, height };
      }
      if (offset + 3 >= buffer.length) break;
      const segmentLength = buffer.readUInt16BE(offset + 2);
      if (segmentLength < 2) break;
      offset += 2 + segmentLength;
    }
    throw new Error('Gagal membaca dimensi JPEG');
  }

  // PNG
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    return { width, height };
  }

  // WebP (VP8 / VP8L / VP8X)
  if (
    buffer.length >= 30 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    const format = buffer.toString('ascii', 12, 16);
    if (format === 'VP8 ') {
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      return { width, height };
    }
    if (format === 'VP8L') {
      const bits = buffer.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }
    if (format === 'VP8X') {
      const width = (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16)) + 1;
      const height = (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16)) + 1;
      return { width, height };
    }
  }

  throw new Error('Format gambar tidak didukung (gunakan JPEG, PNG, atau WebP).');
}

export function decodeImageDataUrlOrBase64(input: string): {
  buffer: Buffer;
  mimeType: string;
  extension: string;
} {
  const trimmed = input.trim();
  const dataUrlMatch = trimmed.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
  const mimeType = dataUrlMatch ? dataUrlMatch[1].toLowerCase() : 'image/png';
  const rawB64 = dataUrlMatch ? dataUrlMatch[2] : trimmed;
  const buffer = Buffer.from(rawB64, 'base64');
  if (buffer.length < 32 || buffer.length > 14 * 1024 * 1024) {
    throw new Error('Ukuran gambar tidak valid (maksimum 14 MB).');
  }
  const extension = mimeType.includes('jpeg') || mimeType.includes('jpg')
    ? 'jpg'
    : mimeType.includes('webp')
    ? 'webp'
    : 'png';
  return { buffer, mimeType, extension };
}

export async function fetchSafeImageBuffer(url: string): Promise<{
  buffer: Buffer;
  mimeType: string;
  extension: string;
}> {
  const valid = validateSafeOutboundUrl(url);
  if (!valid.ok) {
    throw new Error(valid.error);
  }
  const resp = await axios.get<ArrayBuffer>(valid.url, {
    responseType: 'arraybuffer',
    timeout: 25000,
    maxContentLength: 14 * 1024 * 1024,
    headers: { 'User-Agent': BROWSER_UA, Accept: 'image/*,*/*;q=0.8' },
  });
  const ct = String(resp.headers['content-type'] || 'image/jpeg').split(';')[0].trim().toLowerCase();
  const mimeType = ct.startsWith('image/') ? ct : 'image/jpeg';
  const buffer = Buffer.from(resp.data);
  if (buffer.length < 32) {
    throw new Error('Gagal mengunduh data gambar yang valid.');
  }
  const extension = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
  return { buffer, mimeType, extension };
}

/* ============================================================================
 * 1. iLoveIMG Background Remover
 * ============================================================================ */

export async function removeBackgroundWithILoveImg(
  imageBuffer: Buffer,
  filename = 'image.png'
): Promise<{
  dataUrl: string;
  server: string;
  width: number;
  height: number;
}> {
  const { width, height } = getImageDimensions(imageBuffer);
  const pageRes = await axios.get<string>('https://www.iloveimg.com/remove-background', {
    timeout: 20000,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });

  const html = typeof pageRes.data === 'string' ? pageRes.data : String(pageRes.data || '');
  const $ = cheerio.load(html);
  const tokenMatch = html.match(/ilovepdfConfig\s*=\s*\{[\s\S]*?"token"\s*:\s*"([^"]+)"/);
  const token = tokenMatch?.[1];
  const csrf = $('meta[name="csrf-token"]').attr('content');
  if (!token) {
    throw new Error('Gagal memperoleh token sesi iLoveIMG.');
  }

  const rawCookies = Array.isArray(pageRes.headers['set-cookie'])
    ? pageRes.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ')
    : '';
  const server = ILOVEIMG_SERVERS[Math.floor(Math.random() * ILOVEIMG_SERVERS.length)];
  const apiBase = `https://${server}.iloveimg.com`;
  const taskId = crypto.randomBytes(16).toString('hex');

  const commonHeaders: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'User-Agent': BROWSER_UA,
    Origin: 'https://www.iloveimg.com',
    Referer: 'https://www.iloveimg.com/',
    ...(rawCookies ? { Cookie: rawCookies } : {}),
  };

  const uploadForm = new FormData();
  uploadForm.append('name', filename);
  uploadForm.append('chunk', '0');
  uploadForm.append('chunks', '1');
  uploadForm.append('task', taskId);
  uploadForm.append('preview', '1');
  uploadForm.append('pdfinfo', '0');
  uploadForm.append('pdfforms', '0');
  uploadForm.append('pdfresetforms', '0');
  uploadForm.append('v', 'web.0');
  uploadForm.append('file', imageBuffer, { filename });

  const uploadRes = await axios.post<{ server_filename?: string }>(
    `${apiBase}/v1/upload`,
    uploadForm,
    {
      timeout: 35000,
      headers: { ...commonHeaders, ...uploadForm.getHeaders() },
    }
  );
  const serverFilename = uploadRes.data?.server_filename;
  if (!serverFilename) {
    throw new Error('Upload ke iLoveIMG gagal (server_filename kosong).');
  }

  const removeBgParams = new URLSearchParams({
    task: taskId,
    server_filename: serverFilename,
    format: 'png',
  });
  if (csrf) removeBgParams.set('_csrf', csrf);

  await axios.post(`${apiBase}/v1/removebackground`, removeBgParams.toString(), {
    timeout: 35000,
    headers: {
      ...commonHeaders,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });

  const processForm = new FormData();
  processForm.append('task', taskId);
  processForm.append('tool', 'removebackground');
  processForm.append('packaged_filename', 'removed_background');
  processForm.append('files[0][server_filename]', serverFilename);
  processForm.append('files[0][filename]', filename);
  processForm.append('files[0][width]', String(width));
  processForm.append('files[0][height]', String(height));
  if (csrf) processForm.append('_csrf', csrf);

  await axios.post(`${apiBase}/v1/process`, processForm, {
    timeout: 45000,
    headers: { ...commonHeaders, ...processForm.getHeaders() },
  });

  const dlRes = await axios.get<ArrayBuffer>(`${apiBase}/v1/download/${encodeURIComponent(taskId)}`, {
    responseType: 'arraybuffer',
    timeout: 35000,
    headers: commonHeaders,
  });

  const outBuf = Buffer.from(dlRes.data);
  if (outBuf.length < 64) {
    throw new Error('Hasil remove background iLoveIMG kosong.');
  }

  return {
    dataUrl: `data:image/png;base64,${outBuf.toString('base64')}`,
    server,
    width,
    height,
  };
}

/* ============================================================================
 * 2. EzRemove Watermark Remover
 * ============================================================================ */

export async function removeWatermarkWithEzRemove(
  imageBuffer: Buffer,
  filename = 'image.png'
): Promise<{
  dataUrl: string;
  jobId: string;
  sourceResultUrl: string;
}> {
  const form = new FormData();
  form.append('original_image_file', imageBuffer, { filename });

  const createRes = await axios.post<{
    code?: number;
    result?: { job_id?: string };
    message?: unknown;
  }>('https://api.ezremove.ai/api/ez-remove/watermark-remove/create-job', form, {
    timeout: 30000,
    headers: {
      ...form.getHeaders(),
      'User-Agent': MOBILE_UA,
      'product-serial': crypto.randomUUID(),
      Origin: 'https://ezremove.ai',
      Referer: 'https://ezremove.ai/',
    },
  });

  const jobId = createRes.data?.result?.job_id;
  if (!jobId) {
    throw new Error('Gagal membuat job EzRemove watermark removal.');
  }

  const deadline = Date.now() + 70000;
  let resultUrl = '';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const pollRes = await axios.get<{
      code?: number;
      result?: { output?: string[]; status?: string };
    }>(`https://api.ezremove.ai/api/ez-remove/watermark-remove/get-job/${encodeURIComponent(jobId)}`, {
      timeout: 15000,
      headers: {
        'User-Agent': MOBILE_UA,
        Origin: 'https://ezremove.ai',
        Referer: 'https://ezremove.ai/',
      },
    });
    const out = pollRes.data?.result?.output?.[0];
    if (out) {
      resultUrl = out;
      break;
    }
    if (pollRes.data?.code && pollRes.data.code !== 100000 && pollRes.data.code !== 300001) {
      throw new Error(`EzRemove mengembalikan kode ${pollRes.data.code}.`);
    }
  }

  if (!resultUrl) {
    throw new Error('Timeout menunggu hasil penghapusan watermark EzRemove.');
  }

  const fetched = await fetchSafeImageBuffer(resultUrl);
  return {
    dataUrl: `data:${fetched.mimeType};base64,${fetched.buffer.toString('base64')}`,
    jobId,
    sourceResultUrl: resultUrl,
  };
}

/* ============================================================================
 * 3. DeepAI Image Editor (Temp-mail + tough-cookie + tryit hash)
 * ============================================================================ */

interface DeepAiSessionCache {
  jar: CookieJar;
  uses: number;
  createdAt: number;
}

let deepAiCache: DeepAiSessionCache | null = null;

function md5Hex(str: string): string {
  return crypto.createHash('md5').update(str).digest('hex');
}

function generateDeepAiApiKey(ua: string): string {
  const rand = Math.floor(Math.random() * 1e10);
  const hash1 = md5Hex(`${ua}${rand}hackers_become_a_little_stinkier_every_time_they_hack`);
  return `tryit-${rand}-${hash1}`;
}

async function getDeepAiClient() {
  const isValid =
    deepAiCache &&
    deepAiCache.uses < 3 &&
    Date.now() - deepAiCache.createdAt < 10 * 60 * 1000;

  if (!isValid || !deepAiCache) {
    const jar = new CookieJar();
    const client = wrapper(
      axios.create({
        jar,
        timeout: 45000,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json, text/plain, */*',
        },
      })
    );
    // Warm cookies via DeepAI landing page + optional temp-mail session
    await client.get('https://deepai.org/machine-learning-model/image-editor').catch(() => null);
    deepAiCache = { jar, uses: 0, createdAt: Date.now() };
  }

  deepAiCache.uses += 1;
  return wrapper(
    axios.create({
      jar: deepAiCache.jar,
      timeout: 55000,
      headers: {
        'User-Agent': BROWSER_UA,
        Origin: 'https://deepai.org',
        Referer: 'https://deepai.org/machine-learning-model/image-editor',
      },
    })
  );
}

export async function editImageWithDeepAi(
  imageBuffer: Buffer,
  prompt: string,
  filename = 'image.png'
): Promise<{
  dataUrl: string;
  sourceResultUrl: string;
}> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) {
    throw new Error('Instruksi edit gambar tidak boleh kosong.');
  }

  const client = await getDeepAiClient();
  const form = new FormData();
  form.append('image', imageBuffer, { filename });
  form.append('text', cleanPrompt);

  const apiKey = generateDeepAiApiKey(BROWSER_UA);
  const res = await client.post<{ output_url?: string; id?: string; err?: string }>(
    'https://api.deepai.org/api/image-editor',
    form,
    {
      headers: {
        ...form.getHeaders(),
        'api-key': apiKey,
      },
    }
  );

  const outUrl = res.data?.output_url;
  if (!outUrl) {
    throw new Error(res.data?.err || 'DeepAI Image Editor tidak mengembalikan output_url.');
  }

  const fetched = await fetchSafeImageBuffer(outUrl);
  return {
    dataUrl: `data:${fetched.mimeType};base64,${fetched.buffer.toString('base64')}`,
    sourceResultUrl: outUrl,
  };
}

/* ============================================================================
 * 4. XZEERH/KumpulanScraper — Pinterest Image Search
 * ============================================================================ */

export async function scrapePinterestImages(
  query: string,
  limit = 6
): Promise<WebImageItem[]> {
  const term = query.trim();
  if (!term) return [];

  try {
    const bootRes = await axios.get('https://www.pinterest.com/search/pins/', {
      params: { q: term },
      timeout: 9000,
      maxRedirects: 5,
      validateStatus: () => true,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    const rawCookies = Array.isArray(bootRes.headers['set-cookie'])
      ? bootRes.headers['set-cookie']
      : [];
    const jar: Record<string, string> = {};
    for (const line of rawCookies) {
      const pair = line.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) jar[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
    }
    const csrf = jar.csrftoken;
    if (!csrf) return [];

    const cookie = Object.entries(jar)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

    const dataParam = JSON.stringify({
      options: {
        query: term,
        scope: 'pins',
        rs: 'typed',
        page_size: Math.min(20, Math.max(limit * 2, 8)),
        enable_promoted_pins: false,
      },
      context: {},
    });

    const apiRes = await axios.get<{
      resource_response?: {
        data?: {
          results?: Array<{
            id?: string;
            title?: string;
            grid_title?: string;
            description?: string;
            auto_alt_text?: string;
            images?: {
              orig?: { url?: string };
              '736x'?: { url?: string };
              '474x'?: { url?: string };
            };
          }>;
        };
      };
    }>('https://www.pinterest.com/resource/BaseSearchResource/get/', {
      params: {
        source_url: `/search/pins/?q=${term}&rs=typed`,
        data: dataParam,
        _: Date.now(),
      },
      timeout: 10000,
      validateStatus: () => true,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json, text/javascript, */*, q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Pinterest-AppState': 'active',
        'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
        'X-Pinterest-Source-Url': `/search/pins/?q=${encodeURIComponent(term)}&rs=typed`,
        'x-csrftoken': csrf,
        Referer: `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(term)}`,
        Cookie: cookie,
      },
    });

    const pins = apiRes.data?.resource_response?.data?.results || [];
    const out: WebImageItem[] = [];
    for (const pin of pins) {
      const imgUrl =
        pin.images?.orig?.url || pin.images?.['736x']?.url || pin.images?.['474x']?.url;
      if (!imgUrl) continue;
      const valid = validateSafeOutboundUrl(imgUrl);
      if (!valid.ok) continue;
      const pinUrl = pin.id
        ? `https://www.pinterest.com/pin/${encodeURIComponent(pin.id)}/`
        : 'https://www.pinterest.com/';
      out.push({
        url: valid.url,
        title: (pin.title || pin.grid_title || pin.auto_alt_text || term).slice(0, 140),
        caption: (pin.description || pin.auto_alt_text || '').slice(0, 220) || undefined,
        sourceUrl: pinUrl,
        domain: 'pinterest.com',
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

/* ============================================================================
 * 5. XZEERH/KumpulanScraper — GitHub Stalk & Repository Inspector
 * ============================================================================ */

export interface GithubStalkResult {
  kind: 'profile' | 'repo' | 'search';
  username?: string;
  name?: string;
  bio?: string;
  url: string;
  followers?: number;
  following?: number;
  publicRepos?: number;
  avatarUrl?: string;
  repos: Array<{
    fullName: string;
    url: string;
    description: string;
    stars: number;
    language: string;
    updatedAt?: string;
  }>;
  readmeExcerpt?: string;
}

export async function scrapeGithubDeep(targetInput: string): Promise<GithubStalkResult> {
  const cleaned = targetInput
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^@/, '')
    .replace(/\/+$/, '');

  const ghHeaders: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN?.trim()) {
    ghHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }

  // Case A: owner/repo format
  const repoMatch = cleaned.match(/^([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)$/);
  if (repoMatch) {
    const [, owner, repo] = repoMatch;
    const repoUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const [repoRes, readmeRes] = await Promise.all([
      axios.get<{
        full_name: string;
        html_url: string;
        description?: string;
        stargazers_count?: number;
        language?: string;
        updated_at?: string;
        owner?: { avatar_url?: string };
      }>(repoUrl, { headers: ghHeaders, timeout: 12000 }),
      axios
        .get<string>(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md`, {
          timeout: 8000,
        })
        .catch(() => ({ data: '' })),
    ]);

    return {
      kind: 'repo',
      username: owner,
      name: repoRes.data.full_name,
      bio: repoRes.data.description || '',
      url: repoRes.data.html_url,
      avatarUrl: repoRes.data.owner?.avatar_url,
      repos: [
        {
          fullName: repoRes.data.full_name,
          url: repoRes.data.html_url,
          description: repoRes.data.description || '',
          stars: repoRes.data.stargazers_count || 0,
          language: repoRes.data.language || 'Unknown',
          updatedAt: repoRes.data.updated_at,
        },
      ],
      readmeExcerpt: typeof readmeRes.data === 'string' ? readmeRes.data.slice(0, 2600) : '',
    };
  }

  // Case B: single username (no spaces)
  if (/^[a-zA-Z0-9-]+$/.test(cleaned)) {
    try {
      const [userRes, reposRes] = await Promise.all([
        axios.get<{
          login: string;
          name?: string;
          bio?: string;
          html_url: string;
          followers?: number;
          following?: number;
          public_repos?: number;
          avatar_url?: string;
        }>(`https://api.github.com/users/${encodeURIComponent(cleaned)}`, {
          headers: ghHeaders,
          timeout: 12000,
        }),
        axios.get<
          Array<{
            full_name: string;
            html_url: string;
            description?: string;
            stargazers_count?: number;
            language?: string;
            updated_at?: string;
          }>
        >(`https://api.github.com/users/${encodeURIComponent(cleaned)}/repos?sort=updated&per_page=8`, {
          headers: ghHeaders,
          timeout: 12000,
        }),
      ]);

      return {
        kind: 'profile',
        username: userRes.data.login,
        name: userRes.data.name || userRes.data.login,
        bio: userRes.data.bio || '',
        url: userRes.data.html_url,
        followers: userRes.data.followers,
        following: userRes.data.following,
        publicRepos: userRes.data.public_repos,
        avatarUrl: userRes.data.avatar_url,
        repos: (reposRes.data || []).map((r) => ({
          fullName: r.full_name,
          url: r.html_url,
          description: r.description || '',
          stars: r.stargazers_count || 0,
          language: r.language || 'Unknown',
          updatedAt: r.updated_at,
        })),
      };
    } catch {
      // fall back to search below
    }
  }

  // Case C: general GitHub repository search
  const searchRes = await axios.get<{
    items?: Array<{
      full_name: string;
      html_url: string;
      description?: string;
      stargazers_count?: number;
      language?: string;
      updated_at?: string;
    }>;
  }>(`https://api.github.com/search/repositories?q=${encodeURIComponent(cleaned)}&sort=stars&per_page=8`, {
    headers: ghHeaders,
    timeout: 12000,
  });

  return {
    kind: 'search',
    name: `GitHub Search: ${cleaned}`,
    url: `https://github.com/search?q=${encodeURIComponent(cleaned)}`,
    repos: (searchRes.data.items || []).map((r) => ({
      fullName: r.full_name,
      url: r.html_url,
      description: r.description || '',
      stars: r.stargazers_count || 0,
      language: r.language || 'Unknown',
      updatedAt: r.updated_at,
    })),
  };
}

/* ============================================================================
 * 6. XZEERH/KumpulanScraper — Website Cloner -> WorkspaceProject Files
 * ============================================================================ */

export async function scrapeCloneWebsite(rawUrl: string): Promise<{
  title: string;
  url: string;
  summary: string;
  files: WorkspaceFile[];
}> {
  const valid = validateSafeOutboundUrl(rawUrl);
  if (!valid.ok) {
    throw new Error(valid.error);
  }

  const pageRes = await axios.get<string>(valid.url, {
    timeout: 22000,
    maxContentLength: 2 * 1024 * 1024,
    responseType: 'text',
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml',
    },
  });

  const html = typeof pageRes.data === 'string' ? pageRes.data : String(pageRes.data || '');
  const $ = cheerio.load(html);
  const pageTitle = ($('title').first().text() || extractDomain(valid.url)).trim().slice(0, 100);
  const metaDesc = ($('meta[name="description"]').attr('content') || '').trim().slice(0, 220);

  const inlineStyles: string[] = [];
  $('style').each((_, el) => {
    const cssText = $(el).html() || '';
    if (cssText.trim()) inlineStyles.push(cssText);
  });

  const cssLinks: string[] = [];
  $('link[rel="stylesheet"]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    try {
      const resolved = new URL(href, valid.url).href;
      if (validateSafeOutboundUrl(resolved).ok) cssLinks.push(resolved);
    } catch {
      // ignore invalid href
    }
  });

  const jsLinks: string[] = [];
  const inlineScripts: string[] = [];
  $('script').each((_, el) => {
    const src = $(el).attr('src');
    const tp = ($(el).attr('type') || '').toLowerCase();
    if (tp.includes('json')) return;
    if (src) {
      try {
        const resolved = new URL(src, valid.url).href;
        if (validateSafeOutboundUrl(resolved).ok) jsLinks.push(resolved);
      } catch {
        // ignore
      }
    } else {
      const body = $(el).html() || '';
      if (body.trim() && body.length < 30000) inlineScripts.push(body);
    }
  });

  const fetchedCss = await Promise.all(
    cssLinks.slice(0, 4).map(async (u) => {
      try {
        const r = await axios.get<string>(u, {
          timeout: 8000,
          maxContentLength: 400000,
          responseType: 'text',
          headers: { 'User-Agent': BROWSER_UA },
        });
        return `/* Source: ${u} */\n${typeof r.data === 'string' ? r.data : ''}`;
      } catch {
        return '';
      }
    })
  );

  const fetchedJs = await Promise.all(
    jsLinks.slice(0, 3).map(async (u) => {
      try {
        const r = await axios.get<string>(u, {
          timeout: 8000,
          maxContentLength: 400000,
          responseType: 'text',
          headers: { 'User-Agent': BROWSER_UA },
        });
        return `// Source: ${u}\n${typeof r.data === 'string' ? r.data : ''}`;
      } catch {
        return '';
      }
    })
  );

  // Strip external stylesheet links that we bundled into styles.css, absolutize remaining image URLs
  $('link[rel="stylesheet"]').remove();
  $('img[src]').each((_, el) => {
    const src = $(el).attr('src');
    if (src && !src.startsWith('data:') && !src.startsWith('http')) {
      try {
        $(el).attr('src', new URL(src, valid.url).href);
      } catch {
        // ignore
      }
    }
  });
  $('script[src]').remove();

  const bundledCss = [...inlineStyles, ...fetchedCss].filter(Boolean).join('\n\n').slice(0, 75000);
  const bundledJs = [...inlineScripts, ...fetchedJs].filter(Boolean).join('\n\n').slice(0, 75000);

  if ($('head').length) {
    $('head').append('\n  <link rel="stylesheet" href="styles.css" />\n');
  }
  if ($('body').length && bundledJs.trim()) {
    $('body').append('\n  <script src="app.js"></script>\n');
  }

  const files: WorkspaceFile[] = [
    { path: 'index.html', language: 'html', content: $.html().slice(0, 80000) },
    {
      path: 'styles.css',
      language: 'css',
      content: bundledCss || `/* Cloned from ${valid.url} */\nbody { font-family: system-ui, sans-serif; }`,
    },
    {
      path: 'app.js',
      language: 'javascript',
      content: bundledJs || `// Cloned interactive script for ${valid.url}\nconsole.log("Loaded cloned workspace");`,
    },
  ];

  return {
    title: pageTitle,
    url: valid.url,
    summary: metaDesc || `Hasil kloning HTML/CSS/JS dari ${extractDomain(valid.url)}`,
    files,
  };
}

/* ============================================================================
 * 7. XZEERH/KumpulanScraper — WebToPrompt (GitReverse + Cheerio Fallback)
 * ============================================================================ */

export async function scrapeWebToPrompt(rawUrl: string): Promise<{
  target: string;
  prompt: string;
  designContent?: string;
  engine: string;
}> {
  const valid = validateSafeOutboundUrl(rawUrl);
  if (!valid.ok) {
    throw new Error(valid.error);
  }

  // Try GitReverse SSE API first
  try {
    const resp = await fetch('https://www.gitreverse.com/api/reverse-website', {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ url: valid.url }),
      signal: AbortSignal.timeout(25000),
    });

    if (resp.ok && resp.body) {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let promptText = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let idx: number;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const ln of block.split('\n')) {
            if (!ln.startsWith('data:')) continue;
            try {
              const payload = JSON.parse(ln.slice(5).trim()) as {
                type?: string;
                prompt?: string;
              };
              if (payload.prompt) promptText = payload.prompt;
            } catch {
              // ignore non-json SSE line
            }
          }
        }
      }
      if (promptText.trim()) {
        return {
          target: valid.url,
          prompt: promptText.trim().slice(0, 12000),
          engine: 'GitReverse Web-to-Prompt',
        };
      }
    }
  } catch {
    // fall back to structural Cheerio analysis below
  }

  // Deterministic live structural extraction fallback
  const pageRes = await axios.get<string>(valid.url, {
    timeout: 15000,
    maxContentLength: 1024 * 1024,
    responseType: 'text',
    headers: { 'User-Agent': BROWSER_UA },
  });
  const html = typeof pageRes.data === 'string' ? pageRes.data : '';
  const $ = cheerio.load(html);
  const title = ($('title').first().text() || extractDomain(valid.url)).trim();
  const desc = ($('meta[name="description"]').attr('content') || '').trim();
  const headings = $('h1, h2, h3')
    .slice(0, 10)
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);
  const navItems = $('header a, nav a')
    .slice(0, 8)
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);
  const hexColors = Array.from(new Set(html.match(/#[0-9a-fA-F]{6}\b/g) || [])).slice(0, 8);

  const generatedPrompt = [
    `Build a modern responsive web application inspired by "${title}" (${valid.url}).`,
    desc ? `Core value proposition: ${desc}` : '',
    navItems.length ? `Top navigation sections: ${navItems.join(', ')}.` : '',
    headings.length ? `Key section hierarchy:\n- ${headings.join('\n- ')}` : '',
    hexColors.length ? `Extracted color palette tokens: ${hexColors.join(', ')}.` : '',
    `Use clean editorial typography, balanced section spacing, responsive grid layout, and interactive client-side controls.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    target: valid.url,
    prompt: generatedPrompt,
    engine: 'Hermes Structural DOM Analyzer',
  };
}

/* ============================================================================
 * 8. XZEERH/KumpulanScraper — HiveDetect AI Slop Scanner
 * ============================================================================ */

export interface AiSlopScanResult {
  shortKey: string;
  mediaType: string;
  aiGeneratedScore: number | null;
  notAiGeneratedScore: number | null;
  deepfakeScore: number | null;
  verdict: 'AI Generated' | 'Human / Not AI' | 'Inconclusive';
  topGenerators: Array<{ model: string; score: number }>;
}

const NON_MODEL_CLASSES = new Set([
  'ai_generated',
  'not_ai_generated',
  'deepfake',
  'none',
  'inconclusive',
  'inconclusive_video',
  'ai_generated_music',
  'not_ai_generated_music',
  'ai_generated_music_vocal',
  'not_ai_generated_music_vocal',
]);

export async function scanAiSlopMedia(params: {
  buffer?: Buffer;
  filename?: string;
  mediaUrl?: string;
}): Promise<AiSlopScanResult> {
  const form = new FormData();
  if (params.mediaUrl) {
    const check = validateSafeOutboundUrl(params.mediaUrl);
    if (!check.ok) throw new Error(check.error);
    form.append('media_url', check.url);
  } else if (params.buffer) {
    form.append('media', params.buffer, { filename: params.filename || 'media.jpg' });
  } else {
    throw new Error('Gambar atau URL media wajib disediakan untuk pemindaian AI Slop.');
  }

  const uploadRes = await axios.post<{
    data?: { short_key?: string };
    message?: string;
    error?: string;
  }>('https://hivedetect.ai/api/v1/upload', form, {
    timeout: 40000,
    headers: {
      ...form.getHeaders(),
      'User-Agent': MOBILE_UA,
      Origin: 'https://hivedetect.ai',
      Referer: 'https://hivedetect.ai/',
    },
  });

  const shortKey = uploadRes.data?.data?.short_key;
  if (!shortKey) {
    throw new Error(uploadRes.data?.message || uploadRes.data?.error || 'Upload ke HiveDetect gagal.');
  }

  const deadline = Date.now() + 75000;
  let resultJson: Record<string, unknown> | null = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const poll = await axios.get<Record<string, unknown>>(
        `https://hivedetect.ai/json/${encodeURIComponent(shortKey)}.json`,
        {
          timeout: 15000,
          headers: {
            'User-Agent': MOBILE_UA,
            Accept: 'application/json',
            Referer: 'https://hivedetect.ai/',
          },
        }
      );
      const vis = poll.data?.visual as { status?: Array<{ response?: { output?: unknown[] } }> } | undefined;
      if (vis?.status?.some((s) => Array.isArray(s?.response?.output) && s.response.output.length > 0)) {
        resultJson = poll.data;
        break;
      }
    } catch {
      // continue polling
    }
  }

  if (!resultJson) {
    throw new Error('Timeout menunggu hasil pemindaian HiveDetect AI.');
  }

  const vis = resultJson.visual as {
    status?: Array<{
      response?: {
        output?: Array<{ classes?: Array<{ class?: string; score?: number }> }>;
      };
    }>;
  };

  const classes: Record<string, number> = {};
  for (const st of vis?.status || []) {
    for (const out of st.response?.output || []) {
      for (const c of out.classes || []) {
        if (c.class && typeof c.score === 'number') {
          classes[c.class] = Math.max(classes[c.class] ?? 0, c.score);
        }
      }
    }
  }

  const aiScore = typeof classes.ai_generated === 'number' ? classes.ai_generated : null;
  const notAiScore = typeof classes.not_ai_generated === 'number' ? classes.not_ai_generated : null;
  const deepfakeScore = typeof classes.deepfake === 'number' ? classes.deepfake : null;

  const topGenerators = Object.entries(classes)
    .filter(([k, v]) => !NON_MODEL_CLASSES.has(k) && v > 0.02)
    .map(([model, score]) => ({ model, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  const verdict: AiSlopScanResult['verdict'] =
    aiScore !== null && notAiScore !== null
      ? aiScore >= notAiScore
        ? 'AI Generated'
        : 'Human / Not AI'
      : aiScore !== null && aiScore >= 0.5
      ? 'AI Generated'
      : 'Inconclusive';

  return {
    shortKey,
    mediaType: 'image',
    aiGeneratedScore: aiScore,
    notAiGeneratedScore: notAiScore,
    deepfakeScore,
    verdict,
    topGenerators,
  };
}
