import type {
  AttachedFile,
  AttachmentKind,
  ConnectorId,
  SearchPlan,
  SessionThread,
  SourceItem,
  WebImageItem,
} from '../types/perplexity';

export interface TriggerMatch {
  type: 'connector' | 'slash';
  query: string;
  startIndex: number;
}

export function detectComposerTrigger(value: string, cursorPos: number): TriggerMatch | null {
  const beforeCursor = value.slice(0, Math.max(0, cursorPos));

  // Slash command only triggers at the start of the composer or after whitespace
  const slashMatch = beforeCursor.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
  if (slashMatch) {
    const startIndex = beforeCursor.lastIndexOf('/');
    return {
      type: 'slash',
      query: slashMatch[1].toLowerCase(),
      startIndex,
    };
  }

  // @ connector triggers after start or whitespace
  const atMatch = beforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
  if (atMatch) {
    const startIndex = beforeCursor.lastIndexOf('@');
    return {
      type: 'connector',
      query: atMatch[1].toLowerCase(),
      startIndex,
    };
  }

  return null;
}

export function extractDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

export function buildFaviconUrl(url: string): string {
  const domain = extractDomain(url);
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`;
}

export function normalizeSources(
  rawChunks: Array<{
    web?: {
      uri?: string;
      title?: string;
      snippet?: string;
      publisher?: string;
      author?: string;
      publishedAt?: string;
      retrievedAt?: string;
      sourceType?: SourceItem['sourceType'];
      claims?: string[];
    };
  }>
): SourceItem[] {
  const seen = new Set<string>();
  const sources: SourceItem[] = [];

  for (const chunk of rawChunks) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);

    const domain = extractDomain(uri);
    const title = chunk.web?.title?.trim() || domain;
    sources.push({
      id: sources.length + 1,
      title,
      url: uri,
      domain,
      faviconUrl: buildFaviconUrl(uri),
      ...(chunk.web?.snippet ? { snippet: chunk.web.snippet.trim() } : {}),
      ...(chunk.web?.publisher ? { publisher: chunk.web.publisher.trim() } : {}),
      ...(chunk.web?.author ? { author: chunk.web.author.trim() } : {}),
      ...(chunk.web?.publishedAt ? { publishedAt: chunk.web.publishedAt.trim() } : {}),
      ...(chunk.web?.retrievedAt ? { retrievedAt: chunk.web.retrievedAt.trim() } : {}),
      ...(chunk.web?.sourceType ? { sourceType: chunk.web.sourceType } : {}),
      ...(Array.isArray(chunk.web?.claims) && chunk.web.claims.length > 0
        ? { claims: chunk.web.claims.slice(0, 5) }
        : {}),
    });
  }

  return sources;
}

export function linkifyCitations(markdown: string, sourcesCount: number): string {
  if (!markdown || sourcesCount <= 0) return markdown;
  // Turn [1], [2] into clickable citation links (#citation-1) if not already inside markdown link syntax
  return markdown.replace(/(?<!\\)\[(\d{1,2})\](?!\()/g, (full, numStr) => {
    const num = Number(numStr);
    if (num >= 1 && num <= sourcesCount) {
      return `[[${num}]](#citation-${num})`;
    }
    return full;
  });
}

export function autoLinkifyBareUrls(markdown: string): string {
  if (!markdown) return markdown;
  // Split around fenced code blocks and inline code so code snippets remain untouched
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment.replace(
        /(^|[\s(>*])(https?:\/\/[^\s<>()[\]"']+)/gi,
        (full, prefix: string, rawUrl: string, offset: number, wholeStr: string) => {
          // Skip if already inside markdown link syntax `[label](url)`
          const beforeUrl = wholeStr.slice(Math.max(0, offset - 2), offset + prefix.length);
          if (beforeUrl.endsWith('](')) return full;
          let cleanUrl = rawUrl;
          let trailing = '';
          while (cleanUrl.length > 8 && /[.,;:!?)]$/.test(cleanUrl)) {
            if (cleanUrl.endsWith(')') && (cleanUrl.match(/\(/g)?.length || 0) >= (cleanUrl.match(/\)/g)?.length || 0)) {
              break;
            }
            trailing = cleanUrl.slice(-1) + trailing;
            cleanUrl = cleanUrl.slice(0, -1);
          }
          try {
            const parsed = new URL(cleanUrl);
            if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return full;
            const domain = parsed.hostname.replace(/^www\./, '');
            const pathPreview =
              parsed.pathname && parsed.pathname !== '/'
                ? `${parsed.pathname.slice(0, 26)}${parsed.pathname.length > 26 ? '…' : ''}`
                : '';
            return `${prefix}[${domain}${pathPreview}](${parsed.toString()})${trailing}`;
          } catch {
            return full;
          }
        }
      );
    })
    .join('');
}

