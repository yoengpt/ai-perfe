import * as cheerio from 'cheerio';
import {
  CONNECTORS,
  extractCoreSearchKeywords,
  extractDomain,
  extractWebImagesFromHtml,
  normalizeSources,
  validateSafeOutboundUrl,
} from '../lib/perplexity-utils';
import type {
  ConnectorId,
  McpToolInfo,
  PluginConnectionState,
  PluginSampleResult,
  SourceItem,
  WebImageItem,
} from '../types/perplexity';
import {
  analyzeSourceConsistency,
  inferSourceTypeFromUrl,
  readWebpageDeep,
  searchInternetImages,
  type DeepWebpageResult,
} from './web-research-engine';
import {
  decryptPluginToken,
  sanitizePluginConfigForClient,
  type StoredCustomMcpServer,
  type StoredPluginConfig,
} from './vps-vault';

const FETCH_TIMEOUT_MS = 10000;
const PLUGIN_RACE_TIMEOUT_MS = 12000;
const USER_AGENT = 'perfelyniX-AnswerEngine/1.0 (+https://perfelynix.ai)';

export const PLUGIN_ENDPOINT_LABELS: Record<string, string> = {
  web: 'Full Open Web Search (DuckDuckGo + Live Web)',
  academic: 'OpenAlex + arXiv APIs',
  finance: 'CoinGecko & Market Entities',
  code: 'GitHub Repos + npm Registry',
  nejm: 'NCBI PubMed (NEJM)',
  rsc: 'Crossref RSC + PubChem REST',
  bmj: 'NCBI PubMed (The BMJ)',
};

async function fetchJsonSafe(
  url: string,
  headers: Record<string, string> = {}
): Promise<unknown> {
  const resp = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      ...headers,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    throw new Error(`Upstream HTTP ${resp.status}`);
  }
  return resp.json();
}

async function fetchTextSafe(
  url: string,
  headers: Record<string, string> = {}
): Promise<string> {
  const resp = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      ...headers,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    throw new Error(`Upstream HTTP ${resp.status}`);
  }
  return resp.text();
}

async function queryAcademicLive(q: string): Promise<PluginSampleResult[]> {
  const term = q.trim() || 'transformer reasoning';
  const results: PluginSampleResult[] = [];

  try {
    const oa = (await fetchJsonSafe(
      `https://api.openalex.org/works?search=${encodeURIComponent(term)}&per-page=4&sort=cited_by_count:desc`
    )) as {
      results?: Array<{
        title?: string;
        doi?: string;
        id?: string;
        publication_year?: number;
        cited_by_count?: number;
        primary_location?: { source?: { display_name?: string } };
      }>;
    };

    for (const w of oa.results || []) {
      const url = w.doi || w.id;
      if (!w.title || !url) continue;
      results.push({
        title: w.title,
        url,
        snippet: `${w.primary_location?.source?.display_name || 'OpenAlex'} · ${w.publication_year || ''} · ${w.cited_by_count ?? 0} citations`,
      });
    }
  } catch {
    // fallback to arXiv below
  }

  if (results.length < 3) {
    try {
      const xml = await fetchTextSafe(
        `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(term)}&max_results=3`
      );
      const entries = xml.split('<entry>').slice(1);
      for (const entry of entries) {
        const title = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.replace(/\s+/g, ' ').trim();
        const url = entry.match(/<id>([\s\S]*?)<\/id>/)?.[1]?.trim();
        const summary = entry
          .match(/<summary>([\s\S]*?)<\/summary>/)?.[1]
          ?.replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180);
        if (title && url) {
          results.push({ title, url, snippet: summary || 'arXiv preprint' });
        }
      }
    } catch {
      // ignore if arXiv rate limits
    }
  }

  return results.slice(0, 5);
}

async function queryCodeLive(q: string): Promise<PluginSampleResult[]> {
  const term = q.trim() || 'typescript llm agent';
  const results: PluginSampleResult[] = [];
  const ghHeaders: Record<string, string> = {};
  if (process.env.GITHUB_TOKEN?.trim()) {
    ghHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }

  try {
    const gh = (await fetchJsonSafe(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(term)}&sort=stars&per_page=3`,
      ghHeaders
    )) as {
      items?: Array<{
        full_name?: string;
        html_url?: string;
        description?: string;
        stargazers_count?: number;
        language?: string;
      }>;
    };
    for (const repo of gh.items || []) {
      if (!repo.full_name || !repo.html_url) continue;
      results.push({
        title: `${repo.full_name} (${repo.stargazers_count ?? 0} ★)`,
        url: repo.html_url,
        snippet: `${repo.language || 'Repo'} — ${(repo.description || '').slice(0, 150)}`,
      });
    }
  } catch {
    // fallback to npm below
  }

  try {
    const npm = (await fetchJsonSafe(
      `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(term)}&size=3`
    )) as {
      objects?: Array<{
        package?: {
          name?: string;
          version?: string;
          description?: string;
          links?: { npm?: string; homepage?: string };
        };
      }>;
    };
    for (const obj of npm.objects || []) {
      const pkg = obj.package;
      if (!pkg?.name) continue;
      results.push({
        title: `npm: ${pkg.name}@${pkg.version || 'latest'}`,
        url: pkg.links?.npm || pkg.links?.homepage || `https://www.npmjs.com/package/${pkg.name}`,
        snippet: (pkg.description || 'npm package').slice(0, 150),
      });
    }
  } catch {
    // ignore npm failure
  }

  return results.slice(0, 5);
}

