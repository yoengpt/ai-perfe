import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { inflateSync } from 'node:zlib';
import * as cheerio from 'cheerio';
import {
  buildFaviconUrl,
  buildSafeYoutubeEmbedUrl,
  extractCoreSearchKeywords,
  extractDomain,
  extractWebImagesFromHtml,
  extractYoutubeVideoId,
  validateSafeOutboundUrl,
} from '../lib/perplexity-utils';
import type {
  SourceItem,
  WebImageItem,
  WebVideoItem,
} from '../types/perplexity';
import { scrapePinterestImages } from './scrapers-engine';

const execFileAsync = promisify(execFile);

const RESEARCH_USER_AGENT =
  'Mozilla/5.0 (compatible; perfelyniX-ResearchEngine/2.0; +https://perfelynix.ai)';

const CHROMIUM_SHELL_PATHS = [
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
];

export class TtlCache<T> {
  private readonly store = new Map<string, { value: T; expiresAt: number }>();
  private readonly maxEntries: number;

  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + Math.max(1000, ttlMs) });
  }

  clear(): void {
    this.store.clear();
  }
}

const inflightMap = new Map<string, Promise<unknown>>();

export async function withInflightDedup<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflightMap.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inflightMap.delete(key);
  });
  inflightMap.set(key, promise);
  return promise;
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkEndpointRateLimit(
  clientKey: string,
  limit = 40,
  windowMs = 60_000
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateBuckets.get(clientKey);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(clientKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSec: 0 };
  }
  if (entry.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - entry.count),
    retryAfterSec: 0,
  };
}

const previewCache = new TtlCache<WebsitePreviewMetadata>(250);
const pageCache = new TtlCache<DeepWebpageResult>(120);
const imageSearchCache = new TtlCache<WebImageItem[]>(160);
const videoSearchCache = new TtlCache<WebVideoItem[]>(120);

export interface WebsitePreviewMetadata {
  ok: boolean;
  url: string;
  domain: string;
  title: string;
  description?: string;
  faviconUrl: string;
  imageUrl?: string;
  publisher?: string;
  publishedAt?: string;
  error?: string;
}

export interface ExtractedWebTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface DeepWebpageResult {
  ok: boolean;
  url: string;
  finalUrl: string;
  domain: string;
  title: string;
  description?: string;
  publisher?: string;
  author?: string;
  publishedAt?: string;
  retrievedAt: string;
  faviconUrl: string;
  ogImage?: string;
  sourceType: NonNullable<SourceItem['sourceType']>;
  excerpt: string;
  fullText: string;
  headings: Array<{ level: number; text: string }>;
  tables: ExtractedWebTable[];
  links: Array<{ label: string; url: string; domain: string }>;
  images: WebImageItem[];
  videos: WebVideoItem[];
  renderedViaBrowser?: boolean;
  blockedReason?: string;
}

export async function safeFetchWithRedirectCheck(
  rawUrl: string,
  options: {
    timeoutMs?: number;
    maxBytes?: number;
    accept?: string;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<
  | { ok: true; finalUrl: string; status: number; contentType: string; buffer: Buffer }
  | { ok: false; status?: number; error: string }
> {
  const initialCheck = validateSafeOutboundUrl(rawUrl);
  if (!initialCheck.ok) {
    return { ok: false, error: initialCheck.error };
  }

  try {
    const resp = await fetch(initialCheck.url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': RESEARCH_USER_AGENT,
        Accept:
          options.accept ||
          'text/html,application/xhtml+xml,application/pdf,text/plain,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
        ...(options.extraHeaders || {}),
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 7000),
    });

    const finalUrl = resp.url || initialCheck.url;
    const redirectCheck = validateSafeOutboundUrl(finalUrl);
    if (!redirectCheck.ok) {
      return { ok: false, status: resp.status, error: `Blocked post-redirect target: ${redirectCheck.error}` };
    }

    if (!resp.ok) {
      const blocked =
        resp.status === 401 || resp.status === 403
          ? `Access denied by target server (HTTP ${resp.status})`
          : `Target server returned HTTP ${resp.status}`;
      return { ok: false, status: resp.status, error: blocked };
    }

    const contentLengthHeader = Number(resp.headers.get('content-length') || 0);
    const maxBytes = options.maxBytes ?? 1_500_000;
    if (contentLengthHeader > maxBytes * 2) {
      return { ok: false, status: resp.status, error: 'Document exceeds safe download size limit.' };
    }

    const reader = resp.body?.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (received >= maxBytes) {
            void reader.cancel().catch(() => {});
            break;
          }
        }
      }
    } else {
      const ab = await resp.arrayBuffer();
      chunks.push(new Uint8Array(ab.slice(0, maxBytes)));
    }

    const buffer = Buffer.concat(chunks);
    return {
      ok: true,
      finalUrl: redirectCheck.url,
      status: resp.status,
      contentType: (resp.headers.get('content-type') || '').toLowerCase(),
      buffer,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Outbound fetch failed',
    };
  }
}