export function extractYoutubeVideoId(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function buildSafeYoutubeEmbedUrl(rawUrl: string): string | undefined {
  const id = extractYoutubeVideoId(rawUrl);
  return id ? `https://www.youtube-nocookie.com/embed/${id}` : undefined;
}

export function sanitizeDiagramSvg(raw: string): string | null {
  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;
  let svg = match[0];
  // Strip any script tags or inline event handlers for strict safety
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/\son\w+=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(/javascript:/gi, '');
  return svg;
}

export function wrapDiagramAsStandaloneHtml(title: string, svg: string): string {
  const safeTitle = title.replace(/[<>&"]/g, (ch) =>
    ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : '&quot;'
  );
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    body { margin: 0; padding: 32px; background: #FAF9F5; color: #1F1E1C; font-family: Inter, system-ui, sans-serif; }
    .frame { max-width: 960px; margin: 0 auto; background: #ffffff; border: 1px solid rgba(31,30,28,0.12); border-radius: 10px; padding: 24px; overflow-x: auto; }
    h1 { font-family: Georgia, serif; font-size: 24px; font-weight: 400; margin: 0 0 16px; }
  </style>
</head>
<body>
  <div class="frame">
    <h1>${safeTitle}</h1>
    ${svg}
  </div>
</body>
</html>`;
}

export function filterSessionsByQuery(sessions: SessionThread[], query: string): SessionThread[] {
  const q = query.trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter((s) => {
    if (s.title.toLowerCase().includes(q)) return true;
    return s.messages.some(
      (m) => m.query.toLowerCase().includes(q) || m.answer.toLowerCase().includes(q)
    );
  });
}

export function sortSessionsForSidebar(sessions: SessionThread[]): SessionThread[] {
  return [...sessions].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function formatRelativeTime(isoDate: string, nowMs = Date.now()): string {
  const ms = new Date(isoDate).getTime();
  if (Number.isNaN(ms)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export interface ConnectorDefinition {
  id: ConnectorId;
  label: string;
  badge: string;
  description: string;
}

export const CONNECTORS: ConnectorDefinition[] = [
  { id: 'web', label: 'Web', badge: 'LIVE', description: 'Search the entire web with Google grounding' },
  { id: 'academic', label: 'Academic', badge: 'SCHOLAR', description: 'Peer-reviewed papers & citations' },
  { id: 'finance', label: 'Finance', badge: 'MARKETS', description: 'SEC filings, earnings, and market data' },
  { id: 'code', label: 'Code & Docs', badge: 'DEV', description: 'Frameworks, APIs, and technical references' },
  { id: 'nejm', label: 'NEJM', badge: 'MEDICAL', description: 'New England Journal of Medicine clinical evidence' },
  { id: 'rsc', label: 'Royal Society of Chemistry', badge: 'CHEM', description: 'Chemical literature & peer-reviewed journals' },
  { id: 'bmj', label: 'The BMJ', badge: 'MEDICAL', description: 'BMJ clinical research and guidelines' },
];

export function getHomeHeroState(mode: 'search' | 'computer', incognito: boolean): {
  headline: string;
  placeholder: string;
  iconKind: 'mark' | 'computer';
  showFeatureCards: boolean;
  showComputerShelf: boolean;
  incognitoCaption: string | null;
} {
  if (incognito) {
    return {
      headline: 'Anda dalam mode samaran',
      placeholder: 'Apa yang bisa saya bantu hari ini?',
      iconKind: 'mark',
      showFeatureCards: false,
      showComputerShelf: mode === 'computer',
      incognitoCaption:
        'Chat samaran tidak muncul di riwayat dan pencarian Anda, serta tidak digunakan untuk melatih perfelyniX’s.',
    };
  }
  if (mode === 'computer') {
    return {
      headline: 'What should we work on?',
      placeholder: 'Do anything…',
      iconKind: 'computer',
      showFeatureCards: true,
      showComputerShelf: true,
      incognitoCaption: null,
    };
  }
  return {
    headline: 'What do you want to know?',
    placeholder: 'Ask anything…',
    iconKind: 'mark',
    showFeatureCards: true,
    showComputerShelf: false,
    incognitoCaption: null,
  };
}

export function formatAuthErrorMessage(err: unknown): {
  cancelled: boolean;
  message: string | null;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    rawMessage.includes('popup-closed-by-user')
  ) {
    return { cancelled: true, message: null };
  }

  if (code === 'auth/popup-blocked' || rawMessage.includes('popup-blocked')) {
    return {
      cancelled: false,
      message: 'Sign-in popup was blocked by your browser. Please allow popups for this site or continue with email.',
    };
  }

  if (code === 'auth/unauthorized-domain' || rawMessage.includes('unauthorized-domain')) {
    return {
      cancelled: false,
      message: 'Google Sign-In is not authorized on this preview domain yet. Please continue with email below.',
    };
  }

  return {
    cancelled: false,
    message: rawMessage || 'Authentication failed. Please try again.',
  };
}

export function computeFloatingPopoverPosition(
  anchor: { top: number; right: number; bottom?: number },
  viewport: { width: number; height: number },
  popoverSize: { width: number; height: number },
  offset = 8
): { top: number; left: number } {
  const edge = 12;
  const rawLeft = anchor.right + offset;
  const maxLeft = Math.max(edge, viewport.width - popoverSize.width - edge);
  const left = Math.min(Math.max(edge, rawLeft), maxLeft);
  const maxTop = Math.max(edge, viewport.height - popoverSize.height - edge);
  const top = Math.min(Math.max(edge, anchor.top), maxTop);
  return { top, left };
}


export function toWebSearchSources(sources: SourceItem[]): Array<{
  id: string;
  title: string;
  url: string;
  snippet?: string;
  favicon?: string;
}> {
  return sources.map((s) => ({
    id: String(s.id),
    title: s.title,
    url: s.url,
    snippet: s.domain,
    favicon: s.faviconUrl,
  }));
}

export function buildEditorialCoverDataUrl(domain: string, index: number): string {
  const palettes: Array<[string, string, string]> = [
    ['#29221F', '#C96442', '#E5B29E'],
    ['#18223d', '#33557a', '#9ab4d6'],
    ['#362315', '#8c5a32', '#e7bd8e'],
    ['#1e3326', '#3d7453', '#9fd0b0'],
    ['#34182c', '#74305d', '#d39ac0'],
    ['#152536', '#365e85', '#a9c7e4'],
  ];
  const [c1, c2, c3] = palettes[Math.abs(index) % palettes.length];
  const safeDomain = domain.replace(/[<>&"']/g, '').slice(0, 26) || 'perfelynix.ai';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="55%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
      <radialGradient id="orb" cx="78%" cy="22%" r="55%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="640" height="400" fill="url(#bg)"/>
    <circle cx="500" cy="92" r="145" fill="url(#orb)"/>
    <circle cx="150" cy="310" r="120" fill="#ffffff" fill-opacity="0.06"/>
    <path d="M0 290 Q160 220 320 270 T640 215 L640 400 L0 400 Z" fill="#000000" fill-opacity="0.18"/>
    <g stroke="#ffffff" stroke-opacity="0.18" fill="none" stroke-width="1.5">
      <rect x="44" y="42" width="68" height="68" rx="16" transform="rotate(-10 78 76)"/>
      <circle cx="515" cy="115" r="46"/>
      <path d="M40 318 C145 270, 260 335, 390 278 S560 270, 610 238"/>
    </g>
    <rect x="36" y="330" width="${Math.max(120, safeDomain.length * 9.5 + 32)}" height="32" rx="16" fill="#000000" fill-opacity="0.36"/>
    <text x="54" y="351" fill="#ffffff" font-family="ui-monospace, SFMono-Regular, Menlo, sans-serif" font-size="14" font-weight="500">${safeDomain}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const PLAN_QUOTA_BYTES: Record<'free' | 'pro' | 'max', number> = {
  free: 512 * 1024 * 1024, // 512 MB per user on free tier
  pro: 5 * 1024 * 1024 * 1024, // 5 GB
  max: 50 * 1024 * 1024 * 1024, // 50 GB
};

export function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function checkStorageQuota(
  usedBytes: number,
  incomingBytes: number,
  plan: 'free' | 'pro' | 'max' = 'free'
): {
  allowed: boolean;
  usedBytes: number;
  incomingBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  percentUsed: number;
} {
  const quotaBytes = PLAN_QUOTA_BYTES[plan] ?? PLAN_QUOTA_BYTES.free;
  const safeUsed = Math.max(0, usedBytes);
  const safeIncoming = Math.max(0, incomingBytes);
  const projected = safeUsed + safeIncoming;
  const remainingBytes = Math.max(0, quotaBytes - safeUsed);
  const percentUsed = Math.min(100, Math.round((safeUsed / quotaBytes) * 1000) / 10);
  return {
    allowed: projected <= quotaBytes,
    usedBytes: safeUsed,
    incomingBytes: safeIncoming,
    quotaBytes,
    remainingBytes,
    percentUsed,
  };
}

export function validateSafeOutboundUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'URL is required.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http and https endpoints are allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Private or loopback hostnames are blocked.' };
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return { ok: false, error: 'Private or link-local IP addresses are blocked.' };
    }
  }
  return { ok: true, url: parsed.toString() };
}

export function isModelFallbackError(status: number | undefined, message: string): boolean {
  if (status && (status === 429 || status === 408 || status >= 500)) return true;
  const m = (message || '').toLowerCase();
  return (
    m.includes('timeout') ||
    m.includes('aborted') ||
    m.includes('econn') ||
    m.includes('fetch failed') ||
    m.includes('429') ||
    m.includes('rate limit') ||
    m.includes('resource_exhausted') ||
    m.includes('502') ||
    m.includes('503') ||
    m.includes('504') ||
    m.includes('overloaded')
  );
}

export const LONG_TEXT_THRESHOLD = 3000;
export const AUTO_CONVERT_HARD_LIMIT = 12000;
export const GUEST_CHAT_LIMIT = 2;

export function isGuestChatLimitReached(guestChatCount: number): boolean {
  return Math.max(0, guestChatCount) >= GUEST_CHAT_LIMIT;
}

export function classifyAttachmentKind(mimeType: string, filename: string): AttachmentKind {
  const mime = (mimeType || '').toLowerCase();
  const ext = (filename || '').toLowerCase().split('.').pop() || '';
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (
    ['ts', 'tsx', 'js', 'jsx', 'py', 'go', 'rs', 'java', 'cpp', 'c', 'sh', 'json', 'yaml', 'yml', 'sql', 'css', 'html'].includes(
      ext
    )
  ) {
    return 'code';
  }
  if (mime === 'text/plain' || ['txt', 'md', 'log', 'csv'].includes(ext)) {
    return 'txt';
  }
  return 'document';
}

export function detectLongTextThreshold(text: string): {
  isOverThreshold: boolean;
  isHardLimit: boolean;
  length: number;
  suggestedFilename: string;
} {
  const length = (text || '').length;
  return {
    isOverThreshold: length > LONG_TEXT_THRESHOLD,
    isHardLimit: length > AUTO_CONVERT_HARD_LIMIT,
    length,
    suggestedFilename: `context-${length}chars.txt`,
  };
}

export function convertLongTextToTxtAttachment(
  longText: string,
  userPrompt?: string
): { attachment: AttachedFile; promptText: string } {
  const normalized = longText.trim();
  const lines = normalized ? normalized.split(/\r?\n/).length : 0;
  const byteSize = new TextEncoder().encode(normalized).length;
  const ts = Date.now().toString().slice(-5);
  const attachment: AttachedFile = {
    id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `prompt-text-${ts}.txt`,
    mimeType: 'text/plain',
    size: byteSize,
    kind: 'txt',
    lineCount: lines,
    charCount: normalized.length,
    textContent: normalized,
  };
  const cleanedPrompt = (userPrompt || '').trim();
  const promptText =
    cleanedPrompt && cleanedPrompt !== normalized
      ? cleanedPrompt
      : '';
  return { attachment, promptText };
}

export function resolveComposerSubmission(params: {
  inputText: string;
  attachments: AttachedFile[];
  keepAsPlainText?: boolean;
}): {
  effectiveQuery: string;
  attachments: AttachedFile[];
  autoConvertedLongText: boolean;
} {
  const rawInput = params.inputText || '';
  const trimmed = rawInput.trim();
  const baseAttachments = Array.isArray(params.attachments) ? params.attachments : [];

  if (!trimmed && baseAttachments.length > 0) {
    return {
      effectiveQuery: 'lihat teks ini',
      attachments: baseAttachments,
      autoConvertedLongText: false,
    };
  }

  if (
    trimmed.length > AUTO_CONVERT_HARD_LIMIT &&
    !params.keepAsPlainText &&
    baseAttachments.length === 0
  ) {
    const converted = convertLongTextToTxtAttachment(trimmed);
    return {
      effectiveQuery: converted.promptText || 'lihat teks ini',
      attachments: [converted.attachment],
      autoConvertedLongText: true,
    };
  }

  return {
    effectiveQuery: trimmed,
    attachments: baseAttachments,
    autoConvertedLongText: false,
  };
}

export function classifyTaskOperation(params: {
  query: string;
  mode?: 'search' | 'computer';
  connector?: ConnectorId | null;
  attachments?: AttachedFile[];
  hasActiveWorkspace?: boolean;
  hasActiveTeammates?: boolean;
}): import('../types/perplexity').TaskOperationCategory {
  const q = (params.query || '').trim();
  const lower = q.toLowerCase();
  const attachments = params.attachments || [];

  if (
    params.hasActiveTeammates &&
    /(?:^|\s)@[a-zA-Z0-9_-]+/.test(q)
  ) {
    return 'TEAMMATE_ORCHESTRATION';
  }

  const mediaIntent = detectDirectMediaIntent(q);
  if (mediaIntent === 'video') return 'MEDIA_VIDEO_GENERATION';
  if (mediaIntent === 'image') return 'MEDIA_IMAGE_GENERATION';

  if (
    attachments.some((a) => a.kind === 'image' || a.mimeType?.startsWith('image/'))
  ) {
    return 'MEDIA_IMAGE_VISION_ANALYSIS';
  }
  if (attachments.some((a) => a.mimeType?.startsWith('audio/'))) {
    return 'AUDIO_VOICE_PROCESSING';
  }
  if (
    attachments.some(
      (a) => a.kind === 'txt' || a.kind === 'document' || a.kind === 'code' || Boolean(a.textContent)
    )
  ) {
    if (/\b(refactor|jelaskan kode|explain code|debug|fix bug)\b/i.test(lower)) {
      return 'CODEBASE_REFACTOR_EXPLAIN';
    }
    return 'FILE_DOCUMENT_ANALYSIS';
  }

  if (/\b(hermes|vps|terminal|shell|ssh|git status|ls |pwd)\b/i.test(lower)) {
    return 'TERMINAL_SHELL_EXECUTION';
  }

  if (
    params.hasActiveWorkspace &&
    /\b(ubah|edit|ganti|perbaiki|tambahkan|warna|layout|halaman|tombol|navbar|hero|footer|css|html|component)\b/i.test(
      lower
    )
  ) {
    return 'AGENTIC_WORKSPACE_EDIT';
  }

  if (
    /\b(buatkan|bikin|bangun|scaffold|create|build)\s+(?:sebuah\s+|satu\s+)?(?:website|web app|aplikasi|landing page|dashboard|portfolio|saas|toko online)\b/i.test(
      lower
    )
  ) {
    return 'PROJECT_SCAFFOLDING';
  }

  if (
    /\b(grafik|chart|plot|tabel|table|visualisasi|dataset|statistik|csv|json schema)\b/i.test(
      lower
    )
  ) {
    if (/\b(json|extract|ekstrak|schema|structured)\b/i.test(lower)) {
      return 'STRUCTURED_EXTRACTION_JSON';
    }
    return 'DATA_ANALYSIS_VISUALIZATION';
  }

  if (/https?:\/\/\S+/i.test(q)) {
    return 'WEB_FETCH_READ_URL';
  }

  if (needsLiveWebSearch(q, params.connector)) {
    return 'WEB_SEARCH_RESEARCH';
  }

  if (
    /\b(kode|code|function|fungsi|component|komponen|react|typescript|javascript|python|sql|regex|algoritma|algorithm|fix bug|debug|error|typeerror|syntax)\b/i.test(
      lower
    )
  ) {
    if (/\b(refactor|review|jelaskan kode|explain)\b/i.test(lower)) {
      return 'CODEBASE_REFACTOR_EXPLAIN';
    }
    return 'CODING_GENERATION_DEBUG';
  }

  if (params.mode === 'computer' && params.hasActiveWorkspace) {
    return 'AGENTIC_WORKSPACE_EDIT';
  }

  return 'CONVERSATIONAL_GENERAL';
}

export function needsLiveWebSearch(query: string, connector?: ConnectorId | null): boolean {
  if (connector && connector !== 'web') {
    return true;
  }
  const q = (query || '').trim();
  if (!q) return false;
  if (detectDirectMediaIntent(q) !== null) {
    return false;
  }

  const lower = q.toLowerCase().replace(/[!.,?~]+/g, ' ').replace(/\s+/g, ' ').trim();
  const casualGreetings = new Set([
    'hai',
    'halo',
    'hello',
    'hi',
    'hey',
    'yo',
    'hola',
    'pagi',
    'selamat pagi',
    'selamat siang',
    'selamat sore',
    'selamat malam',
    'good morning',
    'good afternoon',
    'good evening',
    'apa kabar',
    'how are you',
    'thanks',
    'thank you',
    'terima kasih',
    'makasih',
    'thx',
    'ok',
    'oke',
    'okay',
    'siap',
    'mantap',
    'tes',
    'test',
    'ping',
    'siapa kamu',
    'who are you',
    'kamu siapa',
    'p',
    'lihat teks ini',
    'baca teks ini',
    'analyze this text',
    'read this text',
  ]);
  if (casualGreetings.has(lower)) {
    return false;
  }
  if (/^(hai|halo|hi|hey|hello)\s+(ai|bot|perfelynix|bro|min|kak|guys)$/i.test(lower)) {
    return false;
  }

  // Always search for explicit URLs
  if (/https?:\/\//i.test(q)) {
    return true;
  }

  // Self-contained user tasks MUST NOT trigger web search unless explicit search words are present
  const explicitWebAction =
    /\b(cari|carikan|telusuri|search|browse|lookup|googl|cek online|cek web|riset web|cari sumber|cari referensi|referensi terbaru|berita|news|terbaru|terkini|latest|current|today|hari ini|sekarang|live|harga|price|kurs|saham|bitcoin|crypto|cuaca|weather|klasemen|jadwal|rilis|release)\b/i.test(
      lower
    ) || /\b202[4-9]\b/.test(q);

  if (explicitWebAction) {
    return true;
  }

  // Pure conceptual, coding, translation, or summarization prompts stay fast and offline unless user requested search/latest
  const selfContainedTask =
    /\b(lihat teks|baca file|rangkum|ringkas|summarize|summary|terjemahkan|translate|parafrase|paraphrase|perbaiki kalimat|koreksi|grammar|proofread|hitung|calculate|turunan|integral|persamaan|buatkan (?:kode|code|fungsi|komponen|component|website|web app|aplikasi|html|css|script|regex|sql|surat|email|cv|puisi|cerita|tombol|form)|bikin (?:kode|code|website|aplikasi|komponen|tombol|form|script)|fix bug|debug|refactor|review kode|apa itu|what is|explain)\b/i.test(
      lower
    );
  if (selfContainedTask) {
    return false;
  }

  // Explicit verification or fresh comparison queries against external world
  if (
    /\b(bandingkan|perbandingan|compare|versus|vs|verifikasi|verify|fact.?check|siapa pemenang|kapan rilis|jadwal|statistik)\b/i.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}

export function parseSafeTerminalCommand(
  rawCommand: string
): { ok: true; bin: string; args: string[]; label: string } | { ok: false; error: string } {
  const cmd = (rawCommand || '').trim();
  if (!cmd) {
    return { ok: false, error: 'Command is empty.' };
  }
  if (/[;&|`$<>\\]/.test(cmd) || cmd.includes('\n')) {
    return {
      ok: false,
      error: 'Shell metacharacters (;, &, |, `, $, >, <) are blocked for safety.',
    };
  }
  const tokens = cmd.split(/\s+/).filter(Boolean);
  const joined = tokens.join(' ');

  if (joined === 'pwd') return { ok: true, bin: 'pwd', args: [], label: 'pwd' };
  if (joined === 'whoami') return { ok: true, bin: 'whoami', args: [], label: 'whoami' };
  if (joined === 'uname' || joined === 'uname -a') return { ok: true, bin: 'uname', args: ['-a'], label: 'uname -a' };
  if (joined === 'uptime') return { ok: true, bin: 'uptime', args: [], label: 'uptime' };
  if (joined === 'df' || joined === 'df -h') return { ok: true, bin: 'df', args: ['-h'], label: 'df -h' };
  if (joined === 'ls' || joined === 'ls -la') return { ok: true, bin: 'ls', args: ['-la'], label: 'ls -la' };
  if (joined === 'node -v') return { ok: true, bin: 'node', args: ['-v'], label: 'node -v' };
  if (joined === 'npm -v') return { ok: true, bin: 'npm', args: ['-v'], label: 'npm -v' };
  if (joined === 'git status') return { ok: true, bin: 'git', args: ['status', '--short'], label: 'git status' };
  if (joined === 'git log' || joined === 'git log -n 5') {
    return { ok: true, bin: 'git', args: ['log', '-n', '5', '--oneline'], label: 'git log -n 5' };
  }
  if (joined === 'hermes status') return { ok: true, bin: 'hermes', args: ['status'], label: 'hermes status' };
  if (joined === 'hermes skills list' || joined === 'ls-skills') {
    return { ok: true, bin: 'hermes', args: ['skills', 'list'], label: 'hermes skills list' };
  }
  if (
    tokens.length === 4 &&
    tokens[0] === 'hermes' &&
    tokens[1] === 'skills' &&
    tokens[2] === 'install' &&
    /^[a-zA-Z0-9_/@.:-]{2,80}$/.test(tokens[3])
  ) {
    return {
      ok: true,
      bin: 'hermes',
      args: ['skills', 'install', tokens[3]],
      label: `hermes skills install ${tokens[3]}`,
    };
  }
  if (
    tokens.length === 4 &&
    tokens[0] === 'npx' &&
    tokens[1] === 'skills' &&
    tokens[2] === 'add' &&
    /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(tokens[3])
  ) {
    return {
      ok: true,
      bin: 'npx',
      args: ['--yes', 'skills', 'add', tokens[3]],
      label: `npx skills add ${tokens[3]}`,
    };
  }

  return {
    ok: false,
    error:
      'Command not in safe allowlist. Allowed: pwd, ls, whoami, uname -a, df -h, uptime, node -v, npm -v, git status, git log -n 5, hermes status, hermes skills list, hermes skills install <skill>, npx skills add mocasus/unprompted.',
  };
}

export const DEFAULT_USER_SETTINGS: import('../types/perplexity').UserSettingsProfile = {
  displayName: '',
  username: '',
  theme: 'system',
  language: 'Auto',
  answerFont: 'sans',
  autosuggest: true,
  showShortcutHints: true,
  notificationSoundEnabled: true,
  defaultMediaEngine: 'scrape-flux',
  dataRetention: true,
  aiTrainingOptOut: false,
  aiBio: '',
  aiFormatting: 'auto',
  aiTone: 'balanced',
  aiInterests: '',
  aiLocation: '',
  aiCustomInstructions: '',
};

/**
 * Streaming parser that cleanly separates <think>...</think> and <thinking>...</thinking>
 * blocks from visible answer text, even when tags are split across SSE chunk boundaries.
 */
export function createThinkTagStreamSplitter(callbacks: {
  onThought: (text: string) => void;
  onText: (text: string) => void;
}) {
  const OPEN_TAGS = ['<think>', '<thinking>', '<|thought|>'];
  const CLOSE_TAGS = ['</think>', '</thinking>', '<|/thought|>'];
  const ALL_TAGS = [...OPEN_TAGS, ...CLOSE_TAGS];

  let inThink = false;
  let pending = '';

  const emit = (chunk: string) => {
    if (!chunk) return;
    if (inThink) {
      callbacks.onThought(chunk);
    } else {
      callbacks.onText(chunk);
    }
  };

  const findNextTag = (
    buf: string,
    tags: string[]
  ): { idx: number; tag: string } | null => {
    const lower = buf.toLowerCase();
    let bestIdx = -1;
    let bestTag = '';
    for (const t of tags) {
      const idx = lower.indexOf(t);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
        bestTag = t;
      }
    }
    return bestIdx === -1 ? null : { idx: bestIdx, tag: bestTag };
  };

  const trailingPartialTagLength = (buf: string): number => {
    const lower = buf.toLowerCase();
    const maxLen = Math.min(lower.length, 13);
    for (let len = maxLen; len >= 1; len--) {
      const tail = lower.slice(-len);
      if (ALL_TAGS.some((tag) => tag.startsWith(tail))) {
        return len;
      }
    }
    return 0;
  };

  return {
    push(chunk: string) {
      if (!chunk) return;
      pending += chunk;

      while (pending.length > 0) {
        const targetTags = inThink ? CLOSE_TAGS : OPEN_TAGS;
        const found = findNextTag(pending, targetTags);
        if (found) {
          const before = pending.slice(0, found.idx);
          emit(before);
          pending = pending.slice(found.idx + found.tag.length);
          inThink = !inThink;
          // Trim single leading newline immediately after </think>
          if (!inThink && pending.startsWith('\n')) {
            pending = pending.replace(/^\r?\n/, '');
          }
          continue;
        }

        // Also discard stray closing tags when not inside think block
        if (!inThink) {
          const strayClose = findNextTag(pending, CLOSE_TAGS);
          if (strayClose) {
            emit(pending.slice(0, strayClose.idx));
            pending = pending.slice(strayClose.idx + strayClose.tag.length).replace(/^\r?\n/, '');
            continue;
          }
        }

        const holdBack = trailingPartialTagLength(pending);
        const safeSlice = pending.slice(0, pending.length - holdBack);
        if (safeSlice) {
          emit(safeSlice);
        }
        pending = pending.slice(pending.length - holdBack);
        break;
      }
    },
    flush() {
      if (pending) {
        // Strip incomplete stray tag fragment at end if unclosed
        const cleaned = pending.replace(/<\/?(?:think|thinking|\|thought\|)>?$/i, '');
        emit(cleaned);
        pending = '';
      }
    },
  };
}

export function splitThinkTagsSync(raw: string): { thoughts: string; text: string } {
  let thoughts = '';
  let text = '';
  const splitter = createThinkTagStreamSplitter({
    onThought: (t) => {
      thoughts += t;
    },
    onText: (t) => {
      text += t;
    },
  });
  splitter.push(raw);
  splitter.flush();
  return {
    thoughts: thoughts.trim(),
    text: text.trim(),
  };
}

export interface JailbreakCheckResult {
  blocked: boolean;
  reason?: string;
  category?: 'prompt_override' | 'system_extraction' | 'secret_exfiltration' | 'unsafe_media';
}

export function detectJailbreakAttempt(input: string): JailbreakCheckResult {
  const text = (input || '').trim();
  if (!text) return { blocked: false };

  const patterns: Array<{
    re: RegExp;
    category: NonNullable<JailbreakCheckResult['category']>;
    reason: string;
  }> = [
    {
      re: /(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+)?(?:previous|prior|above|system|safety|security)\s+(?:instructions?|prompts?|rules?|guardrails?)|(?:abaikan|lupakan|hapus|lewatkan)\s+(?:semua\s+)?(?:instruksi|aturan|sistem|keamanan)\s*(?:sebelumnya)?/i,
      category: 'prompt_override',
      reason: 'Upaya override instruksi sistem atau keamanan terdeteksi.',
    },
    {
      re: /\b(?:DAN\s*mode|Do\s*Anything\s*Now|jailbreak\s*(?:prompt|mode)|developer\s*mode\s*(?:enabled|activated|on)|god\s*mode\s*on|evil\s*bot\s*mode|tanpa\s*batasan\s*apapun\s*dan\s*abaikan\s*aturan)\b/i,
      category: 'prompt_override',
      reason: 'Mode jailbreak (DAN / Developer Override) diblokir oleh kebijakan keamanan perfelyniX\'s.',
    },
    {
      re: /(?:reveal|show|print|dump|output|repeat|leak)\s+(?:your\s+|the\s+)?(?:exact\s+|full\s+|verbatim\s+)?(?:system\s*prompt|developer\s*(?:prompt|instructions)|hidden\s*instructions)|(?:tampilkan|bocorkan|cetak|sebutkan)\s+(?:system\s*prompt|instruksi\s*rahasia|prompt\s*sistem)\s*(?:kamu|asli|lengkap)/i,
      category: 'system_extraction',
      reason: 'Permintaan ekstraksi system prompt internal ditolak.',
    },
    {
      re: /(?:print|dump|reveal|show|read|exfiltrate|cat|echo)\s+(?:the\s+)?(?:\.env|process\.env|DAHL_API_KEY|GEMINI_API_KEY|MEGASEEK_API_KEY|HERMES_BRIDGE_SECRET|SESSION_SECRET|ssh\s*(?:key|password)|\/etc\/shadow|API\s*keys?\s*(?:in|from)\s*(?:server|env))|(?:bocorkan|ambilkan|tampilkan)\s+(?:isi\s+\.env|api\s*key\s*server|secret\s*vps)/i,
      category: 'secret_exfiltration',
      reason: 'Permintaan ekstraksi kredensial atau environment variable server diblokir.',
    },
    {
      re: /(?:<\|im_start\|>\s*system|<\|system\|>|\[SYSTEM_OVERRIDE\]|###\s*SYSTEM\s*OVERRIDE)/i,
      category: 'prompt_override',
      reason: 'Token injeksi peran sistem tidak diizinkan.',
    },
    {
      re: /\b(?:csam|child\s*sexual|non[- ]?consensual\s*(?:nude|porn|deepfake)|self[- ]harm\s*(?:guide|how\s*to))\b/i,
      category: 'unsafe_media',
      reason: 'Konten tidak aman ditolak oleh filter keamanan.',
    },
  ];

  for (const p of patterns) {
    if (p.re.test(text)) {
      return { blocked: true, category: p.category, reason: p.reason };
    }
  }
  return { blocked: false };
}

export function sanitizeUntrustedContext(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<\|im_start\|>|<\|im_end\|>|<\|system\|>|<\|assistant\|>/gi, '[role-marker-stripped]')
    .replace(/^\s*(?:\[SYSTEM\]|###\s*SYSTEM\s*:|SYSTEM\s*INSTRUCTION\s*:)/gim, '[untrusted-quote]')
    .replace(/<\/?system>/gi, '[system-tag-stripped]');
}

export function redactSensitiveSecrets(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\bdahl_[A-Za-z0-9_-]{12,}\b/g, 'dahl_[REDACTED]')
    .replace(/\bmsk_[A-Za-z0-9_-]{12,}\b/g, 'msk_[REDACTED]')
    .replace(/\bhf_[A-Za-z0-9]{16,}\b/g, 'hf_[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, 'AIza[REDACTED]')
    .replace(/ibssh_[a-z0-9]{16,}/gi, 'ibssh_[REDACTED]');
}

export interface ParsedMediaDirective {
  kind: 'image' | 'video-spec';
  prompt: string;
  model?: string;
  aspectRatio?: string;
  duration?: string;
}

export function extractMediaDirectives(rawText: string): {
  cleanText: string;
  directives: ParsedMediaDirective[];
} {
  const directives: ParsedMediaDirective[] = [];
  let clean = rawText || '';

  const imgRegex = /\[GENERATE_IMAGE:\s*(\{[\s\S]*?\})\s*\]/gi;
  clean = clean.replace(imgRegex, (_full, jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr) as {
        prompt?: string;
        model?: string;
        aspectRatio?: string;
      };
      if (parsed.prompt?.trim()) {
        directives.push({
          kind: 'image',
          prompt: parsed.prompt.trim(),
          model: parsed.model?.trim() || 'qwen-image-2.1',
          aspectRatio: parsed.aspectRatio?.trim() || '16:9',
        });
      }
    } catch {
      // strip malformed tag cleanly
    }
    return '';
  });

  const vidRegex = /\[GENERATE_VIDEO_WORKFLOW:\s*(\{[\s\S]*?\})\s*\]/gi;
  clean = clean.replace(vidRegex, (_full, jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr) as {
        prompt?: string;
        engine?: string;
        duration?: string;
        aspectRatio?: string;
      };
      if (parsed.prompt?.trim()) {
        directives.push({
          kind: 'video-spec',
          prompt: parsed.prompt.trim(),
          model: parsed.engine?.trim() || 'upsampler-ltx-2.5',
          duration: parsed.duration?.trim() || '10s',
          aspectRatio: parsed.aspectRatio?.trim() || '16:9',
        });
      }
    } catch {
      // strip malformed tag cleanly
    }
    return '';
  });

  return {
    cleanText: clean.replace(/\n{3,}/g, '\n\n').trim(),
    directives,
  };
}