async function queryFinanceLive(q: string): Promise<PluginSampleResult[]> {
  const term = q.trim() || 'bitcoin ethereum nvidia';
  const results: PluginSampleResult[] = [];

  const [cgRes, newsRes, webRes] = await Promise.allSettled([
    fetchJsonSafe(
      `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(term.split(' ')[0] || 'bitcoin')}`
    ),
    queryGoogleNewsRss(`${term} finance market`, false),
    queryBingWebRss(`${term} stock price market`, false),
  ]);

  if (cgRes.status === 'fulfilled') {
    const cg = cgRes.value as {
      coins?: Array<{ id?: string; name?: string; symbol?: string; market_cap_rank?: number }>;
    };
    for (const coin of (cg.coins || []).slice(0, 3)) {
      if (!coin.id || !coin.name) continue;
      results.push({
        title: `${coin.name} (${coin.symbol || ''})`,
        url: `https://www.coingecko.com/en/coins/${coin.id}`,
        snippet: `CoinGecko Rank #${coin.market_cap_rank ?? 'N/A'}`,
      });
    }
  }
  if (newsRes.status === 'fulfilled') {
    results.push(...newsRes.value.slice(0, 3));
  }
  if (webRes.status === 'fulfilled') {
    results.push(...webRes.value.slice(0, 3));
  }

  return results.slice(0, 6);
}

async function queryPubMedLive(q: string, journalFilter?: string): Promise<PluginSampleResult[]> {
  const baseTerm = q.trim() || 'randomized clinical trial';
  const searchTerm = journalFilter ? `(${baseTerm}) AND ${journalFilter}[Journal]` : baseTerm;
  const results: PluginSampleResult[] = [];

  const esearch = (await fetchJsonSafe(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(searchTerm)}&retmax=4&retmode=json`
  )) as { esearchresult?: { idlist?: string[] } };

  const ids = esearch.esearchresult?.idlist || [];
  if (ids.length === 0) return results;

  const esummary = (await fetchJsonSafe(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(ids.join(','))}&retmode=json`
  )) as {
    result?: Record<
      string,
      { title?: string; fulljournalname?: string; pubdate?: string; uid?: string }
    >;
  };

  for (const id of ids) {
    const doc = esummary.result?.[id];
    if (!doc?.title) continue;
    results.push({
      title: doc.title,
      url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      snippet: `${doc.fulljournalname || journalFilter || 'PubMed'} · ${doc.pubdate || ''}`,
    });
  }
  return results;
}

async function queryChemistryLive(q: string): Promise<PluginSampleResult[]> {
  const term = q.trim() || 'catalysis';
  const results: PluginSampleResult[] = [];

  try {
    const cr = (await fetchJsonSafe(
      `https://api.crossref.org/works?query=${encodeURIComponent(term)}&filter=member:292&rows=4`
    )) as {
      message?: {
        items?: Array<{
          title?: string[];
          DOI?: string;
          URL?: string;
          'container-title'?: string[];
        }>;
      };
    };
    for (const item of cr.message?.items || []) {
      const title = item.title?.[0];
      const url = item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : '');
      if (title && url) {
        results.push({
          title,
          url,
          snippet: item['container-title']?.[0] || 'Royal Society of Chemistry',
        });
      }
    }
  } catch {
    // ignore crossref error
  }

  if (results.length === 0) {
    try {
      const compound = encodeURIComponent(term.split(/\s+/)[0] || 'aspirin');
      const pc = (await fetchJsonSafe(
        `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${compound}/property/MolecularFormula,MolecularWeight,IUPACName/JSON`
      )) as {
        PropertyTable?: {
          Properties?: Array<{
            CID?: number;
            MolecularFormula?: string;
            MolecularWeight?: string;
            IUPACName?: string;
          }>;
        };
      };
      for (const prop of pc.PropertyTable?.Properties || []) {
        if (!prop.CID) continue;
        results.push({
          title: `PubChem CID ${prop.CID} (${prop.MolecularFormula || term})`,
          url: `https://pubchem.ncbi.nlm.nih.gov/compound/${prop.CID}`,
          snippet: `${prop.IUPACName || ''} · MW ${prop.MolecularWeight || ''}`,
        });
      }
    } catch {
      // ignore pubchem miss
    }
  }

  return results.slice(0, 5);
}

