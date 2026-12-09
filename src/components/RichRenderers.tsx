import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type * as EChartsTypes from 'echarts';
import type { ImageGenerationHandle } from 'img-fx';
import type * as LeafletTypes from 'leaflet';
import type * as ThreeTypes from 'three';
import {
  AlertCircle,
  ArrowUpDown,
  BookmarkPlus,
  Box,
  Check,
  Code2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildDocxBlob,
  buildPdfBlob,
  estimateDocumentWordStats,
  sanitizeDownloadFilename,
  triggerBlobDownload,
} from '../lib/document-export';
import { autoLinkifyBareUrls } from '../lib/perplexity-utils';
import type {
  RichBlock,
  RichCardBlock,
  RichChartBlock,
  RichCodeBlock,
  RichComparisonBlock,
  RichDiagramBlock,
  RichDocumentBlock,
  RichHeadingBlock,
  RichImageBlock,
  RichInteractiveVizBlock,
  RichMapBlock,
  RichTableBlock,
  RichThreeDBlock,
  WebImageItem,
} from '../types/perplexity';
import {
  AudioBlockRenderer,
  GalleryBlockRenderer,
  LinkPreviewRenderer,
  SafeExternalImage,
  VideoBlockRenderer,
  WebsiteCollectionRenderer,
} from './RichMediaBlocks';
import {
  CalloutRenderer,
  CitationBlockRenderer,
  FaqRenderer,
  StatsRenderer,
  StepsRenderer,
  TabsRenderer,
  TimelineRenderer,
} from './RichStructuredBlocks';

type ImgFxModule = typeof import('img-fx');
type MermaidModule = (typeof import('mermaid'))['default'];
type ThreeModule = typeof ThreeTypes;

let mermaidInitialized = false;
function ensureMermaidInit(mermaidApi: MermaidModule) {
  if (mermaidInitialized) return;
  mermaidInitialized = true;
  mermaidApi.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    themeVariables: {
      primaryColor: '#F3F1EA',
      primaryTextColor: '#1F1E1C',
      primaryBorderColor: '#C96442',
      lineColor: '#5F5C55',
      secondaryColor: '#FFFFFF',
      tertiaryColor: '#FAF9F5',
      fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
    },
  });
}

class RichBlockErrorBoundary extends Component<
  { children: React.ReactNode; fallbackTitle?: string },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode; fallbackTitle?: string }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Renderer error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-amber-300/70 bg-amber-50/70 px-4 py-3 text-[12.5px] text-amber-900 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            {this.props.fallbackTitle || 'Komponen visual gagal dirender'}: {this.state.message}
          </span>
        </div>
      );
    }
    return this.props.children;
  }
}

