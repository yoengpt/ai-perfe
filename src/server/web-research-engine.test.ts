import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { deflateSync } from 'node:zlib';
import {
  TtlCache,
  analyzeSourceConsistency,
  checkEndpointRateLimit,
  extractStructuredWebpageFromHtml,
  extractTextFromPdfBuffer,
  inferSourceTypeFromUrl,
  readWebpageDeep,
  safeFetchWithRedirectCheck,
  withInflightDedup,
} from './web-research-engine';

test('TtlCache, withInflightDedup, and checkEndpointRateLimit enforce bounds cleanly', async () => {
  const cache = new TtlCache<string>(2);
  cache.set('k1', 'v1', 5000);
  cache.set('k2', 'v2', 5000);
  assert.equal(cache.get('k1'), 'v1');

  // Exceeding maxEntries evicts oldest key (k1)
  cache.set('k3', 'v3', 5000);
  assert.equal(cache.get('k1'), undefined);
  assert.equal(cache.get('k2'), 'v2');
  assert.equal(cache.get('k3'), 'v3');

  let calls = 0;
  const runOnce = () =>
    withInflightDedup('dedup-test-key', async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return 42;
    });
  const [a, b] = await Promise.all([runOnce(), runOnce()]);
  assert.equal(a, 42);
  assert.equal(b, 42);
  assert.equal(calls, 1);

  const client = `rate-test-${Date.now()}`;
  const r1 = checkEndpointRateLimit(client, 2, 60_000);
  const r2 = checkEndpointRateLimit(client, 2, 60_000);
  const r3 = checkEndpointRateLimit(client, 2, 60_000);
  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);
  assert.ok(r3.retryAfterSec >= 1);
});

test('extractStructuredWebpageFromHtml parses metadata, headings, tables, links, videos, and paywalls', () => {
  const html = `<!doctype html>
  <html>
    <head>
      <title>Ignored Raw Title</title>
      <meta property="og:title" content="Deep Research Architecture 2026" />
      <meta property="og:description" content="Comprehensive breakdown of retrieval pipelines." />
      <meta property="og:site_name" content="Engineering Journal" />
      <meta name="author" content="Ada Lovelace" />
      <meta property="article:published_time" content="2026-04-10" />
      <meta property="og:image" content="https://cdn.example.org/hero.jpg" />
    </head>
    <body>
      <nav><a href="/home">Nav Home</a></nav>
      <main>
        <article>
          <h1>Deep Research Architecture</h1>
          <h2>Pipeline Overview</h2>
          <p>Modern retrieval systems combine multi-query web discovery with deterministic structured extraction across documents and tables.</p>
          <p>For further context, review <a href="https://arxiv.org/abs/2501.00001">Primary Paper</a> and benchmark summaries.</p>
          <table>
            <caption>Latency Comparison</caption>
            <thead><tr><th>Stage</th><th>Time (ms)</th></tr></thead>
            <tbody><tr><td>Fetch</td><td>180</td></tr></tbody>
          </table>
          <iframe title="Architecture Talk" src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
        </article>
      </main>
    </body>
  </html>`;

  const parsed = extractStructuredWebpageFromHtml(html, 'https://journal.example.org/docs/pipeline');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.title, 'Deep Research Architecture 2026');
  assert.equal(parsed.publisher, 'Engineering Journal');
  assert.equal(parsed.author, 'Ada Lovelace');
  assert.equal(parsed.publishedAt, '2026-04-10');
  assert.equal(parsed.ogImage, 'https://cdn.example.org/hero.jpg');
  assert.equal(parsed.sourceType, 'docs');
  assert.ok(parsed.headings.some((h) => h.level === 2 && h.text === 'Pipeline Overview'));
  assert.equal(parsed.tables.length, 1);
  assert.deepEqual(parsed.tables[0].headers, ['Stage', 'Time (ms)']);
  assert.deepEqual(parsed.tables[0].rows[0], ['Fetch', '180']);
  assert.equal(parsed.links.length, 1);
  assert.equal(parsed.links[0].url, 'https://arxiv.org/abs/2501.00001');
  assert.equal(parsed.videos.length, 1);
  assert.equal(parsed.videos[0].embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');

  const paywallHtml = `<html><head><title>Exclusive Report</title></head><body><p>Subscribe to continue reading this members-only story.</p></body></html>`;
  const blocked = extractStructuredWebpageFromHtml(paywallHtml, 'https://news.example.org/paid');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.blockedReason?.includes('paywall'));
});

test('extractTextFromPdfBuffer reads both uncompressed and FlateDecode PDF streams', () => {
  const plainPdf = Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Length 42 >>\nstream\nBT (Uncompressed Research Note) Tj ET\nendstream\nendobj\n',
    'latin1'
  );
  assert.ok(extractTextFromPdfBuffer(plainPdf).includes('Uncompressed Research Note'));

  const compressedContent = deflateSync(Buffer.from('BT [(Compressed Flate ) 10 (Section)] TJ ET', 'latin1'));
  const header = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'latin1');
  const footer = Buffer.from('\nendstream\nendobj\n', 'latin1');
  const flatePdf = Buffer.concat([header, compressedContent, footer]);
  assert.ok(extractTextFromPdfBuffer(flatePdf).includes('Compressed Flate Section'));
});

test('safeFetchWithRedirectCheck and readWebpageDeep block loopback/private targets (SSRF)', async () => {
  const srv = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html><body>Secret localhost metadata</body></html>');
  });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  try {
    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const blockedFetch = await safeFetchWithRedirectCheck(`http://127.0.0.1:${port}/`);
    assert.equal(blockedFetch.ok, false);
    assert.ok(blockedFetch.error.toLowerCase().includes('blocked'));

    const blockedPage = await readWebpageDeep(`http://localhost:${port}/secret`);
    assert.equal(blockedPage.ok, false);
    assert.ok(blockedPage.blockedReason?.toLowerCase().includes('blocked'));
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

test('inferSourceTypeFromUrl and analyzeSourceConsistency detect source types and date conflicts', () => {
  assert.equal(inferSourceTypeFromUrl('https://arxiv.org/pdf/2501.00001.pdf'), 'pdf');
  assert.equal(inferSourceTypeFromUrl('https://arxiv.org/abs/2501.00001'), 'academic');
  assert.equal(inferSourceTypeFromUrl('https://www.reddit.com/r/MachineLearning'), 'community');

  const report = analyzeSourceConsistency([
    {
      id: 1,
      title: '2020 Legacy Report',
      url: 'https://example.org/2020',
      domain: 'example.org',
      faviconUrl: 'https://www.google.com/s2/favicons?domain=example.org&sz=32',
      publishedAt: '2020-05-01',
    },
    {
      id: 2,
      title: '2026 Updated Benchmark',
      url: 'https://example.org/2026',
      domain: 'example.org',
      faviconUrl: 'https://www.google.com/s2/favicons?domain=example.org&sz=32',
      publishedAt: '2026-03-15',
    },
  ]);

  assert.equal(report.outdatedSources.length, 1);
  assert.equal(report.outdatedSources[0].year, 2020);
  assert.ok(report.conflictNote?.includes('2020–2026'));
});
