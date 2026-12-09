import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Headphones,
  Image as ImageIcon,
  Maximize2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Video as VideoIcon,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { buildSafeYoutubeEmbedUrl } from '../lib/perplexity-utils';
import { sanitizeRichUrl } from '../lib/response-protocol';
import type {
  GalleryLayoutVariant,
  RichAudioBlock,
  RichGalleryBlock,
  RichLinkPreviewBlock,
  RichVideoBlock,
  RichWebsiteCollectionBlock,
  WebImageItem,
} from '../types/perplexity';

export async function copyWebImageToClipboard(url: string): Promise<'image' | 'url'> {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const resp = await fetch(url, { mode: 'cors' });
      if (resp.ok) {
        const blob = await resp.blob();
        if (blob.type === 'image/png') {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          return 'image';
        }
        const bmp = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bmp, 0, 0);
          const pngBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), 'image/png')
          );
          if (pngBlob) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
            return 'image';
          }
        }
      }
    }
  } catch {
    // Fallback cleanly to URL clipboard copy when cross-origin headers forbid canvas read
  }
  await navigator.clipboard?.writeText(url).catch(() => {});
  return 'url';
}

export function SafeExternalImage({
  src,
  alt,
  sourceUrl,
  attribution,
  className = 'w-full h-full object-cover',
  fallbackClassName = 'w-full h-full min-h-[120px]',
  onOpenLightbox,
  onBroken,
}: {
  src?: string;
  alt: string;
  sourceUrl?: string;
  attribution?: string;
  className?: string;
  fallbackClassName?: string;
  onOpenLightbox?: () => void;
  onBroken?: () => void;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${fallbackClassName} flex flex-col items-center justify-center gap-1.5 bg-[var(--pplx-surface-soft)] px-3 py-4 text-center text-[var(--pplx-ink-muted)]`}
      >
        <ImageIcon className="w-5 h-5 opacity-60" />
        <span className="text-[11.5px] leading-snug line-clamp-2 max-w-[200px]">
          {alt || 'Gambar tidak dapat dimuat'}
        </span>
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--pplx-accent)] hover:underline"
          >
            <span>Buka sumber</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onClick={onOpenLightbox}
      onError={() => {
        setFailed(true);
        onBroken?.();
      }}
      title={attribution ? `${alt} — ${attribution}` : alt}
      className={`${className} ${onOpenLightbox ? 'cursor-zoom-in' : ''}`}
    />
  );
}

export function ImageLightboxModal({
  src,
  title,
  sourceUrl,
  attribution,
  onClose,
}: {
  src: string | null;
  title?: string;
  sourceUrl?: string;
  attribution?: string;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    setZoom(1);
    if (!src) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, onClose]);

  if (!src) return null;
  const safeSrc = sanitizeRichUrl(src);
  if (!safeSrc) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Pratinjau Gambar'}
    >
      <div
        className="relative max-w-4xl w-full rounded-2xl bg-[var(--pplx-surface)] border border-[var(--pplx-border)] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--pplx-border)]">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--pplx-ink)] truncate">
              {title || 'Visual'}
            </div>
            {attribution && (
              <div className="text-[11px] text-[var(--pplx-ink-muted)] truncate">{attribution}</div>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              aria-label="Perkecil pratinjau"
              className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-pplx-mono tabular-nums text-[var(--pplx-ink-muted)] w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              aria-label="Perbesar pratinjau"
              className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {sourceUrl && sanitizeRichUrl(sourceUrl) && (
              <a
                href={sanitizeRichUrl(sourceUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[12px] text-[var(--pplx-accent)] hover:underline px-1.5"
              >
                <span>Sumber</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <a
              href={safeSrc}
              download="lynix-visual.png"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--pplx-border)] text-[12px] hover:bg-[var(--pplx-surface-soft)]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau"
              className="p-1.5 rounded-lg hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="bg-black flex items-center justify-center max-h-[78vh] overflow-auto p-3">
          <img
            src={safeSrc}
            alt={title || 'Preview'}
            referrerPolicy="no-referrer"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
            className="max-w-full max-h-[72vh] object-contain transition-transform duration-150"
          />
        </div>
      </div>
    </div>
  );
}

export function GalleryBlockRenderer({
  block,
  onAttachWebImage,
  onNotify,
}: {
  block: RichGalleryBlock;
  onAttachWebImage?: (img: WebImageItem) => void;
  onNotify?: (title: string, detail?: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
}) {
  const [selected, setSelected] = useState<{
    url: string;
    title: string;
    sourceUrl: string;
    attribution?: string;
  } | null>(null);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [carouselIdx, setCarouselIdx] = useState(0);
  const [splitPct, setSplitPct] = useState(50);

  const visibleItems = block.items.filter((it) => !broken[it.url]);
  const hasEditorialCaptions = visibleItems.some(
    (it) => Boolean(it.caption && it.caption.trim().length > 10)
  );
  const defaultLayout: GalleryLayoutVariant =
    block.layout || (hasEditorialCaptions ? 'list' : 'grid');
  const [layoutMode, setLayoutMode] = useState<GalleryLayoutVariant>(defaultLayout);

  const beforeUrl = block.beforeImageUrl || visibleItems[0]?.url;
  const afterUrl = block.afterImageUrl || visibleItems[1]?.url;
  const canBeforeAfter = Boolean(beforeUrl && afterUrl);

  if (visibleItems.length === 0 && !canBeforeAfter) {
    return (
      <div
        data-rich-block="image_gallery"
        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] px-4 py-3 text-[12.5px] text-[var(--pplx-ink-secondary)] flex items-center gap-2"
      >
        <ImageIcon className="w-4 h-4 text-[var(--pplx-ink-muted)] shrink-0" />
        <span>
          Tidak ada foto web yang lolos verifikasi untuk “{block.query || block.title || 'pencarian visual'}”.
        </span>
      </div>
    );
  }

  const handleCopyPhoto = async (img: { url: string; title: string }) => {
    const mode = await copyWebImageToClipboard(img.url);
    setCopiedUrl(img.url);
    window.setTimeout(() => setCopiedUrl(null), 1600);
    onNotify?.(
      mode === 'image' ? 'Foto disalin ke clipboard' : 'URL foto disalin',
      `${img.title} — tempel di kotak pesan untuk analisis.`,
      'success'
    );
  };

  const renderCardActions = (img: RichGalleryBlock['items'][number], compact = false) => (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      <a
        href={img.sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-accent)] truncate max-w-[160px]"
      >
        <span className="truncate">{img.attribution || img.domain}</span>
        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
      </a>
      <button
        type="button"
        onClick={() => void handleCopyPhoto(img)}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium text-[var(--pplx-ink)] cursor-pointer"
      >
        {copiedUrl === img.url ? (
          <Check className="w-3 h-3 text-[var(--pplx-accent)]" />
        ) : (
          <Copy className="w-3 h-3" />
        )}
        <span>{copiedUrl === img.url ? 'Disalin' : compact ? 'Salin' : 'Salin Foto'}</span>
      </button>
      {onAttachWebImage && (
        <button
          type="button"
          onClick={() =>
            onAttachWebImage({
              url: img.url,
              title: img.title,
              sourceUrl: img.sourceUrl,
              domain: img.domain,
            })
          }
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] hover:opacity-90 text-[11px] font-medium cursor-pointer"
        >
          <Sparkles className="w-3 h-3" />
          <span>Analisis</span>
        </button>
      )}
    </div>
  );

  const availableLayouts: Array<{ id: GalleryLayoutVariant; label: string }> = [
    { id: 'list', label: 'Daftar' },
    { id: 'grid', label: 'Grid' },
    { id: 'masonry', label: 'Masonry' },
    { id: 'carousel', label: 'Karusel' },
    ...(canBeforeAfter ? [{ id: 'before_after' as const, label: 'Bandingkan' }] : []),
  ];

  const activeCarouselItem = visibleItems[Math.min(carouselIdx, Math.max(0, visibleItems.length - 1))];

  return (
    <div
      data-rich-block="image_gallery"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--pplx-ink)] min-w-0">
          <ImageIcon className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span className="truncate">{block.title || `Visual Web: ${block.query || ''}`}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div className="inline-flex items-center rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-0.5">
            {availableLayouts.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLayoutMode(opt.id)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  layoutMode === opt.id
                    ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                    : 'text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-pplx-mono tabular-nums text-[var(--pplx-ink-muted)]">
            {visibleItems.length} foto
          </span>
        </div>
      </div>

      {layoutMode === 'before_after' && canBeforeAfter && beforeUrl && afterUrl ? (
        <div className="p-3.5 space-y-2.5">
          <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-[var(--pplx-border)] bg-black/5 select-none">
            <img
              src={afterUrl}
              alt={block.afterLabel || 'Sesudah'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
            >
              <img
                src={beforeUrl}
                alt={block.beforeLabel || 'Sebelum'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div
              className="absolute inset-y-0 w-0.5 bg-white shadow"
              style={{ left: `${splitPct}%` }}
            >
              <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-[var(--pplx-surface)] border border-[var(--pplx-border-strong)] shadow flex items-center justify-center text-[var(--pplx-ink)]">
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/65 text-white text-[11px] font-medium">
              {block.beforeLabel || 'Sebelum'}
            </div>
            <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-black/65 text-white text-[11px] font-medium">
              {block.afterLabel || 'Sesudah'}
            </div>
          </div>
          <input
            type="range"
            min={5}
            max={95}
            value={splitPct}
            aria-label="Geser perbandingan sebelum dan sesudah"
            onChange={(e) => setSplitPct(Number(e.target.value))}
            className="w-full accent-[var(--pplx-accent)] cursor-pointer"
          />
        </div>
      ) : layoutMode === 'carousel' && activeCarouselItem ? (
        <div className="p-3.5 space-y-2.5">
          <div className="relative rounded-xl overflow-hidden border border-[var(--pplx-border)] bg-black/5 aspect-video">
            <SafeExternalImage
              src={activeCarouselItem.url}
              alt={activeCarouselItem.title}
              sourceUrl={activeCarouselItem.sourceUrl}
              attribution={activeCarouselItem.attribution}
              onBroken={() => setBroken((p) => ({ ...p, [activeCarouselItem.url]: true }))}
              onOpenLightbox={() => setSelected(activeCarouselItem)}
            />
            {visibleItems.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Foto sebelumnya"
                  onClick={() =>
                    setCarouselIdx((i) => (i - 1 + visibleItems.length) % visibleItems.length)
                  }
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Foto berikutnya"
                  onClick={() => setCarouselIdx((i) => (i + 1) % visibleItems.length)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              aria-label="Perbesar foto"
              onClick={() => setSelected(activeCarouselItem)}
              className="absolute bottom-2.5 right-2.5 p-1.5 rounded-lg bg-black/60 hover:bg-black/80 text-white cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--pplx-ink)] truncate">
                {activeCarouselItem.title}
              </div>
              {activeCarouselItem.caption && (
                <div className="text-[12px] text-[var(--pplx-ink-secondary)]">
                  {activeCarouselItem.caption}
                </div>
              )}
              {renderCardActions(activeCarouselItem)}
            </div>
            <span className="text-[11px] font-pplx-mono tabular-nums text-[var(--pplx-ink-muted)] shrink-0">
              {carouselIdx + 1} / {visibleItems.length}
            </span>
          </div>
        </div>
      ) : layoutMode === 'masonry' ? (
        <div className="p-3 columns-1 sm:columns-2 md:columns-3 gap-2.5 space-y-2.5">
          {visibleItems.map((img) => (
            <div
              key={img.url}
              className="break-inside-avoid rounded-lg overflow-hidden border border-[var(--pplx-border)] bg-[var(--pplx-bg)]"
            >
              <button
                type="button"
                onClick={() => setSelected(img)}
                aria-label={`Perbesar ${img.title}`}
                className="block w-full bg-black/5 overflow-hidden cursor-zoom-in"
              >
                <SafeExternalImage
                  src={img.url}
                  alt={img.title}
                  sourceUrl={img.sourceUrl}
                  attribution={img.attribution}
                  className="w-full h-auto object-cover"
                  onBroken={() => setBroken((p) => ({ ...p, [img.url]: true }))}
                />
              </button>
              <div className="px-2.5 py-2 space-y-0.5">
                <div className="text-[12px] font-medium text-[var(--pplx-ink)] line-clamp-2">
                  {img.title}
                </div>
                {img.caption && (
                  <p className="text-[11.5px] text-[var(--pplx-ink-secondary)] line-clamp-2">
                    {img.caption}
                  </p>
                )}
                {renderCardActions(img, true)}
              </div>
            </div>
          ))}
        </div>
      ) : layoutMode === 'list' ? (
        <div className="divide-y divide-[var(--pplx-border)] px-3.5">
          {visibleItems.map((img, idx) => (
            <div key={img.url} className="py-3.5 flex items-start gap-3.5">
              <button
                type="button"
                onClick={() => setSelected(img)}
                aria-label={`Perbesar ${img.title}`}
                className="w-24 h-24 sm:w-28 sm:h-24 shrink-0 rounded-xl overflow-hidden border border-[var(--pplx-border)] bg-black/5 cursor-zoom-in group"
              >
                <SafeExternalImage
                  src={img.url}
                  alt={img.title}
                  sourceUrl={img.sourceUrl}
                  attribution={img.attribution}
                  className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-200"
                  onBroken={() => setBroken((p) => ({ ...p, [img.url]: true }))}
                />
              </button>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)] leading-snug">
                  {img.title || `Gambar ${idx + 1}`}
                </div>
                {img.caption && (
                  <p className="text-[12.5px] leading-relaxed text-[var(--pplx-ink-secondary)]">
                    {img.caption}
                  </p>
                )}
                {renderCardActions(img)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {visibleItems.map((img) => (
            <div
              key={img.url}
              className="group rounded-lg overflow-hidden border border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex flex-col"
            >
              <button
                type="button"
                onClick={() => setSelected(img)}
                className="aspect-video bg-black/5 overflow-hidden cursor-zoom-in text-left"
                aria-label={`Perbesar ${img.title}`}
              >
                <SafeExternalImage
                  src={img.url}
                  alt={img.title}
                  sourceUrl={img.sourceUrl}
                  attribution={img.attribution}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                  onBroken={() => setBroken((p) => ({ ...p, [img.url]: true }))}
                />
              </button>
              <div className="px-2 py-1.5 space-y-1">
                <a
                  href={img.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block hover:text-[var(--pplx-accent)] transition-colors"
                >
                  <div className="text-[11.5px] font-medium text-[var(--pplx-ink)] truncate">
                    {img.title}
                  </div>
                </a>
                {renderCardActions(img, true)}
              </div>
            </div>
          ))}
        </div>
      )}

      <ImageLightboxModal
        src={selected?.url || null}
        title={selected?.title}
        sourceUrl={selected?.sourceUrl}
        attribution={selected?.attribution}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}

export function VideoBlockRenderer({ block }: { block: RichVideoBlock }) {
  const [embedActive, setEmbedActive] = useState(false);
  const safeWatchUrl = sanitizeRichUrl(block.url);
  const derivedEmbed =
    block.embedUrl || (safeWatchUrl ? buildSafeYoutubeEmbedUrl(safeWatchUrl) : undefined);
  const isDirectVideoFile = Boolean(
    safeWatchUrl && /\.(?:mp4|webm|mov)(?:\?|$)/i.test(safeWatchUrl)
  );
  const safeThumb = sanitizeRichUrl(block.thumbnailUrl);

  return (
    <div
      data-rich-block="video"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--pplx-ink)] min-w-0">
          <VideoIcon className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span className="truncate">{block.title}</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] shrink-0">
          {block.channel && <span className="truncate max-w-[140px]">{block.channel}</span>}
          {block.duration && <span>· {block.duration}</span>}
        </div>
      </div>

      {isDirectVideoFile && safeWatchUrl ? (
        <div className="bg-black">
          <video
            src={safeWatchUrl}
            poster={safeThumb}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[380px]"
          />
        </div>
      ) : embedActive && derivedEmbed ? (
        <div className="aspect-video w-full bg-black">
          <iframe
            src={`${derivedEmbed}?rel=0&autoplay=1`}
            title={block.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>
      ) : (
        <div className="p-3.5 flex flex-col sm:flex-row gap-3.5 items-start">
          <div className="relative w-full sm:w-56 aspect-video rounded-lg overflow-hidden border border-[var(--pplx-border)] bg-black/10 shrink-0">
            <SafeExternalImage
              src={safeThumb}
              alt={block.title}
              sourceUrl={safeWatchUrl}
              className="w-full h-full object-cover"
            />
            {derivedEmbed && (
              <button
                type="button"
                onClick={() => setEmbedActive(true)}
                aria-label={`Putar video ${block.title}`}
                className="absolute inset-0 flex items-center justify-center bg-black/35 hover:bg-black/45 transition-colors cursor-pointer"
              >
                <span className="w-11 h-11 rounded-full bg-[var(--pplx-surface)] text-[var(--pplx-ink)] shadow-lg flex items-center justify-center">
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                </span>
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="text-[14px] font-semibold text-[var(--pplx-ink)] leading-snug">
              {block.title}
            </div>
            {(block.channel || block.sourceDomain || block.duration) && (
              <div className="text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                {[block.channel, block.sourceDomain, block.duration].filter(Boolean).join(' · ')}
              </div>
            )}
            {block.description && (
              <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] leading-relaxed line-clamp-3">
                {block.description}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {derivedEmbed && (
                <button
                  type="button"
                  onClick={() => setEmbedActive(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[11.5px] font-medium cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>Putar di Sini</span>
                </button>
              )}
              {safeWatchUrl && (
                <a
                  href={safeWatchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium text-[var(--pplx-ink)]"
                >
                  <span>Tonton di Sumber</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AudioBlockRenderer({ block }: { block: RichAudioBlock }) {
  const [showTranscript, setShowTranscript] = useState(false);
  const safeAudioUrl = sanitizeRichUrl(block.audioUrl);
  const safeSourceUrl = sanitizeRichUrl(block.sourceUrl);
  const safeCover = sanitizeRichUrl(block.coverImageUrl);

  return (
    <div
      data-rich-block="audio"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="p-3.5 flex items-start gap-3">
        {safeCover ? (
          <div className="w-14 h-14 rounded-lg overflow-hidden border border-[var(--pplx-border)] shrink-0">
            <SafeExternalImage src={safeCover} alt={block.title} />
          </div>
        ) : (
          <div className="w-12 h-12 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface-soft)] flex items-center justify-center text-[var(--pplx-accent)] shrink-0">
            <Headphones className="w-5 h-5" />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-[14px] font-semibold text-[var(--pplx-ink)] truncate">
            {block.title}
          </div>
          {(block.artist || block.duration) && (
            <div className="text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">
              {[block.artist, block.duration].filter(Boolean).join(' · ')}
            </div>
          )}
          {block.description && (
            <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] leading-relaxed">
              {block.description}
            </p>
          )}
        </div>
        {safeSourceUrl && (
          <a
            href={safeSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] text-[11px] font-medium text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] shrink-0"
          >
            <span>Sumber</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      {safeAudioUrl && (
        <div className="px-3.5 pb-3">
          <audio src={safeAudioUrl} controls preload="metadata" className="w-full h-9" />
        </div>
      )}

      {block.transcript && (
        <div className="border-t border-[var(--pplx-border)]">
          <button
            type="button"
            aria-expanded={showTranscript}
            onClick={() => setShowTranscript((v) => !v)}
            className="w-full flex items-center justify-between px-3.5 py-2 text-[12px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]/60 cursor-pointer"
          >
            <span>Transkrip Audio</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showTranscript ? 'rotate-180' : ''}`}
            />
          </button>
          {showTranscript && (
            <div className="px-3.5 pb-3 text-[12.5px] leading-relaxed text-[var(--pplx-ink-secondary)] whitespace-pre-wrap max-h-56 overflow-y-auto">
              {block.transcript}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function LinkPreviewRenderer({ block }: { block: RichLinkPreviewBlock }) {
  const safeUrl = sanitizeRichUrl(block.url);
  if (!safeUrl) return null;
  const safeImage = sanitizeRichUrl(block.imageUrl);
  const safeFavicon = sanitizeRichUrl(block.faviconUrl);

  return (
    <a
      data-rich-block="link_preview"
      href={safeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="group block rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:border-[var(--pplx-border-strong)] transition-colors overflow-hidden"
    >
      <div className="flex flex-col sm:flex-row">
        <div className="p-3.5 flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center gap-2 text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">
            {safeFavicon ? (
              <img
                src={safeFavicon}
                alt=""
                referrerPolicy="no-referrer"
                className="w-3.5 h-3.5 rounded-sm shrink-0"
              />
            ) : (
              <Globe className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">
              {[block.publisher || block.domain, block.publishedAt].filter(Boolean).join(' · ')}
            </span>
            <ExternalLink className="w-3 h-3 ml-auto shrink-0 opacity-60 group-hover:opacity-100 text-[var(--pplx-accent)]" />
          </div>
          <div className="text-[14.5px] font-semibold text-[var(--pplx-ink)] group-hover:text-[var(--pplx-accent)] transition-colors line-clamp-2 leading-snug">
            {block.title}
          </div>
          {block.description && (
            <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] line-clamp-2 leading-relaxed">
              {block.description}
            </p>
          )}
        </div>
        {safeImage && (
          <div className="sm:w-40 h-28 sm:h-auto shrink-0 border-t sm:border-t-0 sm:border-l border-[var(--pplx-border)] bg-black/5 overflow-hidden">
            <SafeExternalImage
              src={safeImage}
              alt={block.title}
              sourceUrl={safeUrl}
              className="w-full h-full object-cover"
            />
          </div>
        )}
      </div>
    </a>
  );
}

export function WebsiteCollectionRenderer({ block }: { block: RichWebsiteCollectionBlock }) {
  return (
    <div
      data-rich-block="website_collection"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--pplx-ink)]">
          <Globe className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span>{block.title}</span>
        </div>
        {block.subtitle && (
          <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5">{block.subtitle}</p>
        )}
      </div>
      <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {block.items.map((item, idx) => {
          const safeUrl = sanitizeRichUrl(item.url);
          if (!safeUrl) return null;
          const safeFav = sanitizeRichUrl(item.faviconUrl);
          return (
            <a
              key={`${safeUrl}-${idx}`}
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:border-[var(--pplx-border-strong)] p-3 transition-colors flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                {safeFav ? (
                  <img
                    src={safeFav}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-3.5 h-3.5 rounded-sm shrink-0"
                  />
                ) : (
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {[item.domain, item.category].filter(Boolean).join(' · ')}
                </span>
                <ExternalLink className="w-3 h-3 ml-auto shrink-0 opacity-50 group-hover:opacity-100 text-[var(--pplx-accent)]" />
              </div>
              <div className="text-[13px] font-semibold text-[var(--pplx-ink)] group-hover:text-[var(--pplx-accent)] line-clamp-1">
                {item.title}
              </div>
              {item.description && (
                <p className="text-[12px] text-[var(--pplx-ink-secondary)] line-clamp-2 leading-snug">
                  {item.description}
                </p>
              )}
            </a>
          );
        })}
      </div>
    </div>
  );
}