function downloadBlob(filename: string, content: BlobPart, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Shared img-fx WebGL shader reveal card used by both ImageRenderer & ThreadView media cards.
 */
function detectWebGlSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Shared img-fx WebGL shader reveal card with safe reduced-motion & non-WebGL fallback.
 */
export function ImgFxRevealSurface({
  src,
  alt,
  isGenerating = false,
  isError = false,
  errorMessage,
  aspect = 16 / 9,
  onRetry,
  onOpenLightbox,
}: {
  src?: string | null;
  alt: string;
  isGenerating?: boolean;
  isError?: boolean;
  errorMessage?: string;
  aspect?: number;
  onRetry?: () => void;
  onOpenLightbox?: () => void;
}) {
  const fxRef = useRef<ImageGenerationHandle>(null);
  const [imgReady, setImgReady] = useState(false);
  const [imgLoadError, setImgLoadError] = useState(false);
  const [canUseShader] = useState(() => detectWebGlSupport() && !prefersReducedMotion());
  const [ImageGenComp, setImageGenComp] = useState<ImgFxModule['ImageGeneration'] | null>(null);

  useEffect(() => {
    if (!canUseShader) return;
    let cancelled = false;
    import('img-fx')
      .then((mod) => {
        if (cancelled) return;
        try {
          mod.setFrameRate(12);
        } catch {
          // ignore in non-browser/test environments
        }
        setImageGenComp(() => mod.ImageGeneration);
      })
      .catch(() => {
        // fallback seamlessly to regular image rendering
      });
    return () => {
      cancelled = true;
    };
  }, [canUseShader]);

  useEffect(() => {
    setImgReady(false);
    setImgLoadError(false);
    if (!src || isGenerating || isError) return;
    let cancelled = false;
    const probe = new Image();
    probe.onload = () => {
      if (cancelled) return;
      setImgReady(true);
      if (canUseShader && ImageGenComp) {
        window.setTimeout(() => {
          try {
            fxRef.current?.triggerReveal({ hold: 'manual' });
          } catch {
            // graceful fallback to normal image opacity transition
          }
        }, 60);
      }
    };
    probe.onerror = () => {
      if (cancelled) return;
      setImgLoadError(true);
    };
    probe.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, isGenerating, isError, canUseShader, ImageGenComp]);

  if (isError || imgLoadError) {
    return (
      <div className="w-full rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface-soft)]/75 px-4 py-6 flex flex-col items-center justify-center text-center gap-3">
        <AlertCircle className="w-5 h-5 text-[var(--pplx-accent)]" />
        <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] max-w-md">
          {errorMessage || 'Gagal memuat atau membuat gambar AI. Silakan coba lagi.'}
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12px] font-medium cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Coba Lagi</span>
          </button>
        )}
      </div>
    );
  }

  const phaseLabel = isGenerating
    ? 'Membuat & menyusun komposisi gambar…'
    : 'Memuat pratinjau gambar…';

  return (
    <div
      className="relative w-full overflow-hidden rounded-xl border border-[var(--pplx-border)] bg-[#191816]"
      style={{ aspectRatio: String(aspect) }}
    >
      {canUseShader && ImageGenComp ? (
        <ImageGenComp
          ref={fxRef}
          preset="pixels-organic"
          theme="auto"
          pixelScale={1.1}
          strength={1}
          images={src ? [src] : []}
          autoReveal={false}
          className="w-full h-full"
        >
          <div className="w-full h-full rounded-xl overflow-hidden relative">
            {src && (
              <img
                src={src}
                alt={alt}
                onClick={onOpenLightbox}
                className={`w-full h-full object-cover transition-opacity duration-500 ${
                  imgReady ? 'opacity-100' : 'opacity-0'
                } ${onOpenLightbox ? 'cursor-zoom-in' : ''}`}
              />
            )}
          </div>
        </ImageGenComp>
      ) : (
        <div className="w-full h-full rounded-xl overflow-hidden relative">
          {src && (
            <img
              src={src}
              alt={alt}
              onClick={onOpenLightbox}
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                imgReady ? 'opacity-100' : 'opacity-0'
              } ${onOpenLightbox ? 'cursor-zoom-in' : ''}`}
            />
          )}
        </div>
      )}

      {(isGenerating || (src && !imgReady)) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/30 text-white">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/70 border border-white/15 text-[12px] font-medium">
            <Sparkles className="w-3.5 h-3.5 text-[#D97757]" />
            <span>{phaseLabel}</span>
          </div>
        </div>
      )}

      {src && imgReady && onOpenLightbox && (
        <button
          type="button"
          onClick={onOpenLightbox}
          aria-label="Perbesar gambar"
          className="absolute bottom-2.5 right-2.5 p-1.5 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

function LightboxModal({
  src,
  title,
  sourceUrl,
  onClose,
}: {
  src: string | null;
  title?: string;
  sourceUrl?: string;
  onClose: () => void;
}) {
  if (!src) return null;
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
          <div className="text-[13px] font-medium text-[var(--pplx-ink)] truncate">{title || 'Visual'}</div>
          <div className="flex items-center gap-2 shrink-0">
            {sourceUrl && (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[12px] text-[var(--pplx-accent)] hover:underline"
              >
                <span>Sumber</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <a
              href={src}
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
        <div className="bg-black flex items-center justify-center max-h-[78vh] overflow-hidden">
          <img src={src} alt={title || 'Preview'} className="max-w-full max-h-[78vh] object-contain" />
        </div>
      </div>
    </div>
  );
}

function HeadingRenderer({ block }: { block: RichHeadingBlock }) {
  const Tag = block.level === 1 ? 'h1' : block.level === 3 ? 'h3' : 'h2';
  const cls =
    block.level === 1
      ? 'text-[22px] font-semibold tracking-tight text-[var(--pplx-ink)]'
      : block.level === 3
      ? 'text-[16px] font-semibold text-[var(--pplx-ink)]'
      : 'text-[18.5px] font-semibold tracking-tight text-[var(--pplx-ink)]';
  return (
    <div className="pt-2">
      <Tag className={cls}>{block.text}</Tag>
      {block.subtitle && (
        <p className="text-[13px] text-[var(--pplx-ink-secondary)] mt-0.5">{block.subtitle}</p>
      )}
    </div>
  );
}

function TextRenderer({ block }: { block: { content: string } }) {
  return (
    <div className="text-[15px] leading-[1.68] text-[var(--pplx-ink)] space-y-2.5">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
        {autoLinkifyBareUrls(block.content)}
      </ReactMarkdown>
    </div>
  );
}

function ImageBlockRenderer({
  block,
  onSaveArtifact,
}: {
  block: RichImageBlock;
  onSaveArtifact?: (title: string, content: string) => void;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [overrideState, setOverrideState] = useState<{
    url?: string;
    model?: string;
    provider?: string;
    error?: string;
  } | null>(null);

  const activeUrl = overrideState?.url ?? block.url;
  const activeError = overrideState?.error ?? (block.status === 'error' ? block.errorMessage : undefined);
  const isError = Boolean(activeError) && !activeUrl;
  const isGenerating = retrying || (!activeUrl && !isError);

  const handleRetry = async () => {
    setRetrying(true);
    setOverrideState(null);
    try {
      const resp = await fetch('/api/media/retry-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: block.prompt }),
      });
      const data = (await resp.json()) as {
        dataUrl?: string;
        model?: string;
        provider?: string;
        error?: string;
      };
      if (!resp.ok || !data.dataUrl) {
        throw new Error(data.error || 'Gagal membuat ulang gambar.');
      }
      setOverrideState({
        url: data.dataUrl,
        model: data.model,
        provider: data.provider,
      });
    } catch (err) {
      setOverrideState({
        error: err instanceof Error ? err.message : 'Gagal membuat ulang gambar.',
      });
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--pplx-ink)] min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span className="truncate">{overrideState?.model || block.model || 'AI Image Studio (img-fx)'}</span>
          <span className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] truncate">
            · {overrideState?.provider || block.provider || 'Pollinations AI'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {activeUrl && (
            <>
              <a
                href={activeUrl}
                download={`lynix-${block.id}.png`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium"
              >
                <Download className="w-3 h-3" />
                <span>PNG</span>
              </a>
              {onSaveArtifact && (
                <button
                  type="button"
                  onClick={() =>
                    onSaveArtifact(`AI Image: ${block.prompt.slice(0, 50)}`, `![${block.prompt}](${activeUrl})`)
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pplx-accent)] text-white text-[11.5px] font-medium cursor-pointer"
                >
                  <BookmarkPlus className="w-3 h-3" />
                  <span>Simpan</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="p-2.5 bg-[var(--pplx-surface-soft)]/50">
        <ImgFxRevealSurface
          src={activeUrl}
          alt={block.caption || block.prompt}
          isGenerating={isGenerating}
          isError={isError}
          errorMessage={activeError}
          onRetry={handleRetry}
          onOpenLightbox={activeUrl ? () => setLightboxOpen(true) : undefined}
        />
      </div>

      <div className="px-3.5 py-2 border-t border-[var(--pplx-border)] text-[12px] text-[var(--pplx-ink-secondary)]">
        {block.caption || block.prompt}
      </div>

      <LightboxModal
        src={lightboxOpen ? activeUrl || null : null}
        title={block.caption || block.prompt}
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}



function DiagramRenderer({
  block,
  onSaveArtifact,
}: {
  block: RichDiagramBlock;
  onSaveArtifact?: (title: string, svg: string) => void;
}) {
  const [svgHtml, setSvgHtml] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showCode, setShowCode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const draggingRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    let cancelled = false;
    import('mermaid')
      .then((mod) => {
        if (cancelled) return;
        const mermaidApi = mod.default;
        ensureMermaidInit(mermaidApi);
        const renderId = `mmd-${block.id.replace(/[^a-zA-Z0-9_-]/g, '')}-${Math.floor(Math.random() * 10000)}`;
        return mermaidApi.render(renderId, block.mermaidCode);
      })
      .then((res) => {
        if (!cancelled && res) {
          setSvgHtml(res.svg);
          setRenderError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : 'Syntax Mermaid tidak valid.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [block.id, block.mermaidCode]);

  const exportPng = () => {
    if (!svgHtml) return;
    const svgBlob = new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(800, img.width * 2);
      canvas.height = Math.max(500, img.height * 2);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FAF9F5';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (blob) downloadBlob(`${block.title.replace(/\W+/g, '_')}.png`, blob, 'image/png');
        });
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const renderCanvas = (heightCls: string) => (
    <div
      className={`relative ${heightCls} overflow-hidden bg-[#FCFCF9] select-none cursor-grab active:cursor-grabbing flex items-center justify-center p-4`}
      onPointerDown={(e) => {
        draggingRef.current = {
          active: true,
          startX: e.clientX,
          startY: e.clientY,
          origX: pan.x,
          origY: pan.y,
        };
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current.active) return;
        setPan({
          x: draggingRef.current.origX + (e.clientX - draggingRef.current.startX),
          y: draggingRef.current.origY + (e.clientY - draggingRef.current.startY),
        });
      }}
      onPointerUp={() => {
        draggingRef.current.active = false;
      }}
      onPointerLeave={() => {
        draggingRef.current.active = false;
      }}
    >
      {svgHtml ? (
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            transition: draggingRef.current.active ? 'none' : 'transform 120ms ease-out',
          }}
          className="max-w-full"
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      ) : renderError ? (
        <div className="text-[12.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Diagram fallback source mode ({renderError})
        </div>
      ) : (
        <div className="text-[12.5px] text-[var(--pplx-ink-muted)]">Merender diagram Mermaid…</div>
      )}
    </div>
  );

  return (
    <div
      data-rich-block="diagram"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span className="text-[12.5px] font-medium text-[var(--pplx-ink)] truncate">{block.title}</span>
          <span className="px-1.5 py-0.5 rounded bg-[var(--pplx-surface-soft)] font-pplx-mono text-[10px] uppercase text-[var(--pplx-ink-secondary)]">
            {block.diagramType}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
            aria-label="Perkecil diagram"
            className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.2).toFixed(2))))}
            aria-label="Perbesar diagram"
            className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            aria-label="Reset posisi diagram"
            className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowCode((v) => !v)}
            className="px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11px] font-medium hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            {showCode ? 'Visual' : 'Mermaid'}
          </button>
          {svgHtml && (
            <>
              <button
                type="button"
                onClick={() => downloadBlob(`${block.title.replace(/\W+/g, '_')}.svg`, svgHtml, 'image/svg+xml')}
                className="px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11px] font-medium hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                SVG
              </button>
              <button
                type="button"
                onClick={exportPng}
                className="px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11px] font-medium hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                PNG
              </button>
            </>
          )}
          {svgHtml && onSaveArtifact && (
            <button
              type="button"
              onClick={() => onSaveArtifact(block.title, svgHtml)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pplx-accent)] text-white text-[11px] font-medium cursor-pointer"
            >
              <BookmarkPlus className="w-3 h-3" />
              <span>Simpan</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            aria-label="Layar penuh diagram"
            className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showCode ? (
        <pre className="p-3.5 bg-[var(--pplx-surface-soft)] text-[12px] font-pplx-mono overflow-x-auto text-[var(--pplx-ink)]">
          <code>{block.mermaidCode}</code>
        </pre>
      ) : (
        renderCanvas('min-h-[240px] max-h-[420px]')
      )}

      {block.summary && (
        <div className="px-3.5 py-2 border-t border-[var(--pplx-border)] text-[12px] text-[var(--pplx-ink-secondary)]">
          {block.summary}
        </div>
      )}

      {fullscreen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setFullscreen(false)}
        >
          <div
            className="w-full max-w-5xl rounded-2xl bg-[var(--pplx-surface)] border border-[var(--pplx-border)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--pplx-border)]">
              <span className="font-medium text-[13.5px]">{block.title}</span>
              <button
                type="button"
                onClick={() => setFullscreen(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </div>
            {renderCanvas('h-[72vh]')}
          </div>
        </div>
      )}
    </div>
  );
}