async function queryWikipediaLive(q: string, lang: 'en' | 'id' = 'en'): Promise<PluginSampleResult[]> {
  const term = q.trim() || 'Artificial intelligence';
  const host = lang === 'id' ? 'id.wikipedia.org' : 'en.wikipedia.org';
  const data = (await fetchJsonSafe(
    `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(term)}&srlimit=4&format=json&origin=*`
  )) as {
    query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> };
  };

  return (data.query?.search || [])
    .filter((item) => item.title)
    .map((item) => ({
      title: item.title!,
      url: `https://${host}/wiki/${encodeURIComponent(item.title!.replace(/\s+/g, '_'))}`,
      snippet: (item.snippet || '').replace(/<[^>]+>/g, ''),
    }));
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDdgTargetUrl(rawHref: string): string {
  try {
    const full = rawHref.startsWith('//') ? `https:${rawHref}` : rawHref;
    const parsed = new URL(full, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    if (uddg && /^https?:\/\//i.test(uddg)) {
      return uddg;
    }
    if (/^https?:\/\//i.test(full) && !full.includes('duckduckgo.com/l/')) {
      return full;
    }
  } catch {
    // ignore malformed link
  }
  return '';
}

function decodeBingRedirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.endsWith('bing.com')) {
      const urlParam = parsed.searchParams.get('url') || parsed.searchParams.get('r');
      if (urlParam && /^https?:\/\//i.test(urlParam)) {
        return urlParam;
      }
      if (parsed.pathname.startsWith('/ck/')) {
        const uParam = parsed.searchParams.get('u') || '';
        if (uParam.startsWith('a1')) {
          const b64 = uParam.slice(2).replace(/-/g, '+').replace(/_/g, '/');
          const decoded = Buffer.from(b64, 'base64').toString('utf8');
          if (/^https?:\/\//i.test(decoded)) {
            return decoded;
          }
        }
      }
    }
  } catch {
    // ignore malformed URL
  }
  return rawUrl;
}

function parseRssItems(xml: string, maxItems = 6): PluginSampleResult[] {
  if (!xml) return [];
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: PluginSampleResult[] = [];
  $('item').each((_, el) => {
    if (items.length >= maxItems) return false;
    const title = decodeHtmlEntities($(el).find('title').first().text() || '');
    const rawLink = ($(el).find('link').first().text() || '').trim();
    const link = decodeBingRedirectUrl(rawLink);
    const desc = decodeHtmlEntities($(el).find('description').first().text() || '');
    if (title && /^https?:\/\//i.test(link)) {
      items.push({
        title: title.slice(0, 160),
        url: link,
        snippet: (desc || title).slice(0, 260),
      });
    }
  });
  return items;
}

function hasKeywordOverlap(item: PluginSampleResult, queryTerms: string[]): boolean {
  if (queryTerms.length === 0) return true;
  const haystack = `${item.title} ${item.snippet} ${item.url}`.toLowerCase();
  return queryTerms.some((kw) => haystack.includes(kw));
}

async function queryBingWebRss(searchTerm: string, isIndonesian = false): Promise<PluginSampleResult[]> {
  const xml = await fetchTextSafe(
    `https://www.bing.com/search?q=${encodeURIComponent(searchTerm)}&format=rss&setlang=${isIndonesian ? 'id' : 'en'}`,
    {
      'Accept-Language': isIndonesian ? 'id-ID,id;q=0.9,en;q=0.8' : 'en-US,en;q=0.9',
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    }
  );
  const queryTerms = searchTerm
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return parseRssItems(xml, 8).filter((item) => hasKeywordOverlap(item, queryTerms));
}

async function queryBingNewsRss(searchTerm: string, isIndonesian = false): Promise<PluginSampleResult[]> {
  const market = isIndonesian ? '&mkt=id-ID' : '&mkt=en-US';
  const xml = await fetchTextSafe(
    `https://www.bing.com/news/search?q=${encodeURIComponent(searchTerm)}&format=rss${market}`,
    {
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    }
  );
  return parseRssItems(xml, 5);
}

async function queryGoogleNewsRss(searchTerm: string, isIndonesian = false): Promise<Array<PluginSampleResult & { publisherDomain?: string }>> {
  const locale = isIndonesian ? 'hl=id&gl=ID&ceid=ID:id' : 'hl=en-US&gl=US&ceid=US:en';
  const xml = await fetchTextSafe(
    `https://news.google.com/rss/search?q=${encodeURIComponent(searchTerm)}&${locale}`,
    {
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    }
  );
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: Array<PluginSampleResult & { publisherDomain?: string }> = [];
  $('item').each((_, el) => {
    if (items.length >= 5) return false;
    const rawTitle = decodeHtmlEntities($(el).find('title').first().text() || '');
    const sourceUrl = ($(el).find('source').attr('url') || '').trim();
    const link = ($(el).find('link').first().text() || '').trim();
    const sourceName = decodeHtmlEntities($(el).find('source').first().text() || '');
    const pubDate = ($(el).find('pubDate').first().text() || '').trim();
    const targetUrl = /^https?:\/\//i.test(link) ? link : sourceUrl;
    if (rawTitle && /^https?:\/\//i.test(targetUrl)) {
      items.push({
        title: rawTitle.slice(0, 160),
        url: targetUrl,
        snippet: [sourceName, pubDate].filter(Boolean).join(' · ') || rawTitle,
        publisherDomain: sourceUrl ? extractDomain(sourceUrl) : undefined,
      });
    }
  });
  return items;
}