function unescapePdfString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct: string) => {
      const code = parseInt(oct, 8);
      return Number.isFinite(code) && code >= 32 && code < 127 ? String.fromCharCode(code) : ' ';
    });
}

function extractOperatorsFromPdfContent(content: string): string {
  const parts: string[] = [];
  const btRegex = /BT([\s\S]*?)ET/g;
  let btMatch: RegExpExecArray | null;
  while ((btMatch = btRegex.exec(content)) !== null) {
    const block = btMatch[1];
    // Handle (...) Tj and [...] TJ
    const opRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")|\[([^\]]*)\]\s*TJ/g;
    let opMatch: RegExpExecArray | null;
    while ((opMatch = opRegex.exec(block)) !== null) {
      if (opMatch[1] !== undefined) {
        parts.push(unescapePdfString(opMatch[1]));
      } else if (opMatch[2] !== undefined) {
        const innerRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
        let inner: RegExpExecArray | null;
        let line = '';
        while ((inner = innerRegex.exec(opMatch[2])) !== null) {
          line += unescapePdfString(inner[1]);
        }
        if (line.trim()) parts.push(line);
      }
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function extractTextFromPdfBuffer(buffer: Buffer): string {
  if (!buffer || buffer.length < 16) return '';
  const latin1 = buffer.toString('latin1');
  const extractedChunks: string[] = [];

  // Extract from raw uncompressed streams first
  const rawText = extractOperatorsFromPdfContent(latin1);
  if (rawText) extractedChunks.push(rawText);

  // Decompress FlateDecode streams safely
  const streamRegex = /<<([^>]*)>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = streamRegex.exec(latin1)) !== null && extractedChunks.length < 40) {
    const dict = m[1] || '';
    const streamStart = m.index + m[0].length;
    const endIdx = latin1.indexOf('endstream', streamStart);
    if (endIdx === -1 || endIdx <= streamStart) continue;
    const slice = buffer.subarray(streamStart, endIdx);
    // Trim trailing newline before endstream
    let decoded = '';
    if (/\/FlateDecode\b/i.test(dict)) {
      try {
        decoded = inflateSync(slice).toString('latin1');
      } catch {
        continue;
      }
    } else if (!/\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode/i.test(dict)) {
      decoded = slice.toString('latin1');
    }
    if (decoded) {
      const txt = extractOperatorsFromPdfContent(decoded);
      if (txt) extractedChunks.push(txt);
    }
  }

  return extractedChunks.join('\n').replace(/\s+/g, ' ').trim().slice(0, 12000);
}

export function inferSourceTypeFromUrl(
  url: string,
  title = '',
  contentType = ''
): NonNullable<SourceItem['sourceType']> {
  const lowerUrl = url.toLowerCase();
  const lowerTitle = title.toLowerCase();
  if (contentType.includes('pdf') || /\.pdf(?:\?|$)/i.test(lowerUrl)) return 'pdf';
  if (
    lowerUrl.includes('arxiv.org') ||
    lowerUrl.includes('openalex.org') ||
    lowerUrl.includes('pubmed.ncbi') ||
    lowerUrl.includes('doi.org') ||
    lowerUrl.includes('scholar.google') ||
    lowerUrl.includes('nature.com') ||
    lowerUrl.includes('science.org')
  ) {
    return 'academic';
  }
  if (
    lowerUrl.includes('docs.') ||
    lowerUrl.includes('/docs') ||
    lowerUrl.includes('developer.') ||
    lowerUrl.includes('github.com') ||
    lowerUrl.includes('npmjs.com') ||
    lowerUrl.includes('mdn') ||
    lowerTitle.includes('documentation') ||
    lowerTitle.includes('api reference')
  ) {
    return 'docs';
  }
  if (
    lowerUrl.includes('reddit.com') ||
    lowerUrl.includes('news.ycombinator.com') ||
    lowerUrl.includes('devforum.roblox.com') ||
    lowerUrl.includes('stackoverflow.com') ||
    lowerUrl.includes('discord.com')
  ) {
    return 'community';
  }
  if (
    lowerUrl.includes('youtube.com') ||
    lowerUrl.includes('youtu.be') ||
    lowerUrl.includes('vimeo.com') ||
    lowerUrl.includes('spotify.com')
  ) {
    return 'media';
  }
  if (
    lowerUrl.includes('reuters.com') ||
    lowerUrl.includes('bbc.') ||
    lowerUrl.includes('apnews.com') ||
    lowerUrl.includes('techcrunch.com') ||
    lowerUrl.includes('theverge.com') ||
    lowerUrl.includes('kompas.com') ||
    lowerUrl.includes('tempo.co') ||
    lowerUrl.includes('/news/')
  ) {
    return 'news';
  }
  return 'web';
}

export function extractStructuredWebpageFromHtml(
  html: string,
  pageUrl: string,
  retrievedAt = new Date().toISOString()
): DeepWebpageResult {
  const domain = extractDomain(pageUrl);
  const $ = cheerio.load(html);

  const meta = (selector: string): string =>
    ($(selector).attr('content') || '').replace(/\s+/g, ' ').trim();

  const rawTitle =
    meta('meta[property="og:title"]') ||
    meta('meta[name="twitter:title"]') ||
    $('title').first().text().replace(/\s+/g, ' ').trim() ||
    $('h1').first().text().replace(/\s+/g, ' ').trim() ||
    domain;

  const description =
    meta('meta[property="og:description"]') ||
    meta('meta[name="description"]') ||
    meta('meta[name="twitter:description"]') ||
    undefined;

  const publisher =
    meta('meta[property="og:site_name"]') ||
    meta('meta[name="application-name"]') ||
    domain;

  const author =
    meta('meta[name="author"]') ||
    meta('meta[property="article:author"]') ||
    $('[rel="author"]').first().text().replace(/\s+/g, ' ').trim() ||
    undefined;

  const publishedAt =
    meta('meta[property="article:published_time"]') ||
    meta('meta[name="publish-date"]') ||
    meta('meta[name="date"]') ||
    $('time[datetime]').first().attr('datetime')?.trim() ||
    undefined;

  const ogImageRaw =
    meta('meta[property="og:image"]') ||
    meta('meta[property="og:image:secure_url"]') ||
    meta('meta[name="twitter:image"]') ||
    undefined;
  let ogImage: string | undefined;
  if (ogImageRaw) {
    try {
      const abs = new URL(ogImageRaw, pageUrl).toString();
      if (validateSafeOutboundUrl(abs).ok) ogImage = abs;
    } catch {
      ogImage = undefined;
    }
  }

  let faviconUrl = buildFaviconUrl(pageUrl);
  const iconHref =
    $('link[rel="icon"]').attr('href') ||
    $('link[rel="shortcut icon"]').attr('href') ||
    $('link[rel="apple-touch-icon"]').attr('href');
  if (iconHref) {
    try {
      const absIcon = new URL(iconHref, pageUrl).toString();
      if (validateSafeOutboundUrl(absIcon).ok) faviconUrl = absIcon;
    } catch {
      // keep Google s2 fallback
    }
  }

  // Extract embedded videos before stripping chrome
  const videos: WebVideoItem[] = [];
  const seenVideos = new Set<string>();
  $('iframe[src]').each((_, el) => {
    const src = ($(el).attr('src') || '').trim();
    if (!src) return;
    try {
      const abs = new URL(src, pageUrl).toString();
      const ytId = extractYoutubeVideoId(abs);
      if (ytId && !seenVideos.has(ytId)) {
        seenVideos.add(ytId);
        const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
        videos.push({
          url: watchUrl,
          title: $(el).attr('title')?.trim() || `${rawTitle} — Video`,
          embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}`,
          thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
          domain: 'youtube.com',
        });
      }
    } catch {
      // ignore invalid iframe
    }
  });
  $('video source[src], video[src]').each((_, el) => {
    const src = ($(el).attr('src') || '').trim();
    if (!src) return;
    try {
      const abs = new URL(src, pageUrl).toString();
      if (validateSafeOutboundUrl(abs).ok && !seenVideos.has(abs)) {
        seenVideos.add(abs);
        videos.push({
          url: abs,
          title: rawTitle,
          domain: extractDomain(abs),
        });
      }
    } catch {
      // ignore invalid video url
    }
  });

  // Images extracted from raw HTML so og:image and article photos stay intact
  const images = extractWebImagesFromHtml(html, pageUrl, rawTitle);

  // Clean noise before extracting readable prose, headings, tables, and links
  $(
    'script, style, noscript, svg, template, nav, footer, aside, [role="banner"], [role="navigation"], [aria-hidden="true"], .cookie-banner, .advertisement'
  ).remove();

  const headings: Array<{ level: number; text: string }> = [];
  $('h1, h2, h3, h4').each((_, el) => {
    if (headings.length >= 24) return;
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    const tag = (el as { tagName?: string }).tagName?.toLowerCase() || 'h2';
    const level = Number(tag.replace('h', '')) || 2;
    if (text && text.length >= 2) {
      headings.push({ level, text: text.slice(0, 180) });
    }
  });

  const tables: ExtractedWebTable[] = [];
  $('table').each((_, tbl) => {
    if (tables.length >= 4) return;
    const headers: string[] = [];
    $(tbl)
      .find('thead tr')
      .first()
      .find('th, td')
      .each((__, cell) => {
        headers.push($(cell).text().replace(/\s+/g, ' ').trim().slice(0, 80));
      });
    const rows: string[][] = [];
    $(tbl)
      .find('tr')
      .each((_rowIdx, tr) => {
        if (rows.length >= 16) return;
        if ($(tr).closest('thead').length > 0) return;
        const cells = $(tr)
          .find('th, td')
          .map((__, cell) => $(cell).text().replace(/\s+/g, ' ').trim().slice(0, 180))
          .get();
        if (cells.length === 0) return;
        if (headers.length === 0) {
          headers.push(...cells);
        } else {
          rows.push(cells);
        }
      });
    if (headers.length >= 2 && rows.length >= 1) {
      const caption = $(tbl).find('caption').first().text().replace(/\s+/g, ' ').trim() || undefined;
      tables.push({ caption, headers, rows });
    }
  });

  const links: Array<{ label: string; url: string; domain: string }> = [];
  const seenLinks = new Set<string>();
  $('article a[href], main a[href], p a[href]').each((_, a) => {
    if (links.length >= 14) return;
    const href = ($(a).attr('href') || '').trim();
    const label = $(a).text().replace(/\s+/g, ' ').trim();
    if (!href || href.startsWith('#') || !label || label.length < 3) return;
    try {
      const abs = new URL(href, pageUrl).toString();
      if (abs === pageUrl || seenLinks.has(abs)) return;
      const check = validateSafeOutboundUrl(abs);
      if (!check.ok) return;
      seenLinks.add(check.url);
      links.push({
        label: label.slice(0, 100),
        url: check.url,
        domain: extractDomain(check.url),
      });
    } catch {
      // ignore invalid href
    }
  });

  const bodyUnits = $('article p, main p, article li, main li, p, blockquote')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter((txt) => txt.length >= 30);

  const uniqueUnits: string[] = [];
  const seenUnits = new Set<string>();
  for (const unit of bodyUnits) {
    if (seenUnits.has(unit)) continue;
    seenUnits.add(unit);
    uniqueUnits.push(unit);
    if (uniqueUnits.join('\n').length >= 6500) break;
  }

  const fullText = uniqueUnits.join('\n\n').slice(0, 7500);
  const excerpt = (fullText || description || '').replace(/\s+/g, ' ').trim().slice(0, 900);

  const lowerFull = `${rawTitle} ${excerpt}`.toLowerCase();
  const paywallDetected =
    /\b(subscribe to continue reading|members-only story|sign in to read the full article|enable javascript and cookies to continue|access to this page has been denied)\b/i.test(
      lowerFull
    ) && excerpt.length < 350;

  return {
    ok: !paywallDetected,
    url: pageUrl,
    finalUrl: pageUrl,
    domain,
    title: rawTitle.slice(0, 200),
    description: description?.slice(0, 320),
    publisher: publisher?.slice(0, 100),
    author: author?.slice(0, 100),
    publishedAt,
    retrievedAt,
    faviconUrl,
    ogImage,
    sourceType: inferSourceTypeFromUrl(pageUrl, rawTitle, 'text/html'),
    excerpt,
    fullText,
    headings,
    tables,
    links,
    images,
    videos,
    ...(paywallDetected
      ? {
          blockedReason:
            'Page appears behind a paywall, login gate, or anti-bot challenge; full text could not be extracted.',
        }
      : {}),
  };
}

let browserFallbackBusy = false;

async function renderSpaDomWithChromium(url: string): Promise<string | null> {
  const check = validateSafeOutboundUrl(url);
  if (!check.ok) return null;
  if (browserFallbackBusy) return null;

  const chromeBin = CHROMIUM_SHELL_PATHS.find((p) => existsSync(p));
  if (!chromeBin) return null;

  browserFallbackBusy = true;
  try {
    const { stdout } = await execFileAsync(
      chromeBin,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--virtual-time-budget=3500',
        '--dump-dom',
        check.url,
      ],
      {
        timeout: 8000,
        maxBuffer: 2 * 1024 * 1024,
      }
    );
    return stdout && stdout.includes('<') ? stdout : null;
  } catch {
    return null;
  } finally {
    browserFallbackBusy = false;
  }
}

export async function readWebpageDeep(
  rawUrl: string,
  options: { allowBrowserFallback?: boolean } = {}
): Promise<DeepWebpageResult> {
  const check = validateSafeOutboundUrl(rawUrl);
  const retrievedAt = new Date().toISOString();
  if (!check.ok) {
    return {
      ok: false,
      url: rawUrl,
      finalUrl: rawUrl,
      domain: extractDomain(rawUrl),
      title: extractDomain(rawUrl),
      retrievedAt,
      faviconUrl: buildFaviconUrl(rawUrl),
      sourceType: 'web',
      excerpt: '',
      fullText: '',
      headings: [],
      tables: [],
      links: [],
      images: [],
      videos: [],
      blockedReason: check.error,
    };
  }

  const cacheKey = `${check.url}:${options.allowBrowserFallback ? 'js' : 'static'}`;
  const cached = pageCache.get(cacheKey);
  if (cached) return cached;

  return withInflightDedup(`read:${cacheKey}`, async () => {
    const fetched = await safeFetchWithRedirectCheck(check.url, {
      timeoutMs: 7000,
      maxBytes: 2_000_000,
    });

    if (!fetched.ok) {
      const failRes: DeepWebpageResult = {
        ok: false,
        url: check.url,
        finalUrl: check.url,
        domain: extractDomain(check.url),
        title: extractDomain(check.url),
        retrievedAt,
        faviconUrl: buildFaviconUrl(check.url),
        sourceType: inferSourceTypeFromUrl(check.url),
        excerpt: '',
        fullText: '',
        headings: [],
        tables: [],
        links: [],
        images: [],
        videos: [],
        blockedReason: fetched.error,
      };
      return failRes;
    }

    const ct = fetched.contentType;
    const domain = extractDomain(fetched.finalUrl);

    // Handle accessible PDFs cleanly
    if (ct.includes('application/pdf') || /\.pdf(?:\?|$)/i.test(fetched.finalUrl)) {
      const pdfText = extractTextFromPdfBuffer(fetched.buffer);
      const result: DeepWebpageResult = {
        ok: pdfText.length > 0,
        url: check.url,
        finalUrl: fetched.finalUrl,
        domain,
        title: fetched.finalUrl.split('/').pop()?.split('?')[0] || `PDF · ${domain}`,
        retrievedAt,
        faviconUrl: buildFaviconUrl(fetched.finalUrl),
        sourceType: 'pdf',
        excerpt: pdfText.slice(0, 900),
        fullText: pdfText,
        headings: [],
        tables: [],
        links: [],
        images: [],
        videos: [],
        ...(pdfText.length === 0
          ? { blockedReason: 'PDF contains scanned images or encrypted streams with no extractable text.' }
          : {}),
      };
      pageCache.set(cacheKey, result, 180_000);
      return result;
    }

    // Plain text / JSON
    if (ct.includes('text/plain') || ct.includes('application/json') || ct.includes('text/markdown')) {
      const rawTxt = fetched.buffer.toString('utf8').slice(0, 12000).trim();
      const result: DeepWebpageResult = {
        ok: rawTxt.length > 0,
        url: check.url,
        finalUrl: fetched.finalUrl,
        domain,
        title: domain,
        retrievedAt,
        faviconUrl: buildFaviconUrl(fetched.finalUrl),
        sourceType: inferSourceTypeFromUrl(fetched.finalUrl, '', ct),
        excerpt: rawTxt.slice(0, 900),
        fullText: rawTxt,
        headings: [],
        tables: [],
        links: [],
        images: [],
        videos: [],
      };
      pageCache.set(cacheKey, result, 180_000);
      return result;
    }

    const html = fetched.buffer.toString('utf8');
    let parsed = extractStructuredWebpageFromHtml(html, fetched.finalUrl, retrievedAt);

    // Detect empty JS SPA shell and use bounded Chromium fallback if permitted
    if (
      options.allowBrowserFallback !== false &&
      parsed.excerpt.length < 180 &&
      /(?:id=["'](?:root|app|__next)["']|enable javascript|window\.__INITIAL_STATE__)/i.test(html)
    ) {
      const renderedHtml = await renderSpaDomWithChromium(fetched.finalUrl);
      if (renderedHtml) {
        const renderedParsed = extractStructuredWebpageFromHtml(renderedHtml, fetched.finalUrl, retrievedAt);
        if (renderedParsed.excerpt.length > parsed.excerpt.length) {
          parsed = { ...renderedParsed, renderedViaBrowser: true };
        }
      }
    }

    pageCache.set(cacheKey, parsed, 180_000);
    return parsed;
  });
}

export async function fetchWebsitePreviewMetadata(rawUrl: string): Promise<WebsitePreviewMetadata> {
  const check = validateSafeOutboundUrl(rawUrl);
  if (!check.ok) {
    return {
      ok: false,
      url: rawUrl,
      domain: extractDomain(rawUrl),
      title: extractDomain(rawUrl),
      faviconUrl: buildFaviconUrl(rawUrl),
      error: check.error,
    };
  }

  const cached = previewCache.get(check.url);
  if (cached) return cached;

  return withInflightDedup(`preview:${check.url}`, async () => {
    const deep = await readWebpageDeep(check.url, { allowBrowserFallback: false });
    const result: WebsitePreviewMetadata = {
      ok: deep.ok,
      url: deep.finalUrl || check.url,
      domain: deep.domain,
      title: deep.title || deep.domain,
      description: deep.description || (deep.excerpt ? deep.excerpt.slice(0, 200) : undefined),
      faviconUrl: deep.faviconUrl,
      imageUrl: deep.ogImage || deep.images[0]?.url,
      publisher: deep.publisher,
      publishedAt: deep.publishedAt,
      ...(deep.blockedReason ? { error: deep.blockedReason } : {}),
    };
    previewCache.set(check.url, result, 300_000);
    return result;
  });
}

async function searchDuckDuckGoImages(query: string, limit = 8): Promise<WebImageItem[]> {
  const term = query.trim();
  if (!term) return [];

  try {
    const landing = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(term)}&iax=images&ia=images`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!landing.ok) return [];
    const html = await landing.text();
    const vqdMatch =
      html.match(/vqd=["']([^"']+)["']/) ||
      html.match(/vqd=([0-9-]+)/);
    if (!vqdMatch?.[1]) return [];

    const vqd = vqdMatch[1];
    const apiUrl = `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(term)}&vqd=${encodeURIComponent(vqd)}&f=,,,&p=1`;
    const apiResp = await fetch(apiUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'application/json',
        Referer: 'https://duckduckgo.com/',
      },
      signal: AbortSignal.timeout(5500),
    });
    if (!apiResp.ok) return [];
    const json = (await apiResp.json()) as {
      results?: Array<{
        image?: string;
        thumbnail?: string;
        title?: string;
        url?: string;
        source?: string;
        width?: number;
        height?: number;
      }>;
    };

    const items: WebImageItem[] = [];
    for (const r of json.results || []) {
      const imgCheck = validateSafeOutboundUrl(r.image || '');
      const srcCheck = validateSafeOutboundUrl(r.url || r.image || '');
      if (!imgCheck.ok) continue;
      const w = typeof r.width === 'number' && r.width > 0 ? r.width : undefined;
      const h = typeof r.height === 'number' && r.height > 0 ? r.height : undefined;
      if ((w && w < 120) || (h && h < 120)) continue;
      const sourceUrl = srcCheck.ok ? srcCheck.url : imgCheck.url;
      const domain = extractDomain(sourceUrl);
      items.push({
        url: imgCheck.url,
        title: (r.title || domain).trim().slice(0, 140),
        sourceUrl,
        domain,
        attribution: r.source ? `${r.source} (${domain})` : domain,
        ...(w ? { width: w } : {}),
        ...(h ? { height: h } : {}),
        ...(w && h ? { aspectRatio: `${w}:${h}` } : {}),
      });
      if (items.length >= limit) break;
    }
    return items;
  } catch {
    return [];
  }
}

async function searchWikimediaCommonsImages(query: string, limit = 6): Promise<WebImageItem[]> {
  const term = query.trim();
  if (!term) return [];
  try {
    const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
      term
    )}&gsrlimit=${Math.min(limit + 2, 12)}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=960&format=json&origin=*`;
    const resp = await fetch(apiUrl, {
      headers: { 'User-Agent': RESEARCH_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              descriptionurl?: string;
              width?: number;
              height?: number;
              extmetadata?: {
                Artist?: { value?: string };
                LicenseShortName?: { value?: string };
              };
            }>;
          }
        >;
      };
    };

    const items: WebImageItem[] = [];
    for (const page of Object.values(data.query?.pages || {})) {
      const info = page.imageinfo?.[0];
      const imgUrl = info?.thumburl || info?.url;
      if (!imgUrl) continue;
      if (/\.(?:svg|tif|tiff|djvu|pdf)$/i.test(info?.url || imgUrl)) continue;
      const check = validateSafeOutboundUrl(imgUrl);
      if (!check.ok) continue;
      const sourceUrl = info?.descriptionurl || 'https://commons.wikimedia.org';
      const rawArtist = (info?.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').trim();
      const license = (info?.extmetadata?.LicenseShortName?.value || '').trim();
      const attribution = [rawArtist, license].filter(Boolean).join(' · ') || 'Wikimedia Commons';
      const cleanTitle = (page.title || 'Wikimedia Photo').replace(/^File:/i, '').replace(/\.[^.]+$/, '');
      items.push({
        url: check.url,
        title: cleanTitle.slice(0, 140),
        sourceUrl,
        domain: 'commons.wikimedia.org',
        attribution: attribution.slice(0, 140),
        ...(info?.width ? { width: info.width } : {}),
        ...(info?.height ? { height: info.height } : {}),
      });
      if (items.length >= limit) break;
    }
    return items;
  } catch {
    return [];
  }
}

export async function searchInternetImages(
  query: string,
  options: { limit?: number; section?: string; sourcePages?: string[] } = {}
): Promise<WebImageItem[]> {
  const limit = Math.min(Math.max(1, options.limit ?? 8), 16);
  const cleanQuery = (extractCoreSearchKeywords(query) || query || '').trim().slice(0, 120);
  if (!cleanQuery) return [];

  const cacheKey = `${cleanQuery}::${limit}::${options.section || ''}`;
  const cached = imageSearchCache.get(cacheKey);
  if (cached) return cached;

  return withInflightDedup(`img:${cacheKey}`, async () => {
    const [ddgImages, commonsImages, pinterestImages] = await Promise.all([
      searchDuckDuckGoImages(cleanQuery, limit),
      searchWikimediaCommonsImages(cleanQuery, Math.min(5, limit)),
      scrapePinterestImages(cleanQuery, Math.min(5, limit)).catch(() => [] as WebImageItem[]),
    ]);

    const seen = new Set<string>();
    const combined: WebImageItem[] = [];
    const pushItem = (item: WebImageItem) => {
      const check = validateSafeOutboundUrl(item.url || '');
      if (!check.ok) return;
      const lower = check.url.toLowerCase();
      if (
        lower.includes('favicon') ||
        lower.includes('1x1') ||
        lower.includes('pixel') ||
        lower.includes('spacer') ||
        lower.includes('wikipedia-wordmark') ||
        lower.includes('poweredby')
      ) {
        return;
      }
      if (seen.has(check.url)) return;
      seen.add(check.url);
      combined.push({
        ...item,
        url: check.url,
        ...(options.section ? { section: options.section } : {}),
      });
    };

    for (const img of ddgImages) pushItem(img);
    for (const img of pinterestImages) pushItem(img);
    for (const img of commonsImages) pushItem(img);

    // Optional fallback scrape from provided source pages
    if (combined.length < Math.min(3, limit) && options.sourcePages?.length) {
      for (const pageUrl of options.sourcePages.slice(0, 2)) {
        const deep = await readWebpageDeep(pageUrl, { allowBrowserFallback: false });
        for (const img of deep.images) {
          pushItem(img);
          if (combined.length >= limit) break;
        }
        if (combined.length >= limit) break;
      }
    }

    const finalItems = combined.slice(0, limit);
    imageSearchCache.set(cacheKey, finalItems, 180_000);
    return finalItems;
  });
}

async function fetchYoutubeOEmbed(watchUrl: string): Promise<WebVideoItem | null> {
  const id = extractYoutubeVideoId(watchUrl);
  if (!id) return null;
  const canonical = `https://www.youtube.com/watch?v=${id}`;
  try {
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`,
      {
        headers: { 'User-Agent': RESEARCH_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      url: canonical,
      title: (data.title || 'YouTube Video').trim().slice(0, 180),
      channel: (data.author_name || 'YouTube Creator').trim().slice(0, 100),
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      embedUrl: buildSafeYoutubeEmbedUrl(canonical),
      domain: 'youtube.com',
    };
  } catch {
    return null;
  }
}

export async function searchInternetVideos(query: string, limit = 5): Promise<WebVideoItem[]> {
  const cleanQuery = (extractCoreSearchKeywords(query) || query || '').trim().slice(0, 110);
  if (!cleanQuery) return [];
  const safeLimit = Math.min(Math.max(1, limit), 8);

  const cacheKey = `${cleanQuery}::${safeLimit}`;
  const cached = videoSearchCache.get(cacheKey);
  if (cached) return cached;

  return withInflightDedup(`vid:${cacheKey}`, async () => {
    const candidateVideoIds = new Set<string>();
    try {
      const ddgHtmlResp = await fetch(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`${cleanQuery} site:youtube.com/watch`)}`,
        {
          headers: { 'User-Agent': RESEARCH_USER_AGENT, Accept: 'text/html' },
          signal: AbortSignal.timeout(5500),
        }
      );
      if (ddgHtmlResp.ok) {
        const html = await ddgHtmlResp.text();
        const urlRegex = /(?:uddg=|https?:\/\/)(https?(?::\/\/|%3A%2F%2F)[^"'\s&<>]+)/gi;
        let m: RegExpExecArray | null;
        while ((m = urlRegex.exec(html)) !== null) {
          const decoded = decodeURIComponent(m[1] || m[0]);
          const id = extractYoutubeVideoId(decoded);
          if (id) candidateVideoIds.add(id);
          if (candidateVideoIds.size >= safeLimit + 2) break;
        }
      }
    } catch {
      // ignore DDG video search miss
    }

    const oembedTasks = Array.from(candidateVideoIds)
      .slice(0, safeLimit)
      .map((id) => fetchYoutubeOEmbed(`https://www.youtube.com/watch?v=${id}`));

    const resolved = (await Promise.all(oembedTasks)).filter((v): v is WebVideoItem => v !== null);
    videoSearchCache.set(cacheKey, resolved, 180_000);
    return resolved;
  });
}

export interface SourceConsistencyReport {
  outdatedSources: Array<{ title: string; domain: string; year: number }>;
  conflictNote?: string;
}

export function analyzeSourceConsistency(sources: SourceItem[]): SourceConsistencyReport {
  const currentYear = new Date().getFullYear();
  const dated: Array<{ title: string; domain: string; year: number }> = [];

  for (const s of sources) {
    const rawDate = `${s.publishedAt || ''} ${s.title || ''}`;
    const yearMatch = rawDate.match(/\b(199\d|20[0-2]\d)\b/);
    if (yearMatch) {
      const year = Number(yearMatch[1]);
      if (Number.isFinite(year) && year <= currentYear) {
        dated.push({ title: s.title, domain: s.domain, year });
      }
    }
  }

  const outdatedSources = dated.filter((d) => currentYear - d.year >= 4);
  const years = dated.map((d) => d.year);
  let conflictNote: string | undefined;
  if (years.length >= 2) {
    const minY = Math.min(...years);
    const maxY = Math.max(...years);
    if (maxY - minY >= 3) {
      conflictNote = `Sources span publication years ${minY}–${maxY}; verify whether older figures have been superseded by newer editions.`;
    }
  }

  return { outdatedSources, conflictNote };
}