function ChartRenderer({ block }: { block: RichChartBlock }) {
  const chartDivRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<EChartsTypes.ECharts | null>(null);

  useEffect(() => {
    const el = chartDivRef.current;
    if (!el) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let chart: EChartsTypes.ECharts | null = null;

    import('echarts').then((echarts) => {
      if (cancelled) return;
      const isDark = document.documentElement.classList.contains('dark');
      const ink = isDark ? '#F4F2ED' : '#1F1E1C';
      const muted = isDark ? '#B5B1A8' : '#5F5C55';
      const gridColor = isDark ? 'rgba(244,242,237,0.1)' : 'rgba(31,30,28,0.08)';
      const palette = ['#C96442', '#2E5A88', '#3D7A5A', '#D4A338', '#7C5295', '#5F5C55'];

      chart = echarts.init(el);
      instanceRef.current = chart;

      const labels = block.labels || block.series[0]?.data.map((_, i) => `#${i + 1}`) || [];
      let option: EChartsTypes.EChartsOption;

      if (block.chartType === 'pie' || block.chartType === 'doughnut') {
        const firstSeries = block.series[0];
        const pieData = (firstSeries?.data || []).map((val, idx) => ({
          name: labels[idx] || `Item ${idx + 1}`,
          value: Array.isArray(val) ? val[1] : val,
        }));
        option = {
          color: palette,
          tooltip: { trigger: 'item', valueFormatter: (v) => `${v}${block.unit ? ` ${block.unit}` : ''}` },
          legend: { bottom: 0, textStyle: { color: muted, fontSize: 11 } },
          series: [
            {
              name: firstSeries?.name || block.title,
              type: 'pie',
              radius: block.chartType === 'doughnut' ? ['44%', '72%'] : '68%',
              center: ['50%', '45%'],
              label: { color: ink, fontSize: 11 },
              data: pieData,
            },
          ],
        };
      } else if (block.chartType === 'radar') {
        const maxVal = Math.max(
          10,
          ...block.series.flatMap((s) => s.data.map((d) => (Array.isArray(d) ? d[1] : Number(d) || 0)))
        );
        option = {
          color: palette,
          tooltip: {},
          legend: { bottom: 0, textStyle: { color: muted, fontSize: 11 } },
          radar: {
            indicator: labels.map((l) => ({ name: l, max: Math.ceil(maxVal * 1.15) })),
            axisName: { color: muted, fontSize: 11 },
          },
          series: [
            {
              type: 'radar',
              data: block.series.map((s) => ({
                name: s.name,
                value: s.data.map((d) => (Array.isArray(d) ? d[1] : d)),
              })),
            },
          ],
        };
      } else if (block.chartType === 'scatter') {
        option = {
          color: palette,
          tooltip: { trigger: 'item' },
          legend: { top: 4, textStyle: { color: muted, fontSize: 11 } },
          grid: { left: 48, right: 20, top: 40, bottom: 36 },
          xAxis: { type: 'value', name: block.xLabel, axisLabel: { color: muted }, splitLine: { lineStyle: { color: gridColor } } },
          yAxis: { type: 'value', name: block.yLabel, axisLabel: { color: muted }, splitLine: { lineStyle: { color: gridColor } } },
          series: block.series.map((s) => ({
            name: s.name,
            type: 'scatter',
            symbolSize: 10,
            data: s.data.map((d, i) => (Array.isArray(d) ? d : [i + 1, d])),
          })),
        };
      } else {
        const isArea = block.chartType === 'area';
        const eType = block.chartType === 'bar' ? 'bar' : 'line';
        option = {
          color: palette,
          tooltip: { trigger: 'axis' },
          legend: block.series.length > 1 ? { top: 4, textStyle: { color: muted, fontSize: 11 } } : undefined,
          grid: { left: 48, right: 20, top: block.series.length > 1 ? 40 : 20, bottom: 36 },
          xAxis: {
            type: 'category',
            data: labels,
            axisLabel: { color: muted, fontSize: 11 },
            axisLine: { lineStyle: { color: gridColor } },
          },
          yAxis: {
            type: 'value',
            name: block.unit,
            axisLabel: { color: muted, fontSize: 11 },
            splitLine: { lineStyle: { color: gridColor } },
          },
          series: block.series.map((s) => ({
            name: s.name,
            type: eType,
            smooth: eType === 'line',
            barMaxWidth: 38,
            itemStyle: eType === 'bar' ? { borderRadius: [5, 5, 0, 0] } : undefined,
            areaStyle: isArea ? { opacity: 0.18 } : undefined,
            data: s.data.map((d) => (Array.isArray(d) ? d[1] : d)),
          })),
        };
      }

      chart.setOption(option);

      observer = new ResizeObserver(() => {
        chart?.resize();
      });
      observer.observe(el);
    });

    return () => {
      cancelled = true;
      observer?.disconnect();
      chart?.dispose();
      instanceRef.current = null;
    };
  }, [block]);

  const exportPng = () => {
    const url = instanceRef.current?.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#FAF9F5' });
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${block.title.replace(/\W+/g, '_')}.png`;
    a.click();
  };

  return (
    <div
      data-rich-block="chart"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="min-w-0">
          <div className="text-[12.5px] font-medium text-[var(--pplx-ink)] truncate">{block.title}</div>
          {block.subtitle && (
            <div className="text-[11px] text-[var(--pplx-ink-muted)] truncate">{block.subtitle}</div>
          )}
        </div>
        <button
          type="button"
          onClick={exportPng}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium cursor-pointer shrink-0"
        >
          <Download className="w-3 h-3" />
          <span>PNG</span>
        </button>
      </div>
      <div ref={chartDivRef} className="w-full h-[290px]" />
    </div>
  );
}

function TableRenderer({ block }: { block: RichTableBlock }) {
  const [filter, setFilter] = useState('');
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const processedRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let rows = q
      ? block.rows.filter((r) => r.some((cell) => String(cell).toLowerCase().includes(q)))
      : [...block.rows];

    if (sortCol !== null) {
      rows.sort((a, b) => {
        const av = a[sortCol] ?? '';
        const bv = b[sortCol] ?? '';
        const an = Number(av);
        const bn = Number(bv);
        const cmp =
          Number.isFinite(an) && Number.isFinite(bn)
            ? an - bn
            : String(av).localeCompare(String(bv));
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return rows;
  }, [block.rows, filter, sortCol, sortDir]);

  const exportCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [block.columns.map(esc).join(','), ...processedRows.map((r) => r.map(esc).join(','))].join('\n');
    downloadBlob(`${(block.title || 'table').replace(/\W+/g, '_')}.csv`, csv, 'text/csv;charset=utf-8');
  };

  return (
    <div
      data-rich-block="table"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">
          {block.title || 'Tabel Terstruktur'}
        </span>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3 h-3 text-[var(--pplx-ink-muted)] absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter baris…"
              aria-label="Filter tabel"
              className="pl-6 pr-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11.5px] w-32 sm:w-44 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="bg-[var(--pplx-surface-soft)]/80">
              {block.columns.map((col, idx) => (
                <th key={`${col}-${idx}`} className="text-left border-b border-[var(--pplx-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      if (sortCol === idx) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortCol(idx);
                        setSortDir('asc');
                      }
                    }}
                    className="w-full flex items-center justify-between gap-1.5 px-3 py-2 font-semibold text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-hover)] cursor-pointer"
                  >
                    <span>{col}</span>
                    <ArrowUpDown className="w-3 h-3 text-[var(--pplx-ink-muted)] shrink-0" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--pplx-border)]">
            {processedRows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-[var(--pplx-surface-soft)]/45 transition-colors">
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-3 py-2 text-[var(--pplx-ink)]">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.caption && (
        <div className="px-3.5 py-2 border-t border-[var(--pplx-border)] text-[11.5px] text-[var(--pplx-ink-muted)]">
          {block.caption}
        </div>
      )}
    </div>
  );
}

function RichCardRenderer({
  block,
  onFollowUpQuery,
}: {
  block: RichCardBlock;
  onFollowUpQuery?: (q: string) => void;
}) {
  return (
    <div
      data-rich-block="rich_card"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden p-4 space-y-3"
    >
      <div className="flex items-start gap-3.5">
        {block.imageUrl && (
          <div className="w-16 h-16 rounded-lg overflow-hidden border border-[var(--pplx-border)] shrink-0 bg-black/5">
            <SafeExternalImage src={block.imageUrl} alt={block.title} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] text-[10.5px] font-semibold uppercase tracking-wide">
              {block.badge || block.variant}
            </span>
            {block.subtitle && (
              <span className="text-[12px] text-[var(--pplx-ink-muted)] truncate">{block.subtitle}</span>
            )}
          </div>
          <h3 className="text-[16px] font-semibold text-[var(--pplx-ink)] mt-1">{block.title}</h3>
          {block.description && (
            <p className="text-[13px] text-[var(--pplx-ink-secondary)] mt-1 leading-relaxed">
              {block.description}
            </p>
          )}
        </div>
      </div>

      {block.stats && block.stats.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
          {block.stats.map((st, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] px-3 py-2"
            >
              <div className="text-[11px] text-[var(--pplx-ink-muted)] truncate">{st.label}</div>
              <div className="flex items-baseline justify-between gap-2 mt-0.5">
                <span className="text-[15px] font-semibold text-[var(--pplx-ink)] font-pplx-mono">
                  {st.value}
                </span>
                {st.delta && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${
                      st.positive === false ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {st.positive === false ? (
                      <TrendingDown className="w-3 h-3" />
                    ) : (
                      <TrendingUp className="w-3 h-3" />
                    )}
                    {st.delta}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {(block.tags?.length || block.actions?.length) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-1.5">
            {block.tags?.map((t) => (
              <span
                key={t}
                className="px-2 py-0.5 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface-soft)] text-[11px] text-[var(--pplx-ink-secondary)]"
              >
                {t}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {block.actions?.map((act, idx) =>
              act.url ? (
                <a
                  key={idx}
                  href={act.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[12px] font-medium"
                >
                  <span>{act.label}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : act.query && onFollowUpQuery ? (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onFollowUpQuery(act.query!)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[12px] font-medium cursor-pointer"
                >
                  <span>{act.label}</span>
                </button>
              ) : null
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ComparisonRenderer({ block }: { block: RichComparisonBlock }) {
  const hasProsCons = block.entities.some(
    (e) => (e.pros && e.pros.length > 0) || (e.cons && e.cons.length > 0)
  );

  return (
    <div
      data-rich-block="comparison"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[13px] font-semibold text-[var(--pplx-ink)]">
        {block.title}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="bg-[var(--pplx-surface-soft)]">
              <th className="text-left px-3.5 py-2.5 border-b border-[var(--pplx-border)] font-semibold text-[var(--pplx-ink-secondary)]">
                Kriteria
              </th>
              {block.entities.map((ent, idx) => (
                <th
                  key={idx}
                  className={`text-left px-3.5 py-2.5 border-b border-[var(--pplx-border)] font-semibold ${
                    ent.highlight ? 'bg-[var(--pplx-accent-soft)]/45 text-[var(--pplx-ink)]' : 'text-[var(--pplx-ink)]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {ent.imageUrl && (
                      <div className="w-8 h-8 rounded-md overflow-hidden border border-[var(--pplx-border)] shrink-0 bg-black/5">
                        <SafeExternalImage src={ent.imageUrl} alt={ent.name} />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span>{ent.name}</span>
                        {ent.badge && (
                          <span className="text-[10.5px] font-pplx-mono uppercase tracking-wide text-[var(--pplx-accent)]">
                            · {ent.badge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--pplx-border)]">
            {block.criteria.map((cr, rIdx) => (
              <tr key={rIdx}>
                <td className="px-3.5 py-2.5 font-medium text-[var(--pplx-ink-secondary)]">
                  {cr.label}
                </td>
                {block.entities.map((ent, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-3.5 py-2.5 text-[var(--pplx-ink)] ${
                      ent.highlight ? 'bg-[var(--pplx-accent-soft)]/15' : ''
                    }`}
                  >
                    {cr.values[cIdx] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {hasProsCons && (
        <div className="p-3.5 border-t border-[var(--pplx-border)] grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[var(--pplx-bg)]/50">
          {block.entities.map((ent, idx) =>
            (ent.pros?.length || ent.cons?.length) ? (
              <div
                key={idx}
                className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-3 space-y-2"
              >
                <div className="text-[12.5px] font-semibold text-[var(--pplx-ink)]">{ent.name}</div>
                {ent.pros && ent.pros.length > 0 && (
                  <ul className="space-y-1 text-[12px] text-emerald-700 dark:text-emerald-400">
                    {ent.pros.map((p, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="font-pplx-mono font-bold">+</span>
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {ent.cons && ent.cons.length > 0 && (
                  <ul className="space-y-1 text-[12px] text-rose-700 dark:text-rose-400">
                    {ent.cons.map((c, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="font-pplx-mono font-bold">−</span>
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null
          )}
        </div>
      )}

      {block.verdict && (
        <div className="px-3.5 py-2.5 border-t border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[12.5px] text-[var(--pplx-ink)]">
          <span className="font-semibold text-[var(--pplx-accent)]">Kesimpulan: </span>
          {block.verdict}
        </div>
      )}
    </div>
  );
}

function MapRenderer({ block }: { block: RichMapBlock }) {
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapObjRef = useRef<LeafletTypes.Map | null>(null);

  const defaultCenter: [number, number] =
    block.center ||
    (block.markers[0] ? [block.markers[0].lat, block.markers[0].lng] : [-6.2088, 106.8456]);

  useEffect(() => {
    const el = mapDivRef.current;
    if (!el) return;
    let cancelled = false;
    let map: LeafletTypes.Map | null = null;
    let ro: ResizeObserver | null = null;

    import('leaflet').then((mod) => {
      if (cancelled) return;
      const L = mod.default;

      map = L.map(el, {
        center: defaultCenter,
        zoom: block.zoom || 12,
        attributionControl: true,
      });
      mapObjRef.current = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const boundsPts: LeafletTypes.LatLngExpression[] = [];
      for (const m of block.markers) {
        const marker = L.circleMarker([m.lat, m.lng], {
          radius: 8,
          fillColor: '#C96442',
          color: '#FFFFFF',
          weight: 2,
          opacity: 1,
          fillOpacity: 0.95,
        }).addTo(map);
        marker.bindPopup(
          `<strong>${m.label.replace(/</g, '&lt;')}</strong>${
            m.description ? `<br/><span style="font-size:12px">${m.description.replace(/</g, '&lt;')}</span>` : ''
          }`
        );
        boundsPts.push([m.lat, m.lng]);
      }

      if (block.route && block.route.length >= 2) {
        L.polyline(block.route, { color: '#C96442', weight: 3.5, opacity: 0.85 }).addTo(map);
        boundsPts.push(...block.route);
      }

      if (boundsPts.length > 1) {
        map.fitBounds(L.latLngBounds(boundsPts), { padding: [28, 28] });
      }

      ro = new ResizeObserver(() => map?.invalidateSize());
      ro.observe(el);
    });

    return () => {
      cancelled = true;
      ro?.disconnect();
      map?.remove();
      mapObjRef.current = null;
    };
  }, [block.center, block.markers, block.route, block.zoom]);

  return (
    <div
      data-rich-block="map"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--pplx-ink)]">
          <MapPin className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
          <span>{block.title}</span>
        </div>
        <button
          type="button"
          onClick={() => mapObjRef.current?.setView(defaultCenter, block.zoom || 12)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium cursor-pointer"
        >
          <Compass className="w-3 h-3" />
          <span>Pusatkan</span>
        </button>
      </div>
      <div ref={mapDivRef} className="w-full h-[300px] z-0" />
      {block.markers.length > 0 && (
        <div className="px-3.5 py-2 border-t border-[var(--pplx-border)] flex flex-wrap gap-1.5 bg-[var(--pplx-bg)]">
          {block.markers.map((m, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => mapObjRef.current?.setView([m.lat, m.lng], 15)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:border-[var(--pplx-accent)] text-[11.5px] text-[var(--pplx-ink)] cursor-pointer"
            >
              <MapPin className="w-3 h-3 text-[var(--pplx-accent)]" />
              <span>{m.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function buildCompositePresetGroup(
  THREE: ThreeModule,
  preset: RichThreeDBlock['scenePreset'],
  accentHex: string
): ThreeTypes.Group {
  const group = new THREE.Group();
  const accent = new THREE.Color(accentHex || '#C96442');

  const matAccent = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.35, metalness: 0.25 });
  const matSlate = new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.72, metalness: 0.15 });
  const matSilver = new THREE.MeshStandardMaterial({ color: 0xd8d5cc, roughness: 0.28, metalness: 0.65 });
  const matGlass = new THREE.MeshStandardMaterial({ color: 0x7cb8d8, roughness: 0.15, metalness: 0.1 });

  if (preset === 'solar_system') {
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 24, 24),
      new THREE.MeshStandardMaterial({ color: 0xf4a236, emissive: 0xd96b27, emissiveIntensity: 0.55, roughness: 0.3 })
    );
    group.add(sun);
    const orbits = [
      { r: 1.7, size: 0.18, color: 0x9aa5b1, angle: 0.6 },
      { r: 2.35, size: 0.26, color: 0x3b82f6, angle: 2.1 },
      { r: 3.1, size: 0.34, color: 0xc96442, angle: 4.0 },
      { r: 3.9, size: 0.42, color: 0xd9b382, angle: 5.2, ring: true },
    ];
    for (const o of orbits) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(o.r, 0.015, 8, 64),
        new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.8 })
      );
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      const planet = new THREE.Mesh(
        new THREE.SphereGeometry(o.size, 20, 20),
        new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.45, metalness: 0.15 })
      );
      planet.position.set(Math.cos(o.angle) * o.r, 0, Math.sin(o.angle) * o.r);
      group.add(planet);
      if (o.ring) {
        const satRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.04, 8, 40), matSilver);
        satRing.rotation.x = Math.PI / 2.4;
        satRing.position.copy(planet.position);
        group.add(satRing);
      }
    }
    return group;
  }

  if (preset === 'robotic_cat') {
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.85, 0.22, 24), matSlate);
    plinth.position.y = -1.1;
    group.add(plinth);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.82, 1.35, 20), matSilver);
    torso.position.y = -0.3;
    group.add(torso);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.08, 12, 28), matAccent);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.38;
    group.add(collar);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.66, 22, 22), matSilver);
    head.position.set(0, 0.85, 0.08);
    group.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.24, 0.22), matGlass);
    visor.position.set(0, 0.88, 0.62);
    group.add(visor);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.52, 4), matAccent);
      ear.position.set(side * 0.42, 1.48, 0.05);
      ear.rotation.z = side * -0.25;
      group.add(ear);
    }
    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.09, 10, 24, Math.PI * 1.1), matAccent);
    tail.position.set(0, -0.5, -0.78);
    tail.rotation.y = Math.PI / 2;
    group.add(tail);
    return group;
  }

  if (preset === 'molecular_lattice') {
    const coords: Array<[number, number, number]> = [
      [0, 0, 0],
      [1.4, 0.9, 0.5],
      [-1.4, 0.9, -0.5],
      [0.5, -1.2, 1.2],
      [-0.6, -1.1, -1.2],
      [0, 1.7, -0.2],
    ];
    coords.forEach((pos, idx) => {
      const atom = new THREE.Mesh(
        new THREE.SphereGeometry(idx === 0 ? 0.52 : 0.34, 20, 20),
        idx % 2 === 0 ? matAccent : matGlass
      );
      atom.position.set(...pos);
      group.add(atom);
      if (idx > 0) {
        const start = new THREE.Vector3(0, 0, 0);
        const end = new THREE.Vector3(...pos);
        const dir = end.clone().sub(start);
        const bond = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, dir.length(), 10), matSilver);
        bond.position.copy(start.clone().add(end).multiplyScalar(0.5));
        bond.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        group.add(bond);
      }
    });
    return group;
  }

  if (preset === 'turbine_engine') {
    const shroud = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.18, 16, 42), matSlate);
    group.add(shroud);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.48, 1.6, 20), matAccent);
    hub.rotation.x = Math.PI / 2;
    group.add(hub);
    for (let i = 0; i < 8; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.15, 0.06), matSilver);
      const a = (i / 8) * Math.PI * 2;
      blade.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0);
      blade.rotation.z = a + Math.PI / 2;
      blade.rotation.y = 0.45;
      group.add(blade);
    }
    return group;
  }

  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.5, 0.2, 6), matSlate);
  basePlate.position.y = -1.25;
  group.add(basePlate);
  const heights = preset === 'data_cubes' ? [0.8, 1.6, 2.3, 1.2, 1.9] : [1.9, 1.5, 1.1, 0.85, 0.6];
  heights.forEach((h, i) => {
    const col = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, h, 0.7),
      i === 2 ? matAccent : i % 2 === 0 ? matSilver : matGlass
    );
    const angle = (i / heights.length) * Math.PI * 2;
    col.position.set(Math.cos(angle) * 0.95, -1.15 + h / 2, Math.sin(angle) * 0.95);
    group.add(col);
  });
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.1, 6), matAccent);
  spire.position.set(0, 0.45, 0);
  group.add(spire);
  return group;
}

function buildCustomObjectsGroup(
  THREE: ThreeModule,
  objects: NonNullable<RichThreeDBlock['objects']>,
  accentHex: string
): ThreeTypes.Group {
  const group = new THREE.Group();
  for (const obj of objects) {
    const [sx, sy, sz] = obj.scale || [1, 1, 1];
    let geometry: ThreeTypes.BufferGeometry;
    if (obj.shape === 'sphere') {
      geometry = new THREE.SphereGeometry(0.5, 24, 24);
    } else if (obj.shape === 'cylinder') {
      geometry = new THREE.CylinderGeometry(0.45, 0.45, 1, 24);
    } else if (obj.shape === 'cone') {
      geometry = new THREE.ConeGeometry(0.5, 1, 24);
    } else if (obj.shape === 'torus') {
      geometry = new THREE.TorusGeometry(0.45, 0.14, 16, 36);
    } else {
      geometry = new THREE.BoxGeometry(1, 1, 1);
    }
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(obj.color || accentHex || '#C96442'),
      metalness: typeof obj.metalness === 'number' ? obj.metalness : 0.25,
      roughness: typeof obj.roughness === 'number' ? obj.roughness : 0.45,
    });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = obj.name || '';
    mesh.position.set(obj.position[0], obj.position[1], obj.position[2]);
    mesh.scale.set(sx, sy, sz);
    group.add(mesh);
  }
  return group;
}

function ThreeDRenderer({ block }: { block: RichThreeDBlock }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [autoRotate, setAutoRotate] = useState(() => !prefersReducedMotion());
  const autoRotateRef = useRef(!prefersReducedMotion());
  const resetCamFnRef = useRef<(() => void) | null>(null);
  const [bgTheme, setBgTheme] = useState<'studio' | 'night' | 'day'>(block.background || 'studio');
  const [fullscreen, setFullscreen] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let cleanupFn: (() => void) | null = null;

    Promise.all([
      import('three'),
      import('three/examples/jsm/controls/OrbitControls.js'),
      import('three/examples/jsm/environments/RoomEnvironment.js'),
    ])
      .then(([THREE, { OrbitControls }, { RoomEnvironment }]) => {
        if (disposed) return;

        const width = Math.max(300, container.clientWidth || 540);
        const height = fullscreen ? 520 : 320;

        let renderer: ThreeTypes.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        } catch {
          setWebglError('Pratinjau 3D WebGL tidak didukung pada perangkat atau browser ini.');
          return;
        }

        setWebglError(null);
        const gl = renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
        const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(gpuName);

        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const bgHex = bgTheme === 'night' ? 0x151412 : bgTheme === 'day' ? 0xeef5fa : 0xf4f1ea;
        scene.background = new THREE.Color(bgHex);
        scene.fog = new THREE.Fog(bgHex, 10, 26);

        const pmrem = new THREE.PMREMGenerator(renderer);
        const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environment = envTex;

        const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
        camera.position.set(4.5, 3.2, 5.4);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.minDistance = 2.2;
        controls.maxDistance = 14;

        const hemi = new THREE.HemisphereLight(0xdbeafe, 0x3b352e, 0.8);
        scene.add(hemi);
        const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.5);
        keyLight.position.set(5, 7, 4);
        scene.add(keyLight);

        const subjectGroup =
          Array.isArray(block.objects) && block.objects.length > 0
            ? buildCustomObjectsGroup(THREE, block.objects, block.accentColor || '#C96442')
            : buildCompositePresetGroup(THREE, block.scenePreset, block.accentColor || '#C96442');
        scene.add(subjectGroup);

        const grid = new THREE.GridHelper(10, 14, 0x8c887f, 0xcac6bd);
        grid.position.y = -1.36;
        scene.add(grid);

        resetCamFnRef.current = () => {
          camera.position.set(4.5, 3.2, 5.4);
          controls.target.set(0, 0, 0);
          controls.update();
          renderer.render(scene, camera);
        };

        if (!isSoftwareGl) {
          renderer.compile(scene, camera);
        }

        const drawFrame = () => {
          if (disposed) return;
          if (autoRotateRef.current) {
            subjectGroup.rotation.y += isSoftwareGl ? 0.025 : 0.008;
          }
          controls.update();
          renderer.render(scene, camera);
          if (isSoftwareGl) {
            timerId = window.setTimeout(() => {
              if (!disposed && autoRotateRef.current) {
                rafId = window.requestAnimationFrame(drawFrame);
              }
            }, 120);
          } else {
            rafId = window.requestAnimationFrame(drawFrame);
          }
        };

        controls.addEventListener('change', () => {
          if (isSoftwareGl && !autoRotateRef.current) {
            renderer.render(scene, camera);
          }
        });

        drawFrame();

        const ro = new ResizeObserver(() => {
          const w = Math.max(280, container.clientWidth);
          const h = fullscreen ? 520 : 320;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          renderer.render(scene, camera);
        });
        ro.observe(container);

        cleanupFn = () => {
          ro.disconnect();
          controls.dispose();
          scene.traverse((obj) => {
            const mesh = obj as ThreeTypes.Mesh;
            if (mesh.geometry) {
              mesh.geometry.dispose();
            }
            const mat = mesh.material;
            if (Array.isArray(mat)) {
              mat.forEach((m) => m?.dispose?.());
            } else if (mat) {
              mat.dispose();
            }
          });
          pmrem.dispose();
          envTex.dispose();
          renderer.dispose();
        };
      })
      .catch(() => {
        if (!disposed) {
          setWebglError('Gagal memuat modul 3D WebGL.');
        }
      });

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      cleanupFn?.();
    };
  }, [block.scenePreset, block.accentColor, block.objects, bgTheme, fullscreen]);

  if (webglError) {
    return (
      <div
        data-rich-block="three_d_scene"
        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-6 text-center space-y-2"
      >
        <Box className="w-5 h-5 text-[var(--pplx-ink-muted)] mx-auto" />
        <div className="text-[13px] font-medium text-[var(--pplx-ink)]">{block.title}</div>
        <p className="text-[12px] text-[var(--pplx-ink-secondary)]">{webglError}</p>
      </div>
    );
  }

  return (
    <div
      data-rich-block="three_d_scene"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 min-w-0">
          <Box className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span className="text-[12.5px] font-medium text-[var(--pplx-ink)] truncate">{block.title}</span>
          <span className="px-1.5 py-0.5 rounded bg-[var(--pplx-surface-soft)] font-pplx-mono text-[10px] text-[var(--pplx-ink-muted)]">
            3D WebGL
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11px] font-medium cursor-pointer"
          >
            {autoRotate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{autoRotate ? 'Jeda' : 'Putar'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setBgTheme((b) => (b === 'studio' ? 'night' : b === 'night' ? 'day' : 'studio'))
            }
            className="px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11px] font-medium capitalize cursor-pointer"
          >
            {bgTheme}
          </button>
          <button
            type="button"
            onClick={() => resetCamFnRef.current?.()}
            aria-label="Reset kamera 3D"
            className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            aria-label="Layar penuh 3D"
            className="p-1.5 rounded-md hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <div ref={mountRef} className="w-full" style={{ height: fullscreen ? 520 : 320 }} />

      {Array.isArray(block.labels) && block.labels.length > 0 && (
        <div className="px-3.5 py-2 border-t border-[var(--pplx-border)] bg-[var(--pplx-bg)]/60 flex flex-wrap items-center gap-1.5">
          {block.labels.map((lbl, idx) => (
            <span
              key={`${lbl.text}-${idx}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11px] font-pplx-mono text-[var(--pplx-ink-secondary)]"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--pplx-accent)]" />
              <span>{lbl.text}</span>
            </span>
          ))}
        </div>
      )}

      {block.description && (
        <div className="px-3.5 py-2 border-t border-[var(--pplx-border)] text-[12px] text-[var(--pplx-ink-secondary)]">
          {block.description} · Seret untuk memutar, gulir untuk zoom.
        </div>
      )}
    </div>
  );
}

function InteractiveVizRenderer({ block }: { block: RichInteractiveVizBlock }) {
  const params = block.parameters.length
    ? block.parameters
    : [
        { key: 'rate', label: 'Tingkat Pertumbuhan (%)', min: 1, max: 30, step: 0.5, defaultValue: 10, unit: '%' },
        { key: 'years', label: 'Durasi (Tahun)', min: 2, max: 30, step: 1, defaultValue: 12, unit: 'th' },
      ];

  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(params.map((p) => [p.key, p.defaultValue]))
  );

  const computedChart = useMemo<RichChartBlock>(() => {
    const rate = values.rate ?? values[params[0]?.key] ?? 10;
    const stepsCount = Math.max(5, Math.min(30, Math.round(values.years ?? values[params[1]?.key] ?? 12)));
    const labels: string[] = [];
    const data: number[] = [];

    for (let i = 0; i <= stepsCount; i++) {
      if (block.formulaKind === 'wave_interference') {
        labels.push(`${i * 15}°`);
        const rad = (i * 15 * Math.PI) / 180;
        data.push(Number((Math.sin(rad * (rate / 5)) * 50 + Math.cos(rad) * 30).toFixed(2)));
      } else if (block.formulaKind === 'projectile_motion') {
        labels.push(`t=${i}`);
        const v0 = Math.max(10, rate * 2);
        data.push(Number(Math.max(0, v0 * i * 0.4 - 4.9 * (i * 0.4) ** 2).toFixed(2)));
      } else {
        labels.push(`T${i}`);
        data.push(Number((100 * Math.pow(1 + rate / 100, i)).toFixed(1)));
      }
    }

    return {
      id: `${block.id}-chart`,
      type: 'chart',
      title: block.title,
      chartType: block.formulaKind === 'wave_interference' ? 'line' : 'area',
      labels,
      series: [{ name: block.title, data }],
    };
  }, [block, params, values]);

  return (
    <div
      data-rich-block="interactive_visualization"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--pplx-ink)]">
          <Sliders className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
          <span>{block.title}</span>
        </div>
        <span className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)]">Simulasi Interaktif</span>
      </div>

      <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-[var(--pplx-border)] bg-[var(--pplx-surface-soft)]/50">
        {params.map((p) => (
          <label key={p.key} className="block space-y-1">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-[var(--pplx-ink)]">{p.label}</span>
              <span className="font-pplx-mono text-[var(--pplx-accent)] font-semibold">
                {values[p.key]} {p.unit || ''}
              </span>
            </div>
            <input
              type="range"
              min={p.min}
              max={p.max}
              step={p.step}
              value={values[p.key] ?? p.defaultValue}
              onChange={(e) => setValues((prev) => ({ ...prev, [p.key]: Number(e.target.value) }))}
              className="w-full accent-[var(--pplx-accent)] cursor-pointer"
            />
          </label>
        ))}
      </div>

      <ChartRenderer block={computedChart} />
    </div>
  );
}