async function queryHnAlgoliaLive(searchTerm: string): Promise<PluginSampleResult[]> {
  const data = (await fetchJsonSafe(
    `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(searchTerm)}&hitsPerPage=4`
  )) as {
    hits?: Array<{ title?: string; url?: string; story_url?: string; objectID?: string; points?: number; num_comments?: number }>;
  };
  return (data.hits || [])
    .filter((h) => h.title && (h.url || h.story_url || h.objectID))
    .map((h) => ({
      title: h.title!,
      url: h.url || h.story_url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      snippet: `Hacker News discussion · ${h.points ?? 0} points · ${h.num_comments ?? 0} comments`,
    }));
}

async function queryStackOverflowLive(searchTerm: string): Promise<PluginSampleResult[]> {
  const data = (await fetchJsonSafe(
    `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(searchTerm)}&site=stackoverflow&pagesize=4`
  )) as {
    items?: Array<{ title?: string; link?: string; score?: number; answer_count?: number; tags?: string[] }>;
  };
  return (data.items || [])
    .filter((it) => it.title && it.link)
    .map((it) => ({
      title: decodeHtmlEntities(it.title!),
      url: it.link!,
      snippet: `Stack Overflow · ${it.answer_count ?? 0} answers · score ${it.score ?? 0}${
        it.tags?.length ? ` · ${it.tags.slice(0, 3).join(', ')}` : ''
      }`,
    }));
}

async function scrapeDdgHtml(searchTerm: string): Promise<PluginSampleResult[]> {
  const found: PluginSampleResult[] = [];
  const html = await fetchTextSafe(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchTerm)}`, {
    'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
  });
  const blockRegex =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>(?:[\s\S]*?<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>)?/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(html)) !== null && found.length < 6) {
    const targetUrl = extractDdgTargetUrl(decodeHtmlEntities(match[1]));
    const title = decodeHtmlEntities(match[2]);
    const snippet = decodeHtmlEntities(match[3] || '');
    if (targetUrl && title) {
      found.push({ title, url: targetUrl, snippet: snippet || targetUrl });
    }
  }
  return found;
}

export async function queryWebLive(q: string): Promise<PluginSampleResult[]> {
  const term = q.trim() || 'latest technology news';
  const distilled = extractCoreSearchKeywords(term);
  const effectiveQuery = distilled || term;
  const isIndonesian = /\b(yang|untuk|apa|bagaimana|kenapa|terbaru|hari ini|harga|berita|indonesia|cara|perkembangan|misi)\b/i.test(term);
  const isTechQuery = /\b(github|repo|repository|library|framework|sdk|scraper|script|npm|open.?source|code|nextjs|react|three\.?js|python|node|typescript|javascript|rust|golang|docker|kubernetes|api|sql|css|html|bug|error|ai|llm)\b/i.test(
    term
  );
  const isNewsQuery = /\b(berita|news|terbaru|terkini|latest|update|2025|2026|hari ini|sekarang|rilis|release|launch|perkembangan)\b/i.test(
    term
  );

  const results: PluginSampleResult[] = [];
  const seenUrls = new Set<string>();
  const domainCounts = new Map<string, number>();

  const pushUnique = (item: PluginSampleResult & { publisherDomain?: string }) => {
    if (!item.url || seenUrls.has(item.url) || !/^https?:\/\//i.test(item.url)) return;
    const dom = item.publisherDomain || extractDomain(item.url);
    const currentCount = domainCounts.get(dom) || 0;
    if (currentCount >= 2) return;
    seenUrls.add(item.url);
    domainCounts.set(dom, currentCount + 1);
    results.push({ title: item.title, url: item.url, snippet: item.snippet });
  };

  // 1. Primary whole-web search in parallel: Bing Web RSS + Google News RSS + Bing News RSS + DDG HTML + Tech verticals
  const primarySettled = await Promise.allSettled([
    queryBingWebRss(effectiveQuery, isIndonesian),
    queryGoogleNewsRss(effectiveQuery, isIndonesian),
    isNewsQuery ? queryBingNewsRss(effectiveQuery, isIndonesian) : Promise.resolve([]),
    scrapeDdgHtml(effectiveQuery),
    isTechQuery ? queryHnAlgoliaLive(effectiveQuery) : Promise.resolve([]),
    isTechQuery ? queryStackOverflowLive(effectiveQuery) : Promise.resolve([]),
    isTechQuery ? queryCodeLive(effectiveQuery) : Promise.resolve([]),
  ]);

  for (const res of primarySettled) {
    if (res.status === 'fulfilled') {
      for (const item of res.value) {
        pushUnique(item);
      }
    }
  }

  // 2. If still sparse, try tight 3-word core across Bing Web + News RSS
  if (results.length < 4) {
    const words3 = effectiveQuery.split(' ').filter(Boolean).slice(0, 3).join(' ');
    const retryQuery = words3 && words3.toLowerCase() !== effectiveQuery.toLowerCase() ? words3 : term;
    const secondarySettled = await Promise.allSettled([
      queryBingWebRss(retryQuery, isIndonesian),
      queryBingNewsRss(retryQuery, isIndonesian),
      queryGoogleNewsRss(retryQuery, isIndonesian),
    ]);
    for (const res of secondarySettled) {
      if (res.status === 'fulfilled') {
        for (const item of res.value) pushUnique(item);
      }
    }
  }

  // 3. DuckDuckGo Instant Answer API fallback
  if (results.length < 3) {
    try {
      const ddg = (await fetchJsonSafe(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(effectiveQuery)}&format=json&no_html=1&skip_disambig=1`
      )) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ FirstURL?: string; Text?: string }>;
      };
      if (ddg.AbstractURL && ddg.Heading) {
        pushUnique({
          title: ddg.Heading,
          url: ddg.AbstractURL,
          snippet: ddg.AbstractText || ddg.AbstractURL,
        });
      }
      for (const topic of ddg.RelatedTopics || []) {
        if (topic.FirstURL && topic.Text) {
          pushUnique({
            title: topic.Text.split(' - ')[0].slice(0, 120),
            url: topic.FirstURL,
            snippet: topic.Text.slice(0, 200),
          });
        }
        if (results.length >= 6) break;
      }
    } catch {
      // ignore DDG JSON error
    }
  }

  // 4. Wikipedia ONLY when user explicitly mentions Wikipedia / encyclopedia
  if (/\b(wikipedia|ensiklopedia|encyclopedia)\b/i.test(term)) {
    try {
      const [enWiki, idWiki] = await Promise.allSettled([
        queryWikipediaLive(effectiveQuery, 'en'),
        isIndonesian ? queryWikipediaLive(effectiveQuery, 'id') : Promise.resolve([]),
      ]);
      if (enWiki.status === 'fulfilled') {
        for (const w of enWiki.value.slice(0, 2)) pushUnique(w);
      }
      if (idWiki.status === 'fulfilled') {
        for (const w of idWiki.value.slice(0, 1)) pushUnique(w);
      }
    } catch {
      // ignore wikipedia error
    }
  }

  return results.slice(0, 8);
}