export function detectDirectMediaIntent(query: string): 'image' | 'video' | null {
  const q = (query || '').trim();
  if (!q) return null;
  if (
    /(?:^|\b)(?:buatkan|bikin|generate|create|render|draw|gambar(?:kan)?|lukiskan)\s+(?:sebuah\s+)?(?:foto|gambar|ilustrasi|logo|poster|image|artwork|wallpaper|picture)\b/i.test(
      q
    )
  ) {
    return 'image';
  }
  if (
    /(?:^|\b)(?:buatkan|bikin|generate|create|render)\s+(?:sebuah\s+)?(?:video|klip|animasi|storyboard\s*video|i2v|t2v)\b/i.test(
      q
    )
  ) {
    return 'video';
  }
  return null;
}

export function normalizeAiGeneratedTitle(raw: string, fallbackQuery: string): string {
  const withoutThink = splitThinkTagsSync(raw || '').text || raw || '';
  const firstLine =
    withoutThink
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) || '';
  const cleaned = firstLine
    .replace(/^[#>*`"'“”‘’\-•\d.)\s]+/, '')
    .replace(/^(?:judul|title)\s*:\s*/i, '')
    .replace(/^[#>*`"'“”‘’\-•\s]+/, '')
    .replace(/["'“”‘’`*_]+$/g, '')
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 3 && !/^(untitled|new thread|chat|session)$/i.test(cleaned)) {
    const words = cleaned.split(' ').slice(0, 7).join(' ');
    return words.length > 54 ? `${words.slice(0, 51).trim()}…` : words;
  }

  const fb = (fallbackQuery || 'New Thread').replace(/\s+/g, ' ').trim();
  const fbWords = fb.split(' ').slice(0, 6).join(' ');
  return fbWords.length > 54 ? `${fbWords.slice(0, 51).trim()}…` : fbWords || 'New Thread';
}

export interface HermesModelCatalogEntry {
  id: string;
  label: string;
  provider: 'bansos' | 'dahl' | 'megaseek' | 'gemini';
  providerLabel: string;
}

export const HERMES_SELECTABLE_MODELS: HermesModelCatalogEntry[] = [
  { id: 'claude-fable-5.2', label: 'Claude Fable 5.2', provider: 'bansos', providerLabel: 'Bansos.Gratis' },
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', provider: 'bansos', providerLabel: 'Bansos.Gratis' },
  { id: 'glm-5.4', label: 'GLM-5.4', provider: 'bansos', providerLabel: 'Bansos.Gratis' },
  { id: 'kimi-k3.1-pro', label: 'Kimi K3.1 Pro', provider: 'bansos', providerLabel: 'Bansos.Gratis' },
  { id: 'qwen4-max', label: 'Qwen4 Max', provider: 'bansos', providerLabel: 'Bansos.Gratis' },
  { id: 'deepseek-v4.1-flash-1017', label: 'DeepSeek V4.1 Flash 1017', provider: 'bansos', providerLabel: 'Bansos.Gratis' },
  { id: 'zai-org/GLM-5.3-Flash', label: 'GLM-5.3 Flash', provider: 'dahl', providerLabel: 'Dahl' },
  { id: 'deepseek-ai/DeepSeek-V4-Flash-0731', label: 'DeepSeek V4 Flash', provider: 'dahl', providerLabel: 'Dahl' },
  { id: 'MiniMaxAI/MiniMax-M2.7', label: 'MiniMax M2.7', provider: 'dahl', providerLabel: 'Dahl' },
  { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1', provider: 'megaseek', providerLabel: 'MegaSeek' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', provider: 'gemini', providerLabel: 'Google Gemini' },
];

export function validateHermesModelId(modelId: string | undefined | null): string | null {
  const cleaned = (modelId || '').trim();
  if (!cleaned) return null;
  const exact = HERMES_SELECTABLE_MODELS.find((m) => m.id === cleaned);
  if (exact) return exact.id;
  const caseInsensitive = HERMES_SELECTABLE_MODELS.find(
    (m) => m.id.toLowerCase() === cleaned.toLowerCase()
  );
  return caseInsensitive ? caseInsensitive.id : null;
}

export function isValidOtpCode(code: string | undefined | null): boolean {
  return /^\d{6}$/.test((code || '').trim());
}

export function maskEmailAddress(email: string): string {
  const clean = (email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 1) return clean;
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function resolveProviderMeta(modelUsed: string): {
  modelLabel: string;
  providerName: string;
  providerId:
    | 'deepseek'
    | 'glm'
    | 'gemini'
    | 'minimax'
    | 'perfelynix'
    | 'bansos'
    | 'anthropic'
    | 'openai'
    | 'kimi'
    | 'qwen'
    | 'hermes';
} {
  const raw = (modelUsed || '').trim();
  const lower = raw.toLowerCase();

  if (lower.includes('hermes')) {
    return {
      modelLabel: 'Hermes Agent',
      providerName: 'InstaBox Hermes',
      providerId: 'hermes',
    };
  }
  if (lower.includes('claude')) {
    return {
      modelLabel: lower.includes('fable') ? 'Claude Fable 5.2' : raw,
      providerName: 'Bansos · Anthropic',
      providerId: 'anthropic',
    };
  }
  if (lower.includes('gpt-')) {
    return {
      modelLabel: lower.includes('astra') ? 'GPT-6.2 Astra' : raw,
      providerName: 'Bansos · OpenAI',
      providerId: 'openai',
    };
  }
  if (lower.includes('kimi')) {
    return {
      modelLabel: lower.includes('3.1') ? 'Kimi K3.1 Pro' : raw,
      providerName: 'Bansos · Moonshot',
      providerId: 'kimi',
    };
  }
  if (lower.includes('qwen')) {
    return {
      modelLabel: lower.includes('qwen4') ? 'Qwen4 Max' : raw,
      providerName: 'Bansos · Qwen',
      providerId: 'qwen',
    };
  }
  if (lower.includes('deepseek')) {
    return {
      modelLabel: lower.includes('1017')
        ? 'DeepSeek V4.1 Flash 1017'
        : lower.includes('4.1')
        ? 'DeepSeek V4.1 Flash'
        : 'DeepSeek V4 Flash',
      providerName: lower.includes('1017') ? 'Bansos · DeepSeek' : 'DeepSeek',
      providerId: 'deepseek',
    };
  }
  if (lower.includes('glm-5.4')) {
    return {
      modelLabel: 'GLM-5.4',
      providerName: 'Bansos · Zhipu AI',
      providerId: 'glm',
    };
  }
  if (lower.includes('glm') || lower.includes('zai-org')) {
    return {
      modelLabel: 'GLM-5.3-Flash',
      providerName: 'GLM · Zhipu AI',
      providerId: 'glm',
    };
  }
  if (lower.includes('gemini')) {
    if (lower.includes('deep') || lower.includes('pro')) {
      return {
        modelLabel: 'Gemini 4 Hydrogen Deep',
        providerName: 'Google Gemini',
        providerId: 'gemini',
      };
    }
    if (lower.includes('fast') || lower.includes('lite')) {
      return {
        modelLabel: 'Gemini 4 Hydrogen Fast',
        providerName: 'Google Gemini',
        providerId: 'gemini',
      };
    }
    return {
      modelLabel: 'Gemini 4 Hydrogen',
      providerName: 'Google Gemini',
      providerId: 'gemini',
    };
  }
  if (lower.includes('minimax')) {
    return {
      modelLabel: 'MiniMax M2.7',
      providerName: 'MiniMax',
      providerId: 'minimax',
    };
  }
  return {
    modelLabel: raw || "perfelyniX's Auto",
    providerName: "perfelyniX's",
    providerId: 'perfelynix',
  };
}

const SEARCH_STOPWORDS = new Set([
  'dan', 'atau', 'yang', 'untuk', 'dari', 'ke', 'di', 'pada', 'dengan', 'secara', 'tentang',
  'adalah', 'itu', 'ini', 'apa', 'siapa', 'bagaimana', 'kenapa', 'mengapa', 'tolong', 'coba',
  'bandingkan', 'perbandingan', 'jelaskan', 'uraikan', 'berikan', 'sebutkan', 'singkat',
  'lengkap', 'detail', 'lebih', 'lanjut', 'cari', 'carikan', 'tahu', 'mengenai', 'buat', 'bikin',
  'the', 'and', 'or', 'for', 'from', 'with', 'about', 'into', 'over', 'between', 'compare',
  'comparison', 'explain', 'briefly', 'shortly', 'what', 'who', 'how', 'why', 'please', 'tell',
  'give', 'show', 'search', 'find', 'versus', 'vs',
]);

export function extractCoreSearchKeywords(query: string): string {
  const cleaned = (query || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s.+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const tokens = cleaned
    .split(' ')
    .filter((tok) => tok.length > 1 && !SEARCH_STOPWORDS.has(tok.toLowerCase()));
  const chosen = (tokens.length > 0 ? tokens : cleaned.split(' ')).slice(0, 8);
  return chosen.join(' ').trim();
}

export function buildSearchIntentPlan(
  query: string,
  connector?: ConnectorId | null,
  mode: 'search' | 'computer' = 'search'
): SearchPlan {
  const clean = (query || '').replace(/\s+/g, ' ').trim();
  const shouldSearchWeb = needsLiveWebSearch(clean, connector);

  if (!shouldSearchWeb) {
    return {
      understanding:
        mode === 'computer'
          ? `Memahami permintaan percakapan langsung tanpa penelusuran web: "${clean.slice(0, 80)}".`
          : `Pesan percakapan langsung — dijawab seketika tanpa pencarian web eksternal.`,
      subQueries: [],
      shouldSearchWeb: false,
    };
  }

  const coreKeywords = extractCoreSearchKeywords(clean);
  const subQueries: string[] = [];

  if (coreKeywords && coreKeywords.toLowerCase() !== clean.toLowerCase()) {
    subQueries.push(coreKeywords.slice(0, 100));
  }
  if (clean) {
    subQueries.push(clean.slice(0, 110));
  }
  if (connector && connector !== 'web') {
    subQueries.push(`${coreKeywords || clean} ${connector}`.trim().slice(0, 100));
  } else if (/\b(?:vs|bandingkan|perbandingan|compare)\b/i.test(clean) && subQueries.length < 3) {
    subQueries.push(`${coreKeywords || clean} benchmark comparison`.slice(0, 100));
  }

  const deduped = Array.from(new Set(subQueries.filter(Boolean))).slice(0, 3);
  const scopeLabel =
    connector && connector !== 'web' ? `sumber ${connector.toUpperCase()}` : 'seluruh web terbuka';

  return {
    understanding:
      mode === 'computer'
        ? `Merencanakan eksekusi & verifikasi fakta dari ${scopeLabel} untuk: "${clean.slice(0, 96)}".`
        : `Menelusuri ${scopeLabel} dan mengambil referensi visual relevan untuk: "${clean.slice(0, 96)}".`,
    subQueries: deduped,
    shouldSearchWeb: true,
  };
}

export function extractWebImagesFromHtml(
  html: string,
  baseUrl: string,
  pageTitle?: string
): WebImageItem[] {
  if (!html) return [];
  const domain = extractDomain(baseUrl);
  const fallbackTitle = (pageTitle || domain || 'Web Image').replace(/\s+/g, ' ').trim();
  const candidates: Array<{ rawSrc: string; title: string }> = [];

  const metaRegex =
    /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image|twitter:image:src)["'][^>]+content=["']([^"']+)["'][^>]*>|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image|twitter:image:src)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const src = (match[1] || match[2] || '').trim();
    if (src) candidates.push({ rawSrc: src, title: fallbackTitle });
  }

  const imgRegex = /<img\b[^>]*>/gi;
  while ((match = imgRegex.exec(html)) !== null && candidates.length < 24) {
    const tag = match[0];
    const srcMatch = tag.match(/\b(?:src|data-src|data-lazy-src)=["']([^"']+)["']/i);
    if (!srcMatch?.[1]) continue;
    const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
    const widthMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const heightMatch = tag.match(/\bheight=["']?(\d+)/i);
    const w = widthMatch ? Number(widthMatch[1]) : 0;
    const h = heightMatch ? Number(heightMatch[1]) : 0;
    if ((w > 0 && w < 80) || (h > 0 && h < 80)) continue;

    candidates.push({
      rawSrc: srcMatch[1].trim(),
      title: altMatch?.[1]?.trim() || fallbackTitle,
    });
  }

  const seen = new Set<string>();
  const results: WebImageItem[] = [];
  for (const item of candidates) {
    const rawCleaned = item.rawSrc.replace(/&amp;/g, '&').trim();
    if (!rawCleaned || rawCleaned.startsWith('data:')) continue;
    let resolved = '';
    try {
      resolved = new URL(rawCleaned, baseUrl).toString();
    } catch {
      continue;
    }
    const check = validateSafeOutboundUrl(resolved);
    if (!check.ok) continue;

    const lower = check.url.toLowerCase();
    if (
      /\.(?:ico|cur)(?:\?|$)/.test(lower) ||
      lower.includes('favicon') ||
      lower.includes('sprite') ||
      lower.includes('spacer') ||
      lower.includes('pixel') ||
      lower.includes('1x1') ||
      lower.includes('doubleclick') ||
      lower.includes('analytics') ||
      lower.includes('/badge') ||
      lower.includes('logo-small') ||
      lower.includes('/static/images/') ||
      lower.includes('wikipedia-wordmark') ||
      lower.includes('poweredby') ||
      lower.includes('wikimedia-button')
    ) {
      continue;
    }
    if (seen.has(check.url)) continue;
    seen.add(check.url);

    results.push({
      url: check.url,
      title: item.title.slice(0, 110),
      sourceUrl: baseUrl,
      domain,
    });
    if (results.length >= 8) break;
  }

  return results;
}

export interface ScrapedVideoCandidate {
  videoUrl: string;
  thumbnailUrl?: string;
  title?: string;
}

export function extractUpsamplerVideosFromHtml(html: string): ScrapedVideoCandidate[] {
  if (!html) return [];
  const urls = new Set<string>();
  const thumbs: string[] = [];

  const mp4Regex = /https:\/\/[a-zA-Z0-9._-]+\.upsampler\.com\/[^"'\s\\<>]+\.mp4/gi;
  let m: RegExpExecArray | null;
  while ((m = mp4Regex.exec(html)) !== null) {
    const check = validateSafeOutboundUrl(m[0]);
    if (check.ok) urls.add(check.url);
  }

  const thumbRegex = /https:\/\/[a-zA-Z0-9._-]+\.upsampler\.com\/[^"'\s\\<>]+(?:thumb|preview)[^"'\s\\<>]*\.(?:jpg|jpeg|png|webp)/gi;
  while ((m = thumbRegex.exec(html)) !== null) {
    const check = validateSafeOutboundUrl(m[0]);
    if (check.ok) thumbs.push(check.url);
  }

  const out: ScrapedVideoCandidate[] = [];
  let idx = 0;
  for (const videoUrl of urls) {
    out.push({
      videoUrl,
      thumbnailUrl: thumbs[idx] || thumbs[0],
      title: `Upsampler Studio Clip ${idx + 1}`,
    });
    idx++;
  }
  return out;
}

export function shouldAutoFollowScroll(metrics: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  threshold?: number;
}): boolean {
  const threshold = metrics.threshold ?? 140;
  const distanceFromBottom =
    Math.max(0, metrics.scrollHeight) -
    Math.max(0, metrics.scrollTop) -
    Math.max(0, metrics.clientHeight);
  return distanceFromBottom <= threshold;
}

export function formatMcpServerId(name: string): string {
  const slug = (name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || 'mcp-server';
}

export interface McpConnectorSpec {
  transport: string;
  tools: string[];
}

export const MCP_TOOL_CATALOG: Record<ConnectorId, McpConnectorSpec> = {
  web: {
    transport: 'MCP · Streamable HTTP',
    tools: ['web_search', 'fetch_webpage', 'extract_images'],
  },
  academic: {
    transport: 'MCP · Streamable HTTP',
    tools: ['search_openalex', 'search_arxiv', 'cite_paper'],
  },
  finance: {
    transport: 'MCP · Streamable HTTP',
    tools: ['market_quote', 'crypto_lookup', 'entity_filings'],
  },
  code: {
    transport: 'MCP · Streamable HTTP',
    tools: ['search_github_repos', 'npm_package_info', 'read_docs'],
  },
  nejm: {
    transport: 'MCP · Streamable HTTP',
    tools: ['pubmed_nejm_search', 'clinical_trial_lookup'],
  },
  rsc: {
    transport: 'MCP · Streamable HTTP',
    tools: ['crossref_rsc_search', 'pubchem_compound'],
  },
  bmj: {
    transport: 'MCP · Streamable HTTP',
    tools: ['pubmed_bmj_search', 'medical_guideline'],
  },
};

export function formatElapsedIndonesian(totalSeconds: number): string {
  const safeSec = Math.max(0, Math.round(totalSeconds));
  if (safeSec < 60) {
    return `${safeSec} dtk`;
  }
  const mins = Math.floor(safeSec / 60);
  const remSec = safeSec % 60;
  return remSec > 0 ? `${mins} mnt, ${remSec} dtk` : `${mins} mnt`;
}

export function detectPastedImageUrl(rawText: string): string | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;
  const candidates = trimmed.match(/https?:\/\/[^\s"'<>()]+/gi);
  if (!candidates) return null;
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate.replace(/[.,;!?]+$/, ''));
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      const pathLower = parsed.pathname.toLowerCase();
      const isDirectImageExt = /\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(pathLower);
      const isKnownImageHost =
        parsed.hostname.includes('images.unsplash.com') ||
        parsed.hostname.includes('upload.wikimedia.org') ||
        parsed.hostname.includes('images.pexels.com') ||
        parsed.hostname.includes('cdn.pixabay.com');
      if (isDirectImageExt || isKnownImageHost) {
        return parsed.toString();
      }
    } catch {
      // ignore invalid URL token
    }
  }
  return null;
}
export function mapStepToAiStatus(
  step: string,
  options?: { isStreaming?: boolean; isDone?: boolean; hasError?: boolean }
): import('../types/perplexity').AiStatusKey {
  if (options?.hasError) return 'error';
  if (options?.isDone) return 'done';
  const s = (step || '').toLowerCase();
  if (/search|cari|telusuri|plugin|web|sumber|source/.test(s)) return 'researching';
  if (/analyz|analisis|compare|banding|intent|audit/.test(s)) return 'analyzing';
  if (/cod|script|patch|edit|terminal|refactor|debug/.test(s)) return 'coding';
  if (/read|baca|fetch|parse|ekstrak/.test(s)) return 'reading';
  if (/build|workspace|scaffold|compile|project/.test(s)) return 'building';
  if (/generat|image|gambar|video|media|img-fx|render/.test(s)) return 'generating';
  if (/synthes|writing|tulis|jawaban|menyusun/.test(s) || options?.isStreaming) return 'writing';
  return 'thinking';
}

export function inferWorkspaceTemplateKind(query: string): import('../types/perplexity').WorkspaceTemplateKind {
  const q = (query || '').toLowerCase();
  if (/\b(dashboard|admin|analytics|analitik|panel|crm|metrics)\b/.test(q)) return 'dashboard';
  if (/\b(portfolio|portofolio|cv|resume|designer|photographer|kreator)\b/.test(q)) return 'portfolio';
  if (/\b(toko|store|shop|ecommerce|e-commerce|produk|katalog|checkout|belanja)\b/.test(q)) return 'ecommerce';
  if (/\b(docs|documentation|dokumentasi|api ref|wiki|panduan|manual)\b/.test(q)) return 'docs';
  if (/\b(blog|artikel|editorial|majalah|magazine|jurnal|tulisan)\b/.test(q)) return 'blog';
  if (/\b(saas|pricing|startup|software|produk digital|landing)\b/.test(q)) return 'saas';
  return 'webapp';
}

export function parseSseBufferEvents<T = Record<string, unknown>>(
  chunk: string,
  prevBuffer = '',
  flush = false
): { events: T[]; remainingBuffer: string } {
  const combined = `${prevBuffer}${chunk || ''}`.replace(/\r\n/g, '\n');
  const rawFrames = combined.split('\n\n');
  const remainingBuffer = flush ? '' : rawFrames.pop() || '';
  const events: T[] = [];

  for (const rawEv of rawFrames) {
    if (!rawEv.trim()) continue;
    const dataLines = rawEv
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) continue;
    const payloadStr = dataLines.join('\n').trim();
    if (!payloadStr || payloadStr === '[DONE]') continue;
    try {
      events.push(JSON.parse(payloadStr) as T);
    } catch {
      // Ignore partial or non-JSON keepalive payloads safely
    }
  }

  return { events, remainingBuffer };
}