function CodeBlockRenderer({
  block,
  onOpenInWorkspace,
}: {
  block: RichCodeBlock;
  onOpenInWorkspace?: (block: RichCodeBlock) => void;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div
      data-rich-block="code"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--pplx-ink)] min-w-0">
          <Code2 className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span className="truncate">{block.filename || block.title || block.language}</span>
          <span className="px-1.5 py-0.5 rounded bg-[var(--pplx-surface-soft)] font-pplx-mono text-[10px] text-[var(--pplx-ink-muted)]">
            {block.language}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenInWorkspace && ['html', 'css', 'javascript', 'js', 'tsx', 'typescript'].includes(block.language.toLowerCase()) && (
            <button
              type="button"
              onClick={() => onOpenInWorkspace(block)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] text-[11px] font-medium cursor-pointer"
            >
              <PanelRightOpen className="w-3 h-3" />
              <span>Buka di Workspace</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(block.code);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-[var(--pplx-accent)]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Disalin' : 'Salin'}</span>
          </button>
        </div>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-pplx-mono bg-[#181715] text-[#F4F2ED]">
        <code>{block.code}</code>
      </pre>
    </div>
  );
}

function DocumentRenderer({
  block,
  onSaveArtifact,
  onOpenCodeInWorkspace,
  onNotify,
}: {
  block: RichDocumentBlock;
  onSaveArtifact?: (title: string, content: string) => void;
  onOpenCodeInWorkspace?: (block: RichCodeBlock) => void;
  onNotify?: (title: string, detail?: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
}) {
  const [saved, setSaved] = useState(false);
  const [previewExpanded, setPreviewExpanded] = useState(true);
  const [exportingWord, setExportingWord] = useState(false);
  const stats = useMemo(() => estimateDocumentWordStats(block.markdown), [block.markdown]);

  const handleDownloadPdf = () => {
    const blob = buildPdfBlob(block.title, block.markdown);
    const fname = sanitizeDownloadFilename(block.title, 'pdf');
    triggerBlobDownload(fname, blob);
    onNotify?.('PDF Siap Diunduh', `${fname} berhasil dibuat.`, 'success');
  };

  const handleDownloadWord = async () => {
    setExportingWord(true);
    try {
      const blob = await buildDocxBlob(block.title, block.markdown);
      const fname = sanitizeDownloadFilename(block.title, 'docx');
      triggerBlobDownload(fname, blob);
      onNotify?.('Word (.docx) Siap', `${fname} berhasil dibuat.`, 'success');
    } finally {
      setExportingWord(false);
    }
  };

  return (
    <div
      data-rich-block="document"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      {/* Manus-style Document Deliverable Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#C96442]/15 text-[#C96442] flex items-center justify-center shrink-0 font-pplx-mono text-[10px] font-bold">
            DOC
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[var(--pplx-ink)] truncate">
              {block.title}
            </div>
            <div className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] truncate">
              {stats.words} kata · ~{stats.approxBytesLabel} · PDF / Word / MD
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[11px] font-medium cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadWord}
            disabled={exportingWord}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium text-[var(--pplx-ink)] cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3 h-3 text-blue-600 dark:text-blue-400" />
            <span>{exportingWord ? 'Word…' : 'Word (.docx)'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadBlob(
                sanitizeDownloadFilename(block.title, 'md'),
                block.markdown,
                'text/markdown'
              )
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>.MD</span>
          </button>
          {onOpenCodeInWorkspace && (
            <button
              type="button"
              onClick={() =>
                onOpenCodeInWorkspace({
                  id: `${block.id}-ws`,
                  type: 'code',
                  title: block.title,
                  filename: sanitizeDownloadFilename(block.title, 'md'),
                  language: 'markdown',
                  code: block.markdown,
                })
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] text-[11px] font-medium cursor-pointer"
            >
              <PanelRightOpen className="w-3 h-3" />
              <span>Workspace</span>
            </button>
          )}
          {onSaveArtifact && (
            <button
              type="button"
              onClick={() => {
                onSaveArtifact(block.title, block.markdown);
                setSaved(true);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium cursor-pointer"
            >
              <BookmarkPlus className="w-3 h-3 text-[var(--pplx-accent)]" />
              <span>{saved ? 'Tersimpan' : 'Simpan'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPreviewExpanded((v) => !v)}
            className="px-2 py-1 rounded-md text-[11px] text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
          >
            {previewExpanded ? 'Ringkas' : 'Pratinjau'}
          </button>
        </div>
      </div>

      {previewExpanded && (
        <div className="p-4 text-[14px] leading-[1.65] text-[var(--pplx-ink)] space-y-2.5 max-h-[420px] overflow-y-auto overscroll-contain">
          <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
            {autoLinkifyBareUrls(block.markdown)}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
}

export function RichBlocksRenderer({
  blocks,
  onSaveDiagramArtifact,
  onSaveTextArtifact,
  onFollowUpQuery,
  onOpenCodeInWorkspace,
  onAttachWebImage,
  onNotify,
}: {
  blocks?: RichBlock[];
  onSaveDiagramArtifact?: (title: string, svg: string) => void;
  onSaveTextArtifact?: (title: string, content: string) => void;
  onFollowUpQuery?: (query: string) => void;
  onOpenCodeInWorkspace?: (block: RichCodeBlock) => void;
  onAttachWebImage?: (img: WebImageItem) => void;
  onNotify?: (title: string, detail?: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
}) {
  if (!blocks || blocks.length === 0) return null;

  return (
    <div className="space-y-4 my-3">
      {blocks.map((block) => (
        <RichBlockErrorBoundary key={block.id} fallbackTitle={`Blok ${block.type}`}>
          {block.type === 'heading' && <HeadingRenderer block={block} />}
          {block.type === 'text' && <TextRenderer block={block} />}
          {block.type === 'image' && (
            <ImageBlockRenderer block={block} onSaveArtifact={onSaveTextArtifact} />
          )}
          {block.type === 'image_gallery' && (
            <GalleryBlockRenderer
              block={block}
              onAttachWebImage={onAttachWebImage}
              onNotify={onNotify}
            />
          )}
          {block.type === 'diagram' && (
            <DiagramRenderer block={block} onSaveArtifact={onSaveDiagramArtifact} />
          )}
          {block.type === 'chart' && <ChartRenderer block={block} />}
          {block.type === 'table' && <TableRenderer block={block} />}
          {block.type === 'rich_card' && (
            <RichCardRenderer block={block} onFollowUpQuery={onFollowUpQuery} />
          )}
          {block.type === 'comparison' && <ComparisonRenderer block={block} />}
          {block.type === 'map' && <MapRenderer block={block} />}
          {block.type === 'three_d_scene' && <ThreeDRenderer block={block} />}
          {block.type === 'interactive_visualization' && <InteractiveVizRenderer block={block} />}
          {block.type === 'code' && (
            <CodeBlockRenderer block={block} onOpenInWorkspace={onOpenCodeInWorkspace} />
          )}
          {block.type === 'document' && (
            <DocumentRenderer
              block={block}
              onSaveArtifact={onSaveTextArtifact}
              onOpenCodeInWorkspace={onOpenCodeInWorkspace}
              onNotify={onNotify}
            />
          )}
          {block.type === 'timeline' && <TimelineRenderer block={block} />}
          {block.type === 'steps' && <StepsRenderer block={block} />}
          {block.type === 'video' && <VideoBlockRenderer block={block} />}
          {block.type === 'audio' && <AudioBlockRenderer block={block} />}
          {block.type === 'link_preview' && <LinkPreviewRenderer block={block} />}
          {block.type === 'website_collection' && <WebsiteCollectionRenderer block={block} />}
          {block.type === 'faq' && <FaqRenderer block={block} />}
          {block.type === 'callout' && <CalloutRenderer block={block} />}
          {block.type === 'stats' && <StatsRenderer block={block} />}
          {block.type === 'tabs' && <TabsRenderer block={block} />}
          {block.type === 'citation' && <CitationBlockRenderer block={block} />}
        </RichBlockErrorBoundary>
      ))}
    </div>
  );
}