async function fetchReadablePageExcerpts(
  items: PluginSampleResult[]
): Promise<Map<string, DeepWebpageResult>> {
  const deepMap = new Map<string, DeepWebpageResult>();
  const targets = items
    .filter(
      (it) =>
        /^https?:\/\//i.test(it.url) &&
        !it.url.includes('news.google.com/rss/articles/') &&
        validateSafeOutboundUrl(it.url).ok
    )
    .slice(0, 4);

  await Promise.all(
    targets.map(async (item) => {
      try {
        const res = await readWebpageDeep(item.url, { allowBrowserFallback: false });
        if (res.ok || res.blockedReason) {
          deepMap.set(item.url, res);
        }
      } catch {
        // gracefully keep original snippet
      }
    })
  );

  return deepMap;
}

async function queryCustomEndpoint(
  endpointUrl: string,
  plainToken: string | undefined,
  q: string
): Promise<PluginSampleResult[]> {
  const validation = validateSafeOutboundUrl(endpointUrl);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const url = new URL(validation.url);
  if (q && !url.searchParams.has('q')) {
    url.searchParams.set('q', q);
  }
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json, text/plain',
  };
  if (plainToken) {
    headers.Authorization = `Bearer ${plainToken}`;
  }
  const resp = await fetch(url.toString(), {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    throw new Error(`Custom endpoint returned HTTP ${resp.status}`);
  }
  const text = await resp.text();
  return [
    {
      title: `Connected: ${url.hostname}`,
      url: validation.url,
      snippet: text.slice(0, 220) || `HTTP ${resp.status} OK`,
    },
  ];
}

export async function runLivePluginQuery(
  pluginId: string,
  query: string,
  storedConfig?: StoredPluginConfig
): Promise<PluginSampleResult[]> {
  if (storedConfig?.customEndpoint) {
    const plainToken = decryptPluginToken(storedConfig.encryptedToken);
    return queryCustomEndpoint(storedConfig.customEndpoint, plainToken, query);
  }

  switch (pluginId) {
    case 'academic':
      return queryAcademicLive(query);
    case 'code':
      return queryCodeLive(query);
    case 'finance':
      return queryFinanceLive(query);
    case 'nejm':
      return queryPubMedLive(query, '"N Engl J Med"');
    case 'bmj':
      return queryPubMedLive(query, '"BMJ"');
    case 'rsc':
      return queryChemistryLive(query);
    case 'web':
    default:
      return queryWebLive(query);
  }
}

export async function testPluginConnection(
  pluginId: string,
  storedConfig?: StoredPluginConfig,
  customTestQuery?: string
): Promise<PluginConnectionState> {
  const def = CONNECTORS.find((c) => c.id === pluginId);
  const name = def?.label || pluginId;
  const endpointLabel = storedConfig?.customEndpoint
    ? `Custom (${new URL(storedConfig.customEndpoint).hostname})`
    : PLUGIN_ENDPOINT_LABELS[pluginId] || 'Live Connector';

  const defaultQuery =
    pluginId === 'finance'
      ? 'bitcoin'
      : pluginId === 'nejm' || pluginId === 'bmj'
      ? 'diabetes therapy'
      : pluginId === 'rsc'
      ? 'graphene catalysis'
      : pluginId === 'code'
      ? 'react typescript'
      : pluginId === 'academic'
      ? 'large language model reasoning'
      : 'artificial intelligence';

  const startedAt = Date.now();
  try {
    const samples = await runLivePluginQuery(
      pluginId,
      customTestQuery?.trim() || defaultQuery,
      storedConfig
    );
    const latencyMs = Date.now() - startedAt;
    return sanitizeWithResults(pluginId, name, endpointLabel, storedConfig, {
      connected: true,
      statusText: `Connected (${samples.length} live results · ${latencyMs}ms)`,
      latencyMs,
      lastTestedAt: new Date().toISOString(),
      sampleResults: samples,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    return sanitizeWithResults(pluginId, name, endpointLabel, storedConfig, {
      connected: false,
      statusText: err instanceof Error ? err.message : 'Connection failed',
      latencyMs,
      lastTestedAt: new Date().toISOString(),
      sampleResults: [],
    });
  }
}

function sanitizeWithResults(
  id: string,
  name: string,
  endpointLabel: string,
  stored: StoredPluginConfig | undefined,
  live: {
    connected: boolean;
    statusText: string;
    latencyMs: number;
    lastTestedAt: string;
    sampleResults: PluginSampleResult[];
  }
): PluginConnectionState {
  const base = sanitizePluginConfigForClient(id, name, endpointLabel, stored);
  return {
    ...base,
    connected: live.connected,
    statusText: live.statusText,
    latencyMs: live.latencyMs,
    lastTestedAt: live.lastTestedAt,
    sampleResults: live.sampleResults,
  };
}

export async function searchWebImagesLive(
  query: string,
  sourceResults: PluginSampleResult[]
): Promise<WebImageItem[]> {
  const sourcePages = sourceResults
    .filter((s) => /^https?:\/\//i.test(s.url) && validateSafeOutboundUrl(s.url).ok)
    .slice(0, 4)
    .map((s) => s.url);

  const primaryImages = await searchInternetImages(query, { limit: 10, sourcePages }).catch(
    () => [] as WebImageItem[]
  );

  const seen = new Set<string>();
  const combined: WebImageItem[] = [];
  for (const img of primaryImages) {
    const cleanUrl = (img.url || '').replace(/&amp;/g, '&').trim();
    if (!cleanUrl || seen.has(cleanUrl)) continue;
    const valid = validateSafeOutboundUrl(cleanUrl);
    if (!valid.ok) continue;
    seen.add(valid.url);
    combined.push({ ...img, url: valid.url });
    if (combined.length >= 10) break;
  }
  return combined;
}

export async function fetchPluginContextForQuery(
  connector: ConnectorId,
  query: string,
  storedConfigs: Record<string, StoredPluginConfig>,
  subQueries: string[] = []
): Promise<{ sources: SourceItem[]; contextText: string; webImages: WebImageItem[] }> {
  const targets = new Set<string>([connector || 'web']);
  for (const [id, cfg] of Object.entries(storedConfigs)) {
    if (cfg.enabled && cfg.customEndpoint) {
      targets.add(id);
    }
  }
  if (!targets.has('web')) {
    targets.add('web');
  }

  const effectiveQuery = subQueries[0]?.trim() || query;
  const secondaryQuery = subQueries[1]?.trim();

  const perPluginResults = await Promise.all(
    Array.from(targets)
      .slice(0, 3)
      .map(async (id) => {
        try {
          const runQ =
            id === 'web' && secondaryQuery && secondaryQuery !== effectiveQuery
              ? Promise.all([
                  runLivePluginQuery('web', effectiveQuery, storedConfigs[id]),
                  runLivePluginQuery('web', secondaryQuery, storedConfigs[id]),
                ]).then(([a, b]) => [...a, ...b])
              : runLivePluginQuery(id, effectiveQuery, storedConfigs[id]);

          const items = await Promise.race([
            runQ,
            new Promise<PluginSampleResult[]>((resolve) =>
              setTimeout(() => resolve([]), PLUGIN_RACE_TIMEOUT_MS)
            ),
          ]);
          return { id, items };
        } catch {
          return { id, items: [] as PluginSampleResult[] };
        }
      })
  );

  const flatChunks: Array<{
    web?: {
      uri?: string;
      title?: string;
      snippet?: string;
      publisher?: string;
      author?: string;
      publishedAt?: string;
      retrievedAt?: string;
      sourceType?: SourceItem['sourceType'];
    };
  }> = [];
  const allSamples: PluginSampleResult[] = [];
  const seenSampleUrls = new Set<string>();
  for (const group of perPluginResults) {
    for (const item of group.items) {
      const key = item.url.replace(/#.*$/, '');
      if (seenSampleUrls.has(key)) continue;
      seenSampleUrls.add(key);
      allSamples.push(item);
    }
  }

  const [deepPages, webImages] = await Promise.all([
    fetchReadablePageExcerpts(allSamples),
    searchWebImagesLive(effectiveQuery, allSamples),
  ]);

  const contextLines: string[] = [];
  for (const group of perPluginResults) {
    for (const item of group.items) {
      if (flatChunks.length >= 10) break;
      const deep = deepPages.get(item.url);
      const rawDeepTitle = (deep?.title || '').trim();
      const isGenericShellTitle =
        !rawDeepTitle ||
        rawDeepTitle.length < 12 ||
        /^(google news|just a moment|access denied|attention required|cloudflare|robot or human)/i.test(
          rawDeepTitle
        );
      flatChunks.push({
        web: {
          uri: item.url,
          title: !isGenericShellTitle ? rawDeepTitle : item.title,
          snippet: item.snippet,
          publisher: deep?.publisher,
          author: deep?.author,
          publishedAt: deep?.publishedAt,
          retrievedAt: deep?.retrievedAt || new Date().toISOString(),
          sourceType: deep?.sourceType || inferSourceTypeFromUrl(item.url, item.title),
        },
      });
      if (contextLines.length < 7) {
        const richExcerpt = deep?.excerpt ? deep.excerpt.slice(0, 450).trim() : '';
        const metaTags = [
          deep?.publisher ? `Publisher: ${deep.publisher}` : '',
          deep?.publishedAt ? `Published: ${deep.publishedAt}` : '',
          deep?.blockedReason ? `Access Notice: ${deep.blockedReason}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        contextLines.push(
          `[${flatChunks.length}] (${group.id}) ${item.title} — ${item.url}${
            metaTags ? `\nMeta: ${metaTags}` : ''
          }\nSnippet: ${item.snippet.slice(0, 220)}${
            richExcerpt ? `\nExcerpt: ${richExcerpt}` : ''
          }`
        );
      }
    }
  }

  const sources = normalizeSources(flatChunks).slice(0, 10);
  const consistency = analyzeSourceConsistency(sources);
  const consistencyHint = consistency.conflictNote
    ? `\n\nSOURCE CONSISTENCY NOTICE: ${consistency.conflictNote}`
    : '';
  let contextText =
    contextLines.length > 0
      ? `LIVE GROUNDED PLUGIN SOURCES (cite using [1], [2], ...):\n${contextLines.join('\n\n')}${consistencyHint}`
      : '';
  if (contextText.length > 3800) {
    contextText = `${contextText.slice(0, 3800)}\n[...additional sources omitted for brevity]`;
  }

  return { sources, contextText, webImages };
}

function parseJsonOrSseFrame(rawText: string): Record<string, unknown> | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    // Parse Server-Sent Events `data: {...}` frames from Streamable HTTP MCP servers
    const lines = trimmed.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.startsWith('data:')) {
        const jsonPart = line.slice(5).trim();
        if (!jsonPart || jsonPart === '[DONE]') continue;
        try {
          return JSON.parse(jsonPart) as Record<string, unknown>;
        } catch {
          // continue checking earlier frames
        }
      }
    }
    return null;
  }
}

export async function probeCustomMcpServer(
  endpointUrl: string,
  plainToken?: string,
  transport: 'http' | 'sse' = 'http'
): Promise<{
  connected: boolean;
  statusText: string;
  latencyMs: number;
  lastTestedAt: string;
  tools: McpToolInfo[];
}> {
  const startedAt = Date.now();
  const validation = validateSafeOutboundUrl(endpointUrl);
  if (!validation.ok) {
    return {
      connected: false,
      statusText: validation.error,
      latencyMs: Date.now() - startedAt,
      lastTestedAt: new Date().toISOString(),
      tools: [],
    };
  }

  const baseHeaders: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json, text/event-stream, text/plain',
    'Content-Type': 'application/json',
  };
  if (plainToken) {
    baseHeaders.Authorization = `Bearer ${plainToken}`;
  }

  try {
    let tools: McpToolInfo[] = [];
    let sessionId: string | null = null;
    let handshakeProtocol = '';

    // 1. Try standard MCP JSON-RPC initialize -> tools/list
    try {
      const initResp = await fetch(validation.url, {
        method: 'POST',
        headers: baseHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'perfelynix-mcp-client', version: '1.0.0' },
          },
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (initResp.ok) {
        sessionId = initResp.headers.get('mcp-session-id');
        const initRaw = await initResp.text();
        const initParsed = parseJsonOrSseFrame(initRaw);
        const initResult = initParsed?.result as
          | { protocolVersion?: string; serverInfo?: { name?: string } }
          | undefined;
        if (initResult) {
          handshakeProtocol = initResult.protocolVersion || 'MCP';
        }

        const listHeaders = { ...baseHeaders };
        if (sessionId) {
          listHeaders['mcp-session-id'] = sessionId;
        }
        const listResp = await fetch(validation.url, {
          method: 'POST',
          headers: listHeaders,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/list',
            params: {},
          }),
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (listResp.ok) {
          const listRaw = await listResp.text();
          const listParsed = parseJsonOrSseFrame(listRaw);
          const rawTools = (listParsed?.result as { tools?: Array<{ name?: string; description?: string }> } | undefined)?.tools;
          if (Array.isArray(rawTools)) {
            tools = rawTools
              .filter((t) => Boolean(t?.name))
              .slice(0, 24)
              .map((t) => ({
                name: String(t.name).slice(0, 64),
                description: typeof t.description === 'string' ? t.description.slice(0, 160) : undefined,
              }));
          }
        }
      }
    } catch {
      // fall back to HTTP GET / SSE endpoint verification below
    }

    const latencyMs = Date.now() - startedAt;
    if (handshakeProtocol || tools.length > 0) {
      return {
        connected: true,
        statusText: `MCP ${handshakeProtocol || 'Connected'} · ${tools.length} tool${tools.length === 1 ? '' : 's'} · ${latencyMs}ms`,
        latencyMs,
        lastTestedAt: new Date().toISOString(),
        tools,
      };
    }

    // 2. Fallback GET verification (useful for REST-style tool manifests or SSE streams)
    const getResp = await fetch(validation.url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: transport === 'sse' ? 'text/event-stream, application/json' : 'application/json, text/plain',
        ...(plainToken ? { Authorization: `Bearer ${plainToken}` } : {}),
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    const getLatency = Date.now() - startedAt;
    if (!getResp.ok) {
      return {
        connected: false,
        statusText: `Endpoint returned HTTP ${getResp.status}`,
        latencyMs: getLatency,
        lastTestedAt: new Date().toISOString(),
        tools: [],
      };
    }

    const bodyText = await getResp.text().catch(() => '');
    const parsedGet = parseJsonOrSseFrame(bodyText);
    const getTools = (parsedGet?.tools as Array<{ name?: string; description?: string }> | undefined);
    if (Array.isArray(getTools)) {
      tools = getTools
        .filter((t) => Boolean(t?.name))
        .slice(0, 24)
        .map((t) => ({
          name: String(t.name).slice(0, 64),
          description: typeof t.description === 'string' ? t.description.slice(0, 160) : undefined,
        }));
    }

    return {
      connected: true,
      statusText: `Connected (${transport.toUpperCase()} HTTP ${getResp.status}) · ${getLatency}ms`,
      latencyMs: getLatency,
      lastTestedAt: new Date().toISOString(),
      tools,
    };
  } catch (err) {
    return {
      connected: false,
      statusText: err instanceof Error ? err.message : 'Connection failed',
      latencyMs: Date.now() - startedAt,
      lastTestedAt: new Date().toISOString(),
      tools: [],
    };
  }
}

export async function fetchCustomMcpContextForQuery(
  query: string,
  servers: StoredCustomMcpServer[]
): Promise<{ contextLines: string[]; serverNames: string[]; sources: SourceItem[] }> {
  const active = servers.filter((s) => s.enabled).slice(0, 3);
  if (active.length === 0) {
    return { contextLines: [], serverNames: [], sources: [] };
  }

  const results = await Promise.all(
    active.map(async (srv) => {
      const check = validateSafeOutboundUrl(srv.endpointUrl);
      if (!check.ok) return null;
      const plainToken = decryptPluginToken(srv.encryptedToken);
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/event-stream, text/plain',
        'Content-Type': 'application/json',
        ...(plainToken ? { Authorization: `Bearer ${plainToken}` } : {}),
      };

      try {
        // Attempt MCP tools/call if the server exposes a search/query tool
        const searchTool =
          srv.tools.find((t) => /search|query|fetch|lookup|find/i.test(t.name)) || srv.tools[0];
        if (searchTool) {
          const callResp = await fetch(check.url, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 3,
              method: 'tools/call',
              params: {
                name: searchTool.name,
                arguments: { query, q: query, input: query },
              },
            }),
            signal: AbortSignal.timeout(4500),
          });
          if (callResp.ok) {
            const raw = await callResp.text();
            const parsed = parseJsonOrSseFrame(raw);
            const snippet = JSON.stringify(parsed?.result ?? raw).slice(0, 360);
            return { srv, snippet };
          }
        }

        const url = new URL(check.url);
        if (!url.searchParams.has('q')) url.searchParams.set('q', query.slice(0, 120));
        const getResp = await fetch(url.toString(), {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(4500),
        });
        if (!getResp.ok) return null;
        const snippet = (await getResp.text()).slice(0, 320);
        return { srv, snippet };
      } catch {
        return null;
      }
    })
  );

  const contextLines: string[] = [];
  const serverNames: string[] = [];
  const rawSources: Array<{ web?: { uri?: string; title?: string } }> = [];

  for (const item of results) {
    if (!item || !item.snippet) continue;
    serverNames.push(item.srv.name);
    contextLines.push(
      `[MCP:${item.srv.name}] (${item.srv.endpointUrl})\nResult: ${item.snippet}`
    );
    rawSources.push({
      web: { uri: item.srv.endpointUrl, title: `MCP · ${item.srv.name}` },
    });
  }

  return {
    contextLines,
    serverNames,
    sources: normalizeSources(rawSources),
  };
}
