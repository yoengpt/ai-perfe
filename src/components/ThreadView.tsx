import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  GitFork,
  Globe,
  Image as ImageIcon,
  Loader2,
  MonitorPlay,
  MoreHorizontal,
  PanelRightOpen,
  Paperclip,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Terminal,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AiStatus } from '@/components/ui/ai-status';
import { StreamingResponse } from '@/components/ui/streaming-response';
import { WebSearch, WebSearchCitation } from '@/components/ui/web-search';
import {
  autoLinkifyBareUrls,
  classifyAttachmentKind,
  formatBytes,
  linkifyCitations,
  mapStepToAiStatus,
  resolveProviderMeta,
  shouldAutoFollowScroll,
  toWebSearchSources,
  wrapDiagramAsStandaloneHtml,
} from '../lib/perplexity-utils';
import { buildInterleavedAnswerSegments, sanitizeRichUrl } from '../lib/response-protocol';
import type {
  AttachedFile,
  CapabilityId,
  ComputerEffort,
  ConnectorId,
  ElementInspectorSelection,
  GeneratedMediaItem,
  ModelId,
  PerplexityUser,
  PluginItem,
  ProjectItem,
  PublicActivityEvent,
  RichBlock,
  RichCodeBlock,
  SearchMode,
  SearchPlan,
  SessionMessage,
  SessionThread,
  SourceItem,
  WebImageItem,
  WorkspaceActionItem,
  WorkspaceProject,
} from '../types/perplexity';
import { ManusWorkspacePane } from './ManusWorkspacePane';
import { KimiSidebarRailIcon, PerfelynixLogoMark, ProviderLogoIcon } from './PerplexityIcons';
import { ImgFxRevealSurface, RichBlocksRenderer } from './RichRenderers';
import { SearchComposer } from './SearchComposer';

interface ThreadViewProps {
  session: SessionThread;
  streamingQuery: string | null;
  streamingAnswer: string;
  streamingActivityEvents?: PublicActivityEvent[];
  streamingMedia?: GeneratedMediaItem[];
  streamingAttachments?: AttachedFile[];
  streamingSteps: string[];
  streamingSources?: SourceItem[];
  streamingSearchPlan?: SearchPlan | null;
  streamingWorkspaceActions?: WorkspaceActionItem[];
  streamingWebImages?: WebImageItem[];
  streamingRichBlocks?: RichBlock[];
  streamingModelMeta?: { modelUsed: string; providerUsed: string } | null;
  streamingError: string | null;
  isStreaming: boolean;
  answerFont?: 'sans' | 'serif';
  user: PerplexityUser | null;
  workspacePaneOpen?: boolean;
  onToggleWorkspacePane?: (open?: boolean) => void;
  onUpdateWorkspace?: (updated: WorkspaceProject) => void;
  onCreateWorkspaceTab?: () => void;
  onOpenCodeInWorkspace?: (block: RichCodeBlock) => void;
  onOpenWorkspaceStarter?: () => void;
  onDuplicateWorkspaceToNewTask?: (project: WorkspaceProject) => void;
  onAddWorkspaceToProject?: (project: WorkspaceProject) => void;
  onEditElementWithAi?: (
    project: WorkspaceProject,
    selectedElement: ElementInspectorSelection | null,
    instruction: string
  ) => Promise<{ project: WorkspaceProject; summary: string }>;
  onRetryMedia?: (item: GeneratedMediaItem) => Promise<void>;
  onNotify?: (
    title: string,
    detail?: string,
    variant?: 'info' | 'success' | 'warning' | 'error'
  ) => void;
  onBackHome: () => void;
  onOpenMobileSidebar?: () => void;
  onOpenAuth: () => void;
  onRequireAuth?: (featureName: string) => void;
  onOpenShare: (message: SessionMessage) => void;
  onFeedback: (messageId: string, feedback: 'up' | 'down') => void;
  onRewrite: (query: string) => void;
  onFork: (query: string) => void;
  onSaveDiagramArtifact: (title: string, svg: string, sessionId: string) => void;
  onSaveTextArtifact?: (title: string, content: string, sessionId: string) => void;
  // Follow-up composer props
  followUpValue: string;
  onFollowUpChange: (v: string) => void;
  onSubmitFollowUp: (overrideQuery?: string, options?: { keepAsPlainText?: boolean }) => void;
  onStopStreaming: () => void;
  mode: SearchMode;
  onModeChange: (m: SearchMode) => void;
  model: ModelId;
  onModelChange: (m: ModelId) => void;
  hermesSubModel?: string;
  onHermesSubModelChange?: (subModelId: string) => void;
  capability?: CapabilityId;
  onCapabilityChange?: (c: CapabilityId) => void;
  effort?: ComputerEffort;
  onEffortChange?: (e: ComputerEffort) => void;
  incognito?: boolean;
  connector: ConnectorId | null;
  onConnectorChange: (c: ConnectorId | null) => void;
  attachments: AttachedFile[];
  onAttachmentsChange: (f: AttachedFile[]) => void;
  projects: ProjectItem[];
  activeProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  plugins: PluginItem[];
  onTogglePlugin: (id: string) => void;
  onOpenPlans: () => void;
  onOpenVoiceMode: () => void;
}

function CommandActionRow({ act }: { act: WorkspaceActionItem; isLive?: boolean }) {
  const hasCommand = Boolean(act.command?.trim());
  const [cmdOpen, setCmdOpen] = useState(false);
  const isCodeSnippet = act.kind === 'code-exec' || (act.command || '').includes('\n');

  return (
    <div className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)]/90 overflow-hidden text-[12px]">
      <div className="flex items-start gap-2 px-2.5 py-1.5">
        {act.status === 'running' ? (
          <Loader2 className="w-3.5 h-3.5 text-sky-500 animate-spin shrink-0 mt-0.5" />
        ) : act.status === 'error' ? (
          <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
        ) : (
          <Check className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 flex-1">
          <div className="font-medium text-[var(--pplx-ink)] truncate">{act.title}</div>
          {act.detail && (
            <div className="text-[11px] text-[var(--pplx-ink-secondary)] truncate">{act.detail}</div>
          )}
        </div>
        {hasCommand && (
          <button
            type="button"
            onClick={() => setCmdOpen((v) => !v)}
            aria-expanded={cmdOpen}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 text-[11px] font-pplx-mono text-[var(--pplx-ink-secondary)] cursor-pointer shrink-0"
          >
            <Terminal className="w-3 h-3 text-[var(--pplx-accent)]" />
            <span>&lt;/&gt;</span>
            <ChevronDown className={`w-3 h-3 transition-transform ${cmdOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      {hasCommand && cmdOpen && (
        <pre className="border-t border-[var(--pplx-border)] bg-[#161513] text-[#EAE7DF] px-3 py-2 font-pplx-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap break-words m-0">
          {!isCodeSnippet && <span className="text-[#D97757] select-none">$ </span>}
          {act.command}
        </pre>
      )}
    </div>
  );
}

function ThoughtProcessDisclosure({
  durationMs,
  searchPlan,
  events = [],
  actions = [],
  workspaceSummary,
  onOpenWorkspace,
  isLive = false,
  connector,
  modelMeta,
}: {
  durationMs?: number;
  searchPlan?: SearchPlan | null;
  events?: PublicActivityEvent[];
  actions?: WorkspaceActionItem[];
  workspaceSummary?: SessionMessage['workspaceSummary'];
  onOpenWorkspace?: () => void;
  isLive?: boolean;
  connector?: ConnectorId | null;
  modelMeta?: { modelLabel: string; providerName: string; providerId: Parameters<typeof ProviderLogoIcon>[0]['provider'] };
}) {
  const [open, setOpen] = useState(false);

  const subQueries = searchPlan?.subQueries || [];
  const hasDetails =
    Boolean(searchPlan?.understanding) ||
    subQueries.length > 0 ||
    events.length > 0 ||
    actions.length > 0;

  const durationSec = durationMs ? (durationMs / 1000).toFixed(1) : null;
  const editedCount = workspaceSummary?.editedCount ?? 0;

  const triggerLabel = isLive
    ? `Activity · ${events.length + actions.length || 1} steps`
    : durationSec
    ? `Thought for ${durationSec}s`
    : editedCount > 0
    ? `Worked on ${editedCount} files`
    : 'Thought process';

  return (
    <div data-slot="thought-process-disclosure" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {hasDetails ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              data-slot="thought-disclosure-trigger"
              className="group inline-flex items-center gap-1.5 -ml-1.5 px-2 py-1 rounded-lg text-[13px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]/70 transition-colors cursor-pointer"
            >
              <span className="tabular-nums">{triggerLabel}</span>
              {connector && connector !== 'web' && (
                <span className="text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                  · @{connector}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--pplx-ink-muted)] group-hover:text-[var(--pplx-ink)] transition-transform duration-150 ${
                  open ? 'rotate-180' : ''
                }`}
              />
            </button>
          ) : (
            !isLive && (
              <div className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--pplx-ink-muted)] tabular-nums">
                <Check className="w-3.5 h-3.5" />
                <span>{durationSec ? `Thought for ${durationSec}s` : 'Completed'}</span>
                {connector && connector !== 'web' && (
                  <span className="font-pplx-mono">· @{connector}</span>
                )}
              </div>
            )
          )}

          {workspaceSummary && onOpenWorkspace && (
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:border-[var(--pplx-accent)] text-[11.5px] font-medium text-[var(--pplx-ink)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <MonitorPlay className="w-3 h-3 text-[var(--pplx-accent)]" />
              <span>Buka Workspace</span>
            </button>
          )}
        </div>

        {modelMeta && (
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--pplx-ink-secondary)]">
            <ProviderLogoIcon provider={modelMeta.providerId} className="w-3.5 h-3.5 shrink-0" />
            <span className="font-medium text-[var(--pplx-ink)]">{modelMeta.modelLabel}</span>
            <span className="text-[var(--pplx-ink-muted)]">· {modelMeta.providerName}</span>
          </div>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && hasDetails && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)]/65 px-3.5 py-3 space-y-3">
              {searchPlan?.understanding && (
                <div className="space-y-1.5">
                  <p className="text-[12.5px] leading-relaxed text-[var(--pplx-ink-secondary)]">
                    {searchPlan.understanding}
                  </p>
                  {subQueries.length > 0 && (
                    <div className="space-y-1 pt-0.5">
                      {subQueries.map((q) => (
                        <div
                          key={q}
                          className="flex items-center gap-2 text-[12px] text-[var(--pplx-ink-secondary)]"
                        >
                          <Globe className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)] shrink-0" />
                          <span className="truncate">Searched &ldquo;{q}&rdquo;</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {events.length > 0 && (
                <ol className="space-y-1.5">
                  {events.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-start justify-between gap-2 text-[12px] leading-snug"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        {ev.status === 'active' ? (
                          <Loader2 className="w-3.5 h-3.5 text-[var(--pplx-ink-secondary)] animate-spin shrink-0 mt-0.5" />
                        ) : ev.status === 'error' ? (
                          <AlertCircle className="w-3.5 h-3.5 text-[#dc2626] shrink-0 mt-0.5" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <span className="text-[var(--pplx-ink)] font-medium">{ev.label}</span>
                          {ev.detail && (
                            <span className="text-[var(--pplx-ink-secondary)]"> · {ev.detail}</span>
                          )}
                        </div>
                      </div>
                      <span className="text-[10.5px] font-pplx-mono text-[var(--pplx-ink-muted)] shrink-0">
                        {ev.phase}
                      </span>
                    </li>
                  ))}
                </ol>
              )}

              {actions.length > 0 && (
                <div className="space-y-1.5">
                  {actions.map((act) => (
                    <CommandActionRow key={act.id} act={act} isLive={isLive} />
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function WebVisualsStrip({
  images,
  onAttachWebImage,
  onNotify,
}: {
  images?: WebImageItem[];
  onAttachWebImage?: (img: WebImageItem) => void;
  onNotify?: ThreadViewProps['onNotify'];
}) {
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  if (!images || images.length === 0) return null;
  const visible = images.filter((img) => !failedUrls[img.url]).slice(0, 8);
  if (visible.length === 0) return null;

  const handleCopyPhoto = async (img: WebImageItem) => {
    try {
      const canCopyBlob =
        typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';
      if (canCopyBlob) {
        const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('cors'));
          el.src = img.url;
        }).catch(() => null);
        if (loaded && loaded.naturalWidth > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = loaded.naturalWidth;
          canvas.height = loaded.naturalHeight;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(loaded, 0, 0);
          const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
          if (blob) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            setCopiedUrl(img.url);
            window.setTimeout(() => setCopiedUrl(null), 1600);
            onNotify?.('Foto Disalin', 'Tempel langsung ke chat untuk dianalisis.', 'success');
            return;
          }
        }
      }
      await navigator.clipboard.writeText(img.url);
      setCopiedUrl(img.url);
      window.setTimeout(() => setCopiedUrl(null), 1600);
      onNotify?.('URL Foto Disalin', 'Tempel URL gambar ke kotak chat untuk dianalisis.', 'info');
    } catch {
      onNotify?.('Gagal menyalin foto', undefined, 'warning');
    }
  };

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
      {visible.map((img) => (
        <div
          key={img.url}
          data-web-image="true"
          className="group rounded-xl overflow-hidden border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:border-[var(--pplx-border-strong)] transition-colors flex flex-col"
        >
          <a
            href={img.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="block aspect-video bg-black/5 overflow-hidden"
          >
            <img
              src={img.url}
              alt={img.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setFailedUrls((prev) => ({ ...prev, [img.url]: true }))}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
            />
          </a>
          <div className="px-2.5 py-1.5 min-w-0 flex-1 flex flex-col justify-between gap-1.5">
            <div>
              <div className="text-[11.5px] font-medium text-[var(--pplx-ink)] truncate">
                {img.title}
              </div>
              <div className="text-[10.5px] font-pplx-mono text-[var(--pplx-ink-muted)] truncate">
                {img.domain}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <button
                type="button"
                onClick={() => void handleCopyPhoto(img)}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[10.5px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] cursor-pointer"
              >
                {copiedUrl === img.url ? (
                  <Check className="w-2.5 h-2.5 text-[var(--pplx-accent)] shrink-0" />
                ) : (
                  <Copy className="w-2.5 h-2.5 shrink-0" />
                )}
                <span>{copiedUrl === img.url ? 'Disalin' : 'Salin Foto'}</span>
              </button>
              {onAttachWebImage && (
                <button
                  type="button"
                  onClick={() => onAttachWebImage(img)}
                  className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded-md bg-[var(--pplx-accent-soft)] text-[#C96442] dark:text-[#E58D6E] hover:opacity-90 text-[10.5px] font-medium cursor-pointer"
                >
                  <Sparkles className="w-2.5 h-2.5 shrink-0" />
                  <span>Analisis</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function MessageGeneratedMedia({
  media,
  sessionId,
  onSaveArtifact,
  onRetryMedia,
  onCopyText,
  copiedId,
}: {
  media?: GeneratedMediaItem[];
  sessionId: string;
  onSaveArtifact?: (title: string, content: string, sessionId: string) => void;
  onRetryMedia?: (item: GeneratedMediaItem) => Promise<void>;
  onCopyText: (id: string, text: string) => void;
  copiedId: string | null;
}) {
  const [savedMediaIds, setSavedMediaIds] = useState<Record<string, boolean>>({});
  const [failedMediaIds, setFailedMediaIds] = useState<Record<string, boolean>>({});
  const [retryingIds, setRetryingIds] = useState<Record<string, boolean>>({});
  if (!media || media.length === 0) return null;

  return (
    <div className="space-y-3 mt-3">
      {media.map((item) => {
        const isRetrying = Boolean(retryingIds[item.id]);
        const isGenerating = isRetrying || item.status === 'generating';
        const isError = !isRetrying && (item.status === 'error' || failedMediaIds[item.id]);
        const hasPlayableVideo = Boolean(item.kind === 'video-spec' && item.videoUrl && !isGenerating);
        const showImgFxReveal =
          isGenerating || (!hasPlayableVideo && (Boolean(item.dataUrl) || isError));

        return (
          <div
            key={item.id}
            data-generated-media={item.kind}
            data-media-status={item.status || 'ready'}
            className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--pplx-ink)]">
                {isGenerating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--pplx-accent)] shrink-0" />
                ) : item.kind === 'video-spec' ? (
                  <Film className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
                )}
                <span>{item.model}</span>
                <span className="text-[10.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                  · {isGenerating ? 'Loading media…' : item.provider}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {!isGenerating && (item.videoUrl || item.dataUrl) && (
                  <a
                    href={item.videoUrl || item.dataUrl}
                    download={
                      item.videoUrl
                        ? `perfelynix-${item.id}.mp4`
                        : `perfelynix-${item.id}.png`
                    }
                    target={item.videoUrl ? '_blank' : undefined}
                    rel={item.videoUrl ? 'noopener noreferrer' : undefined}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium text-[var(--pplx-ink)]"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download</span>
                  </a>
                )}
                {!isGenerating && item.dataUrl && onSaveArtifact && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveArtifact(
                        `Hermes Visual: ${item.prompt.slice(0, 56)}`,
                        `![${item.prompt}](${item.dataUrl})\n\nModel: ${item.model} (${item.provider})${
                          item.videoUrl ? `\nVideo: ${item.videoUrl}` : ''
                        }`,
                        sessionId
                      );
                      setSavedMediaIds((prev) => ({ ...prev, [item.id]: true }));
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pplx-accent)] text-white text-[11.5px] font-medium hover:opacity-95 cursor-pointer"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    <span>{savedMediaIds[item.id] ? 'Saved' : 'Save Artifact'}</span>
                  </button>
                )}
              </div>
            </div>

            {hasPlayableVideo ? (
              <div className="bg-black/90 p-2 flex flex-col items-center justify-center gap-2">
                <video
                  src={item.videoUrl}
                  poster={item.dataUrl}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => {
                    if (!item.dataUrl) {
                      setFailedMediaIds((prev) => ({ ...prev, [item.id]: true }));
                    }
                  }}
                  className="w-full max-w-[600px] max-h-[360px] rounded-lg bg-black"
                />
              </div>
            ) : showImgFxReveal ? (
              <div className="bg-black/5 p-2 flex justify-center">
                <div className="w-full max-w-[560px]">
                  <ImgFxRevealSurface
                    src={isGenerating ? null : item.dataUrl}
                    alt={item.prompt}
                    aspect={16 / 9}
                    isGenerating={isGenerating}
                    isError={isError}
                    errorMessage={item.errorMessage}
                    onRetry={
                      onRetryMedia
                        ? async () => {
                            setFailedMediaIds((prev) => ({ ...prev, [item.id]: false }));
                            setRetryingIds((prev) => ({ ...prev, [item.id]: true }));
                            try {
                              await onRetryMedia(item);
                            } finally {
                              setRetryingIds((prev) => ({ ...prev, [item.id]: false }));
                            }
                          }
                        : undefined
                    }
                  />
                </div>
              </div>
            ) : null}

            <div className="p-3 space-y-2 text-[12px]">
              <div className="flex items-center justify-between gap-2 text-[var(--pplx-ink-secondary)]">
                <span className="font-pplx-mono text-[11px] truncate">
                  Prompt · {item.aspectRatio || '16:9'}
                  {item.duration ? ` · ${item.duration}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onCopyText(`media-prompt-${item.id}`, item.prompt)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer shrink-0"
                >
                  {copiedId === `media-prompt-${item.id}` ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy prompt</span>
                    </>
                  )}
                </button>
              </div>
              <p className="rounded-lg bg-[var(--pplx-bg)] border border-[var(--pplx-border)] px-2.5 py-2 text-[12px] text-[var(--pplx-ink)] leading-snug">
                {item.prompt}
              </p>
              {item.kind === 'video-spec' && item.sourceUrl && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[var(--pplx-ink-secondary)]">
                    {hasPlayableVideo
                      ? 'Video scraped & playable directly in chat'
                      : `Prepared for ${item.engine || 'Upsampler Video Scrape'}`}
                  </span>
                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--pplx-accent)] hover:underline"
                  >
                    <span>Source Video</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MessageAttachments({ files }: { files?: AttachedFile[] }) {
  if (!files || files.length === 0) return null;
  return (
    <div className="flex flex-wrap justify-end gap-2 mb-2">
      {files.map((file) => {
        const kind = file.kind || classifyAttachmentKind(file.mimeType, file.name);
        if (kind === 'image' && (file.previewUrl || file.base64Data)) {
          const src = file.previewUrl || `data:${file.mimeType};base64,${file.base64Data}`;
          return (
            <div
              key={file.id}
              data-bubble-attachment="image"
              className="rounded-xl overflow-hidden border border-black/10 bg-white shadow-xs max-w-[200px]"
            >
              <img src={src} alt={file.name} className="w-full max-h-36 object-cover" />
              <div className="px-2 py-1 text-[10.5px] font-pplx-mono text-[var(--pplx-ink-secondary)] truncate">
                {file.name}
              </div>
            </div>
          );
        }
        if (kind === 'video') {
          return (
            <div
              key={file.id}
              data-bubble-attachment="video"
              className="rounded-xl overflow-hidden border border-violet-300/60 bg-violet-50/90 max-w-[240px]"
            >
              {file.previewUrl ? (
                <video src={file.previewUrl} controls className="w-full max-h-40 bg-black" />
              ) : null}
              <div className="px-2.5 py-1.5 flex items-center gap-1.5 text-[11.5px] text-violet-900">
                <Film className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-medium">{file.name}</span>
                <span className="text-[10px] font-pplx-mono shrink-0">
                  {file.durationSec ? `${file.durationSec}s` : formatBytes(file.size)}
                </span>
              </div>
            </div>
          );
        }
        if (kind === 'txt') {
          return (
            <div
              key={file.id}
              data-bubble-attachment="txt"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#d97757]/35 bg-[#fdf4ef] text-[12px] text-[#1F1E1C]"
            >
              <FileText className="w-3.5 h-3.5 text-[#d97757] shrink-0" />
              <span className="font-medium truncate max-w-[160px]">{file.name}</span>
              <span className="text-[10px] font-pplx-mono text-[#b3583b]">
                TXT{file.lineCount ? ` · ${file.lineCount}L` : ''}
              </span>
            </div>
          );
        }
        if (kind === 'code') {
          return (
            <div
              key={file.id}
              data-bubble-attachment="code"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-sky-300/60 bg-sky-50 text-[12px] text-sky-950"
            >
              <FileCode2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              <span className="font-medium truncate max-w-[160px]">{file.name}</span>
            </div>
          );
        }
        return (
          <div
            key={file.id}
            data-bubble-attachment="document"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--pplx-border)] bg-white text-[12px] text-[var(--pplx-ink)]"
          >
            <Paperclip className="w-3.5 h-3.5 text-[var(--pplx-ink-secondary)] shrink-0" />
            <span className="truncate max-w-[160px]">{file.name}</span>
          </div>
        );
      })}
    </div>
  );
}

const SettledThreadMessage = React.memo(function SettledThreadMessage({
  msg,
  sessionId,
  hasWorkspace,
  answerFont,
  copiedId,
  savedDiagramIds,
  onMarkDiagramSaved,
  onCopyText,
  onDownloadFile,
  onCitationClick,
  onAttachWebImage,
  onToggleWorkspacePane,
  onOpenWorkspaceStarter,
  onSaveDiagramArtifact,
  onSaveTextArtifact,
  onSubmitFollowUp,
  onOpenCodeInWorkspace,
  onRetryMedia,
  onNotify,
  onFeedback,
  onFork,
  onRewrite,
}: {
  msg: SessionMessage;
  sessionId: string;
  hasWorkspace: boolean;
  answerFont: 'sans' | 'serif';
  copiedId: string | null;
  savedDiagramIds: Record<string, boolean>;
  onMarkDiagramSaved: (key: string) => void;
  onCopyText: (id: string, text: string) => void;
  onDownloadFile: (filename: string, content: string, mime: string) => void;
  onCitationClick: (sourceNum: number) => void;
  onAttachWebImage: (img: WebImageItem) => void;
  onToggleWorkspacePane?: (open?: boolean) => void;
  onOpenWorkspaceStarter?: () => void;
  onSaveDiagramArtifact: (title: string, svg: string, sessionId: string) => void;
  onSaveTextArtifact?: (title: string, content: string, sessionId: string) => void;
  onSubmitFollowUp: (overrideQuery?: string) => void;
  onOpenCodeInWorkspace?: (block: RichCodeBlock) => void;
  onRetryMedia?: (item: GeneratedMediaItem) => Promise<void>;
  onNotify?: ThreadViewProps['onNotify'];
  onFeedback: (messageId: string, feedback: 'up' | 'down') => void;
  onFork: (query: string) => void;
  onRewrite: (query: string) => void;
}) {
  const markdownWithCitations = useMemo(
    () => linkifyCitations(autoLinkifyBareUrls(msg.answer), msg.sources.length),
    [msg.answer, msg.sources.length]
  );
  const interleaved = useMemo(
    () => buildInterleavedAnswerSegments(markdownWithCitations, msg.richBlocks),
    [markdownWithCitations, msg.richBlocks]
  );
  const providerMeta = useMemo(
    () => resolveProviderMeta(msg.modelUsed || msg.model),
    [msg.modelUsed, msg.model]
  );
  const hasRichGallery = Boolean(msg.richBlocks?.some((b) => b.type === 'image_gallery'));

  const markdownComponents = useMemo(
    () => ({
      h1: ({ children }: { children?: React.ReactNode }) => (
        <h1 className="text-[22px] font-semibold tracking-tight mt-5 mb-2 text-[var(--pplx-ink)]">
          {children}
        </h1>
      ),
      h2: ({ children }: { children?: React.ReactNode }) => (
        <h2 className="text-[18px] font-semibold tracking-tight mt-5 mb-2 text-[var(--pplx-ink)]">
          {children}
        </h2>
      ),
      h3: ({ children }: { children?: React.ReactNode }) => (
        <h3 className="text-[16px] font-semibold mt-4 mb-1.5 text-[var(--pplx-ink)]">
          {children}
        </h3>
      ),
      p: ({ children }: { children?: React.ReactNode }) => <p className="mb-3 last:mb-0">{children}</p>,
      ul: ({ children }: { children?: React.ReactNode }) => (
        <ul className="list-disc pl-5 space-y-1.5 mb-3">{children}</ul>
      ),
      ol: ({ children }: { children?: React.ReactNode }) => (
        <ol className="list-decimal pl-5 space-y-1.5 mb-3">{children}</ol>
      ),
      li: ({ children }: { children?: React.ReactNode }) => <li className="leading-relaxed">{children}</li>,
      code: ({ className, children }: { className?: string; children?: React.ReactNode }) => {
        const isBlock = Boolean(className);
        return isBlock ? (
          <pre className="rounded-xl bg-[var(--pplx-surface-soft)] border border-[var(--pplx-border)] p-3.5 overflow-x-auto text-[13px] font-pplx-mono my-3">
            <code>{children}</code>
          </pre>
        ) : (
          <code className="px-1.5 py-0.5 rounded bg-[var(--pplx-surface-soft)] font-pplx-mono text-[13px]">
            {children}
          </code>
        );
      },
      table: ({ children }: { children?: React.ReactNode }) => (
        <div className="overflow-x-auto my-3 rounded-xl border border-[var(--pplx-border)]">
          <table className="w-full text-[13.5px] border-collapse">{children}</table>
        </div>
      ),
      th: ({ children }: { children?: React.ReactNode }) => (
        <th className="bg-[var(--pplx-surface-soft)] text-left font-semibold px-3 py-2 border-b border-[var(--pplx-border)]">
          {children}
        </th>
      ),
      td: ({ children }: { children?: React.ReactNode }) => (
        <td className="px-3 py-2 border-b border-[var(--pplx-border)]">{children}</td>
      ),
      a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
        if (href?.startsWith('#citation-')) {
          const num = Number(href.replace('#citation-', ''));
          const matchedSource = msg.sources[num - 1];
          if (matchedSource) {
            return (
              <WebSearchCitation
                source={toWebSearchSources([matchedSource])[0]}
                index={num}
                linked={false}
                onClick={() => onCitationClick(num)}
                className="mx-0.5 cursor-pointer"
              />
            );
          }
          return (
            <button
              type="button"
              onClick={() => onCitationClick(num)}
              className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 mx-0.5 rounded-full bg-[var(--pplx-surface-soft)] hover:bg-[var(--pplx-accent-soft)] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-accent)] text-[11px] font-pplx-mono align-baseline cursor-pointer transition-colors"
            >
              {num}
            </button>
          );
        }
        const safeHref = sanitizeRichUrl(href);
        if (!safeHref) return <span>{children}</span>;
        return (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--pplx-accent)] underline underline-offset-2 hover:opacity-80"
          >
            {children}
          </a>
        );
      },
    }),
    [msg.sources, onCitationClick]
  );

  return (
    <article className="space-y-4 animate-pplx-enter">
      {/* Right-aligned query bubble + attachments */}
      <div className="flex flex-col items-end">
        <MessageAttachments files={msg.attachments} />
        <div className="max-w-[85%] rounded-2xl bg-[var(--pplx-surface-soft)] px-4 py-2.5 text-[15px] text-[var(--pplx-ink)] leading-snug">
          {msg.query}
        </div>
      </div>

      {/* Settled single-line Thought disclosure & Collapsible WebSearch Sources */}
      <div className="space-y-2">
        <ThoughtProcessDisclosure
          durationMs={msg.durationMs}
          searchPlan={msg.searchPlan}
          events={msg.activityEvents}
          actions={msg.workspaceActions}
          workspaceSummary={msg.workspaceSummary}
          onOpenWorkspace={
            hasWorkspace ? () => onToggleWorkspacePane?.(true) : onOpenWorkspaceStarter
          }
          connector={msg.connector}
          modelMeta={providerMeta}
        />

        {msg.sources.length > 0 && (
          <WebSearch
            status="done"
            label={`Telah menelusuri web · ${msg.sources.length} sumber`}
            sources={toWebSearchSources(msg.sources)}
            defaultOpen={false}
            className="w-full"
          />
        )}

        {msg.webImages && msg.webImages.length > 0 && !hasRichGallery && (
          <WebVisualsStrip
            images={msg.webImages.slice(0, 4)}
            onAttachWebImage={onAttachWebImage}
            onNotify={onNotify}
          />
        )}
      </div>

      {/* Interleaved Answer Markdown & Inline Multimodal Rich Blocks */}
      <div
        className={`leading-[1.68] text-[var(--pplx-ink)] space-y-3 ${
          answerFont === 'serif' ? 'font-pplx-serif text-[17.5px]' : 'text-[15.5px]'
        }`}
      >
        {interleaved.segments.map((seg, sIdx) =>
          seg.kind === 'markdown' ? (
            <ReactMarkdown
              key={`seg-md-${msg.id}-${sIdx}`}
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={markdownComponents}
            >
              {seg.text}
            </ReactMarkdown>
          ) : (
            <RichBlocksRenderer
              key={`seg-blk-${msg.id}-${seg.block.id}-${sIdx}`}
              blocks={[seg.block]}
              onSaveDiagramArtifact={(title, svg) => onSaveDiagramArtifact(title, svg, sessionId)}
              onSaveTextArtifact={
                onSaveTextArtifact
                  ? (title, content) => onSaveTextArtifact(title, content, sessionId)
                  : undefined
              }
              onFollowUpQuery={onSubmitFollowUp}
              onOpenCodeInWorkspace={onOpenCodeInWorkspace}
              onAttachWebImage={onAttachWebImage}
              onNotify={onNotify}
            />
          )
        )}
      </div>

      {/* Generated Editorial SVG Diagram Card */}
      {msg.diagramSvg && (
        <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden mt-3">
          <div className="flex items-center justify-between px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
            <span className="text-[12.5px] font-medium text-[var(--pplx-ink)]">Schematic Diagram</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onSaveDiagramArtifact(msg.query.slice(0, 80), msg.diagramSvg || '', sessionId);
                  onMarkDiagramSaved(msg.id);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
                <span>{savedDiagramIds[msg.id] ? 'Saved' : 'Save Artifact'}</span>
              </button>
              <button
                type="button"
                onClick={() => onDownloadFile('diagram.svg', msg.diagramSvg || '', 'image/svg+xml')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>SVG</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onDownloadFile(
                    'diagram.html',
                    wrapDiagramAsStandaloneHtml(msg.query, msg.diagramSvg || ''),
                    'text/html'
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>HTML</span>
              </button>
            </div>
          </div>
          <div
            className="p-4 overflow-x-auto bg-[#fcfcf9]"
            dangerouslySetInnerHTML={{ __html: msg.diagramSvg }}
          />
        </div>
      )}

      {/* Trailing Multimodal Rich Blocks */}
      {interleaved.trailingBlocks.length > 0 && (
        <RichBlocksRenderer
          blocks={interleaved.trailingBlocks}
          onSaveDiagramArtifact={(title, svg) => onSaveDiagramArtifact(title, svg, sessionId)}
          onSaveTextArtifact={
            onSaveTextArtifact
              ? (title, content) => onSaveTextArtifact(title, content, sessionId)
              : undefined
          }
          onFollowUpQuery={onSubmitFollowUp}
          onOpenCodeInWorkspace={onOpenCodeInWorkspace}
          onAttachWebImage={onAttachWebImage}
          onNotify={onNotify}
        />
      )}

      <MessageGeneratedMedia
        media={msg.generatedMedia}
        sessionId={sessionId}
        onSaveArtifact={onSaveTextArtifact}
        onRetryMedia={onRetryMedia}
        onCopyText={onCopyText}
        copiedId={copiedId}
      />

      {msg.sources.length > 0 && (
        <div className="lg:hidden flex flex-wrap gap-1.5 pt-1">
          {msg.sources.slice(0, 6).map((src) => (
            <a
              key={src.id}
              href={src.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[12px] text-[var(--pplx-ink)]"
            >
              <img src={src.faviconUrl} alt="" className="w-3.5 h-3.5 rounded-sm" />
              <span className="truncate max-w-[140px]">{src.domain}</span>
            </a>
          ))}
        </div>
      )}

      {/* Action Toolbar */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onCopyText(msg.id, msg.answer)}
            aria-label="Copy answer"
            title="Copy"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            {copiedId === msg.id ? (
              <Check className="w-4 h-4 text-[var(--pplx-accent)]" />
            ) : (
              <Copy className="w-4 h-4" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={() => onFeedback(msg.id, 'up')}
            aria-label="Helpful"
            className={`p-1.5 rounded-lg cursor-pointer ${
              msg.feedback === 'up'
                ? 'text-[var(--pplx-accent)] bg-[var(--pplx-accent-soft)]'
                : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
            }`}
          >
            <ThumbsUp className="w-4 h-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => onFeedback(msg.id, 'down')}
            aria-label="Not helpful"
            className={`p-1.5 rounded-lg cursor-pointer ${
              msg.feedback === 'down'
                ? 'text-red-600 bg-red-50'
                : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
            }`}
          >
            <ThumbsDown className="w-4 h-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => onFork(msg.query)}
            aria-label="Fork thread"
            title="Branch new thread"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <GitFork className="w-4 h-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => onRewrite(msg.query)}
            aria-label="Rewrite"
            title="Rewrite answer"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          {onSaveTextArtifact && (
            <button
              type="button"
              onClick={() => {
                onSaveTextArtifact(msg.query.slice(0, 80), msg.answer, sessionId);
                onMarkDiagramSaved(`txt-${msg.id}`);
              }}
              aria-label="Save brief to Artifacts"
              title="Save brief to Artifacts"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[12px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-accent)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{savedDiagramIds[`txt-${msg.id}`] ? 'Saved' : 'Save brief'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Related Questions */}
      {msg.relatedQuestions.length > 0 && (
        <div className="pt-3 border-t border-[var(--pplx-border)]">
          <div className="text-[12.5px] font-medium text-[var(--pplx-ink-secondary)] mb-2">Related</div>
          <div className="divide-y divide-[var(--pplx-border)]">
            {msg.relatedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onSubmitFollowUp(q)}
                className="w-full flex items-center justify-between py-2.5 text-left text-[14px] text-[var(--pplx-ink)] hover:text-[var(--pplx-accent)] transition-colors cursor-pointer group"
              >
                <span>{q}</span>
                <Plus className="w-4 h-4 text-[var(--pplx-ink-muted)] group-hover:text-[var(--pplx-accent)] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
});

export function ThreadView({
  session,
  streamingQuery,
  streamingAnswer,
  streamingActivityEvents = [],
  streamingMedia = [],
  streamingAttachments = [],
  streamingSteps,
  streamingSources = [],
  streamingSearchPlan = null,
  streamingWorkspaceActions = [],
  streamingWebImages = [],
  streamingRichBlocks = [],
  streamingModelMeta = null,
  streamingError,
  isStreaming,
  answerFont = 'sans',
  user,
  workspacePaneOpen = false,
  onToggleWorkspacePane,
  onUpdateWorkspace,
  onCreateWorkspaceTab,
  onOpenCodeInWorkspace,
  onOpenWorkspaceStarter,
  onDuplicateWorkspaceToNewTask,
  onAddWorkspaceToProject,
  onEditElementWithAi,
  onRetryMedia,
  onNotify,
  onBackHome,
  onOpenMobileSidebar,
  onOpenAuth,
  onRequireAuth,
  onOpenShare,
  onFeedback,
  onRewrite,
  onFork,
  onSaveDiagramArtifact,
  onSaveTextArtifact,
  followUpValue,
  onFollowUpChange,
  onSubmitFollowUp,
  onStopStreaming,
  mode,
  onModeChange,
  model,
  onModelChange,
  hermesSubModel,
  onHermesSubModelChange,
  capability = 'auto',
  onCapabilityChange,
  effort = 'light',
  onEffortChange,
  incognito = false,
  connector,
  onConnectorChange,
  attachments,
  onAttachmentsChange,
  projects,
  activeProjectId,
  onSelectProject,
  plugins,
  onTogglePlugin,
  onOpenPlans,
  onOpenVoiceMode,
}: ThreadViewProps) {
  const [activeTab, setActiveTab] = useState<'answer' | 'links' | 'images'>('answer');
  const [sourcesDrawerOpen, setSourcesDrawerOpen] = useState(true);
  const [highlightedSourceId, setHighlightedSourceId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedDiagramIds, setSavedDiagramIds] = useState<Record<string, boolean>>({});
  const [topMenuOpen, setTopMenuOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const prevSessionIdRef = useRef<string | null>(null);
  const prevStreamingQueryRef = useRef<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);

  const syncScrollDownIndicator = (el: HTMLDivElement) => {
    const nearBottom = shouldAutoFollowScroll({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    const isScrollable = el.scrollHeight > el.clientHeight + 160;
    setShowScrollDown(!nearBottom && isScrollable);
    return nearBottom;
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (prevSessionIdRef.current !== session.id) {
      prevSessionIdRef.current = session.id;
      userScrolledUpRef.current = false;
      if (!isStreaming) {
        el.scrollTop = 0;
        lastScrollTopRef.current = 0;
        window.requestAnimationFrame(() => {
          if (scrollContainerRef.current) {
            syncScrollDownIndicator(scrollContainerRef.current);
          }
        });
      }
    }
  }, [session.id, isStreaming]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (isStreaming && streamingQuery && prevStreamingQueryRef.current !== streamingQuery) {
      prevStreamingQueryRef.current = streamingQuery;
      userScrolledUpRef.current = false;
      setShowScrollDown(false);
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      lastScrollTopRef.current = el.scrollTop;
    } else if (!isStreaming) {
      prevStreamingQueryRef.current = null;
      window.requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          syncScrollDownIndicator(scrollContainerRef.current);
        }
      });
    }
  }, [isStreaming, streamingQuery]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !isStreaming) return;
    if (
      !userScrolledUpRef.current &&
      shouldAutoFollowScroll({
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        threshold: 180,
      })
    ) {
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
      setShowScrollDown(false);
    } else {
      syncScrollDownIndicator(el);
    }
  }, [
    isStreaming,
    streamingAnswer,
    streamingActivityEvents.length,
    streamingRichBlocks.length,
    streamingMedia.length,
    streamingSources.length,
  ]);

  const latestMessage = session.messages[session.messages.length - 1] || null;
  const allSources = useMemo(() => {
    const combined = [
      ...session.messages.flatMap((m) => (Array.isArray(m.sources) ? m.sources : [])),
      ...(isStreaming && Array.isArray(streamingSources) ? streamingSources : []),
    ];
    const seen = new Set<string>();
    return combined.filter((src) => {
      if (!src?.url || seen.has(src.url)) return false;
      seen.add(src.url);
      return true;
    });
  }, [session.messages, isStreaming, streamingSources]);
  const diagramMessages = session.messages.filter((m) => Boolean(m.diagramSvg));
  const generatedMediaItems = session.messages.flatMap((m) => m.generatedMedia || []);
  const allWebImages = useMemo(() => {
    const combined = [
      ...session.messages.flatMap((m) => (Array.isArray(m.webImages) ? m.webImages : [])),
      ...(isStreaming && Array.isArray(streamingWebImages) ? streamingWebImages : []),
    ];
    const seen = new Set<string>();
    return combined.filter((img) => {
      if (!img?.url || seen.has(img.url)) return false;
      seen.add(img.url);
      return true;
    });
  }, [session.messages, isStreaming, streamingWebImages]);

  const copyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCitationClick = (sourceNum: number) => {
    setSourcesDrawerOpen(true);
    setHighlightedSourceId(sourceNum);
    const el = document.getElementById(`source-card-${sourceNum}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    window.setTimeout(() => setHighlightedSourceId(null), 2200);
  };

  const handleAttachWebImage = (img: WebImageItem) => {
    const attachment: AttachedFile = {
      id: `web-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${img.domain || 'web'}-image.jpg`,
      mimeType: 'image/jpeg',
      size: 0,
      kind: 'image',
      previewUrl: img.url,
    };
    onAttachmentsChange([...attachments, attachment].slice(0, 4));
    onNotify?.('Foto Ditambahkan', 'Gambar siap dilampirkan ke chat.', 'success');
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--pplx-bg)]">
      {/* Top Thread Header */}
      <header className="h-12 shrink-0 border-b border-[var(--pplx-border)] px-2.5 sm:px-4 flex items-center justify-between gap-2 bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-1.5 sm:gap-4 min-w-0 flex-1">
          {onOpenMobileSidebar && (
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              aria-label="Open navigation"
              className="md:hidden shrink-0 p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] transition-colors cursor-pointer"
            >
              <KimiSidebarRailIcon className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to home"
            className="shrink-0 p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <nav
            aria-label="Result tabs"
            className="flex items-center gap-0.5 sm:gap-1 h-12 min-w-0 overflow-x-auto [scrollbar-width:none]"
          >
            <button
              type="button"
              onClick={() => setActiveTab('answer')}
              className={`shrink-0 h-full inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 text-[12px] sm:text-[13.5px] font-medium border-b-2 transition-colors cursor-pointer ${
                activeTab === 'answer'
                  ? 'border-[var(--pplx-ink)] text-[var(--pplx-ink)]'
                  : 'border-transparent text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              <PerfelynixLogoMark className="w-3.5 h-3.5 shrink-0" animated={false} interactive={false} />
              <span>Answer</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('links')}
              className={`shrink-0 h-full inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 text-[12px] sm:text-[13.5px] font-medium border-b-2 transition-colors cursor-pointer ${
                activeTab === 'links'
                  ? 'border-[var(--pplx-ink)] text-[var(--pplx-ink)]'
                  : 'border-transparent text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>Links</span>
              {allSources.length > 0 && (
                <span className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                  {allSources.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('images')}
              className={`shrink-0 h-full inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 text-[12px] sm:text-[13.5px] font-medium border-b-2 transition-colors cursor-pointer ${
                activeTab === 'images'
                  ? 'border-[var(--pplx-ink)] text-[var(--pplx-ink)]'
                  : 'border-transparent text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>Images</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 relative shrink-0">
          {session.workspace ? (
            <button
              type="button"
              onClick={() => onToggleWorkspacePane?.()}
              data-workspace-toggle="true"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[12px] sm:text-[12.5px] font-medium transition-colors cursor-pointer ${
                workspacePaneOpen
                  ? 'border-[var(--pplx-accent)] bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)]'
                  : 'border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[var(--pplx-ink)] hover:border-[var(--pplx-border-strong)]'
              }`}
            >
              <MonitorPlay className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Workspace</span>
              <span className="font-pplx-mono text-[10.5px] opacity-80">
                {session.workspace.files.length}
              </span>
            </button>
          ) : onOpenWorkspaceStarter ? (
            <button
              type="button"
              onClick={onOpenWorkspaceStarter}
              data-workspace-starter="true"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[12px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] cursor-pointer"
            >
              <PanelRightOpen className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
              <span>Workspace Studio</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setSourcesDrawerOpen((v) => !v)}
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[12.5px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] cursor-pointer"
          >
            <span>Sources</span>
            <span className="font-pplx-mono text-[11px]">{allSources.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setTopMenuOpen((v) => !v)}
            aria-label="Thread options"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {topMenuOpen && latestMessage && (
            <div className="absolute right-16 top-10 z-40 w-44 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-lg py-1 animate-pplx-enter">
              <button
                type="button"
                onClick={() => {
                  const md = session.messages
                    .map((m) => `## ${m.query}\n\n${m.answer}`)
                    .join('\n\n---\n\n');
                  copyText('thread-md', md);
                  setTopMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-[13px] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                Copy as Markdown
              </button>
              <button
                type="button"
                onClick={() => {
                  onRewrite(latestMessage.query);
                  setTopMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-[13px] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                Rewrite last answer
              </button>
            </div>
          )}

          {latestMessage && (
            <button
              type="button"
              onClick={() => onOpenShare(latestMessage)}
              aria-label="Share"
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] sm:text-[13px] font-medium transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Share</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content + Collapsible Sources Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div
          data-slot="thread-left-column"
          className="relative flex-1 min-w-0 min-h-0 flex flex-col"
        >
          <div className="relative flex-1 min-h-0 flex">
            <div
              ref={scrollContainerRef}
              data-slot="thread-scroll-container"
            onWheel={(e) => {
              if (e.deltaY < 0) {
                userScrolledUpRef.current = true;
              }
            }}
            onScroll={(e) => {
              const el = e.currentTarget;
              const nearBottom = syncScrollDownIndicator(el);
              if (el.scrollTop + 4 < lastScrollTopRef.current && !nearBottom) {
                userScrolledUpRef.current = true;
              } else if (nearBottom) {
                userScrolledUpRef.current = false;
              }
              lastScrollTopRef.current = el.scrollTop;
            }}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-8 pt-6 pb-8"
          >
            <div className="max-w-[740px] mx-auto">
            {activeTab === 'answer' && (
              <div className="space-y-8">
                {session.messages.map((msg) => (
                  <SettledThreadMessage
                    key={msg.id}
                    msg={msg}
                    sessionId={session.id}
                    hasWorkspace={Boolean(session.workspace)}
                    answerFont={answerFont}
                    copiedId={copiedId}
                    savedDiagramIds={savedDiagramIds}
                    onMarkDiagramSaved={(k) =>
                      setSavedDiagramIds((prev) => ({ ...prev, [k]: true }))
                    }
                    onCopyText={copyText}
                    onDownloadFile={downloadFile}
                    onCitationClick={handleCitationClick}
                    onAttachWebImage={handleAttachWebImage}
                    onToggleWorkspacePane={onToggleWorkspacePane}
                    onOpenWorkspaceStarter={onOpenWorkspaceStarter}
                    onSaveDiagramArtifact={onSaveDiagramArtifact}
                    onSaveTextArtifact={onSaveTextArtifact}
                    onSubmitFollowUp={onSubmitFollowUp}
                    onOpenCodeInWorkspace={onOpenCodeInWorkspace}
                    onRetryMedia={onRetryMedia}
                    onNotify={onNotify}
                    onFeedback={onFeedback}
                    onFork={onFork}
                    onRewrite={onRewrite}
                  />
                ))}

                {/* Active Streaming or Error Turn */}
                {(isStreaming || streamingError) && streamingQuery && (
                  <article className="space-y-4 animate-pplx-enter">
                    <div className="flex flex-col items-end">
                      <MessageAttachments files={streamingAttachments} />
                      <div className="max-w-[85%] rounded-2xl bg-[var(--pplx-surface-soft)] px-4 py-2.5 text-[15px] text-[var(--pplx-ink)] leading-snug">
                        {streamingQuery}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <AiStatus
                          state={mapStepToAiStatus(streamingSteps[streamingSteps.length - 1], {
                            isStreaming,
                            hasError: Boolean(streamingError),
                          })}
                          label={streamingSteps[streamingSteps.length - 1] || undefined}
                          detail={streamingError || undefined}
                          className="h-7 text-[13.5px]"
                        />
                      </div>
                      {streamingModelMeta && (() => {
                        const liveMeta = resolveProviderMeta(streamingModelMeta.modelUsed);
                        return (
                          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--pplx-ink-secondary)]">
                            <ProviderLogoIcon provider={liveMeta.providerId} className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-medium text-[var(--pplx-ink)]">{liveMeta.modelLabel}</span>
                            <span className="text-[var(--pplx-ink-muted)]">· {liveMeta.providerName}</span>
                          </div>
                        );
                      })()}
                    </div>

                    {(streamingSearchPlan ||
                      streamingWorkspaceActions.length > 0 ||
                      streamingActivityEvents.length > 0) && (
                      <ThoughtProcessDisclosure
                        searchPlan={streamingSearchPlan}
                        events={streamingActivityEvents}
                        actions={streamingWorkspaceActions}
                        isLive={isStreaming}
                      />
                    )}

                    {streamingSources.length > 0 && (
                      <WebSearch
                        status={isStreaming ? 'searching' : 'done'}
                        label={
                          isStreaming
                            ? `Menelusuri web · ${streamingSources.length} sumber`
                            : `Telah menelusuri web · ${streamingSources.length} sumber`
                        }
                        query={streamingQuery}
                        sources={toWebSearchSources(streamingSources)}
                        defaultOpen={false}
                        className="w-full"
                      />
                    )}

                    {streamingWebImages.length > 0 &&
                      !streamingRichBlocks.some((b) => b.type === 'image_gallery') && (
                        <WebVisualsStrip
                          images={streamingWebImages.slice(0, 4)}
                          onAttachWebImage={handleAttachWebImage}
                          onNotify={onNotify}
                        />
                      )}

                    {streamingAnswer && (
                      <div
                        className={`leading-[1.68] text-[var(--pplx-ink)] ${
                          answerFont === 'serif' ? 'font-pplx-serif text-[17.5px]' : 'text-[15.5px]'
                        }`}
                      >
                        <StreamingResponse
                          text={streamingAnswer}
                          status={isStreaming ? 'streaming' : 'done'}
                          ink="#C96442"
                          actions={false}
                        />
                      </div>
                    )}

                    {streamingRichBlocks.length > 0 && (
                      <RichBlocksRenderer
                        blocks={streamingRichBlocks}
                        onSaveDiagramArtifact={(title, svg) =>
                          onSaveDiagramArtifact(title, svg, session.id)
                        }
                        onSaveTextArtifact={
                          onSaveTextArtifact
                            ? (title, content) => onSaveTextArtifact(title, content, session.id)
                            : undefined
                        }
                        onFollowUpQuery={onSubmitFollowUp}
                        onOpenCodeInWorkspace={onOpenCodeInWorkspace}
                        onAttachWebImage={handleAttachWebImage}
                        onNotify={onNotify}
                      />
                    )}

                    <MessageGeneratedMedia
                      media={streamingMedia}
                      sessionId={session.id}
                      onSaveArtifact={onSaveTextArtifact}
                      onRetryMedia={onRetryMedia}
                      onCopyText={copyText}
                      copiedId={copiedId}
                    />
                  </article>
                )}

                {streamingError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-800 flex items-center justify-between gap-3">
                    <span>{streamingError}</span>
                    {streamingQuery && (
                      <button
                        type="button"
                        onClick={() => onRewrite(streamingQuery)}
                        className="px-3 py-1 rounded-lg bg-white border border-red-200 text-[12.5px] font-medium text-red-800 hover:bg-red-100 shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'links' && (
              <div className="space-y-3">
                <h2 className="text-[15px] font-semibold text-[var(--pplx-ink)]">
                  Grounded Sources ({allSources.length})
                </h2>
                {allSources.length === 0 ? (
                  <p className="text-[13.5px] text-[var(--pplx-ink-secondary)]">
                    No web links were attached to this thread yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {allSources.map((src) => (
                      <a
                        key={`${src.id}-${src.url}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-3.5 hover:border-[var(--pplx-border-strong)] transition-colors flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[13.5px] font-medium text-[var(--pplx-ink)] line-clamp-2">
                            {src.title}
                          </div>
                          <ExternalLink className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)] shrink-0 mt-0.5" />
                        </div>
                        <div className="flex items-center gap-2 text-[12px] text-[var(--pplx-ink-secondary)]">
                          <img src={src.faviconUrl} alt="" className="w-3.5 h-3.5 rounded-sm" />
                          <span className="truncate">{src.domain}</span>
                          <span className="ml-auto font-pplx-mono text-[11px] text-[var(--pplx-ink-muted)]">
                            [{src.id}]
                          </span>
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'images' && (
              <div className="space-y-4">
                <h2 className="text-[15px] font-semibold text-[var(--pplx-ink)]">
                  Visual Deliverables, Web Images &amp; Diagrams (
                  {allWebImages.length + generatedMediaItems.length + diagramMessages.length})
                </h2>
                {allWebImages.length === 0 &&
                generatedMediaItems.length === 0 &&
                diagramMessages.length === 0 ? (
                  <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-6 text-center">
                    <p className="text-[13.5px] text-[var(--pplx-ink-secondary)]">
                      Ask perfelyniX&#39;s to research visual topics, generate an image, or create an architecture diagram and visuals will render here automatically.
                    </p>
                  </div>
                ) : (
                  <>
                    {allWebImages.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[12px] font-medium text-[var(--pplx-ink-secondary)]">
                          Open Web Images ({allWebImages.length})
                        </div>
                        <WebVisualsStrip
                          images={allWebImages}
                          onAttachWebImage={handleAttachWebImage}
                          onNotify={onNotify}
                        />
                      </div>
                    )}
                    <MessageGeneratedMedia
                      media={generatedMediaItems}
                      sessionId={session.id}
                      onSaveArtifact={onSaveTextArtifact}
                      onRetryMedia={onRetryMedia}
                      onCopyText={copyText}
                      copiedId={copiedId}
                    />
                    {diagramMessages.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 overflow-x-auto"
                      >
                        <div className="text-[13px] font-medium mb-2">{m.query}</div>
                        <div dangerouslySetInnerHTML={{ __html: m.diagramSvg || '' }} />
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          </div>

          {showScrollDown && (
            <button
              type="button"
              data-scroll-to-bottom="true"
              aria-label="Scroll to bottom"
              onClick={() => {
                const el = scrollContainerRef.current;
                if (!el) return;
                userScrolledUpRef.current = false;
                el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                setShowScrollDown(false);
              }}
              className="absolute bottom-4 right-5 z-30 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] text-[var(--pplx-ink)] shadow-lg hover:bg-[var(--pplx-surface-soft)] text-[12px] font-medium transition-all cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
              <span>Ke bawah</span>
            </button>
          )}
          </div>

          {/* Bottom Follow-Up Dock: Strictly inside left chat column so it never clips under Sources/Workspace */}
          <div
            data-slot="thread-followup-dock"
            className="relative z-40 shrink-0 overflow-visible px-3 sm:px-8 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 bg-[var(--pplx-bg)] border-t border-[var(--pplx-border)]/50"
          >
            <div className="max-w-[740px] mx-auto space-y-2.5 overflow-visible">
              {session.workspace && (
                <button
                  type="button"
                  onClick={() => onToggleWorkspacePane?.(!workspacePaneOpen)}
                  data-workspace-mini-bar="true"
                  className="w-full flex items-center justify-between gap-3 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:border-[var(--pplx-border-strong)] px-3 py-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-11 h-7 rounded-md border border-[var(--pplx-border)] bg-[#191816] flex flex-col justify-center px-1.5 gap-0.5 shrink-0">
                      <div className="h-1 w-5 rounded-full bg-[#C96442]" />
                      <div className="h-1 w-7 rounded-full bg-white/30" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--pplx-ink)] truncate">
                        <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <span className="truncate">{session.workspace.name}</span>
                      </div>
                      <div className="text-[11px] text-[var(--pplx-ink-muted)] truncate">
                        {isStreaming
                          ? 'Sedang bekerja di workspace…'
                          : `${session.workspace.files.length} file · ${
                              workspacePaneOpen ? 'Panel kanan terbuka' : 'Klik untuk buka pratinjau & editor'
                            }`}
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium text-[var(--pplx-ink)] shrink-0">
                    <MonitorPlay className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
                    <span>{workspacePaneOpen ? 'Tutup Panel' : 'Buka Pratinjau'}</span>
                  </span>
                </button>
              )}

              {!user && (
                <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] px-3.5 sm:px-4 py-2 flex items-center justify-between gap-3">
                  <span className="text-[12.5px] sm:text-[13.5px] font-medium text-[var(--pplx-ink)]">
                    Sign in to save history &amp; unlock unlimited chat + tools
                  </span>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="px-3 py-1 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] font-medium transition-colors cursor-pointer shrink-0"
                  >
                    Sign in
                  </button>
                </div>
              )}

              <SearchComposer
                compact
                placeholder="Ask a follow-up"
                value={followUpValue}
                onChange={onFollowUpChange}
                onSubmit={(opts) => onSubmitFollowUp(undefined, opts)}
                onStop={onStopStreaming}
                isStreaming={isStreaming}
                mode={mode}
                onModeChange={onModeChange}
                model={model}
                onModelChange={onModelChange}
                hermesSubModel={hermesSubModel}
                onHermesSubModelChange={onHermesSubModelChange}
                capability={capability}
                onCapabilityChange={onCapabilityChange}
                effort={effort}
                onEffortChange={onEffortChange}
                incognito={incognito}
                connector={connector}
                onConnectorChange={onConnectorChange}
                attachments={attachments}
                onAttachmentsChange={onAttachmentsChange}
                projects={projects}
                activeProjectId={activeProjectId}
                onSelectProject={onSelectProject}
                plugins={plugins}
                onTogglePlugin={onTogglePlugin}
                onOpenPlans={onOpenPlans}
                onOpenVoiceMode={onOpenVoiceMode}
                isAuthenticated={Boolean(user)}
                onRequireAuth={onRequireAuth}
              />
            </div>
          </div>
        </div>

        {/* Collapsible Right Sources Panel (hidden automatically when Workspace Split-Pane is active) */}
        {sourcesDrawerOpen && !(workspacePaneOpen && session.workspace) && (
          <aside className="hidden lg:flex flex-col w-[300px] min-h-0 shrink-0 border-l border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 overflow-y-auto overscroll-contain">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--pplx-ink)]">
                <span>Sources</span>
                <span className="font-pplx-mono text-[11.5px] text-[var(--pplx-ink-muted)]">
                  ({allSources.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSourcesDrawerOpen(false)}
                aria-label="Close sources panel"
                className="p-1 rounded-md text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {allSources.length === 0 ? (
              <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-3 text-[12.5px] text-[var(--pplx-ink-muted)]">
                Grounded open-web sources for this thread will appear here.
              </div>
            ) : (
              <div className="space-y-2">
                {allSources.map((src) => {
                  const metaLine = [
                    src.publisher || src.domain,
                    src.publishedAt,
                    src.sourceType,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <a
                      id={`source-card-${src.id}`}
                      key={`${src.id}-${src.url}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`block rounded-xl border p-3 bg-[var(--pplx-surface)] transition-colors space-y-1 ${
                        highlightedSourceId === src.id
                          ? 'border-[var(--pplx-accent)] ring-2 ring-[var(--pplx-accent-soft)]'
                          : 'border-[var(--pplx-border)] hover:border-[var(--pplx-border-strong)]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                        <span className="text-[var(--pplx-accent)] font-semibold">[{src.id}]</span>
                        <img src={src.faviconUrl} alt="" referrerPolicy="no-referrer" className="w-3.5 h-3.5 rounded-sm shrink-0" />
                        <span className="truncate">{metaLine}</span>
                      </div>
                      <div className="text-[12.5px] font-medium text-[var(--pplx-ink)] line-clamp-2 leading-snug">
                        {src.title}
                      </div>
                      {src.snippet && (
                        <p className="text-[11.5px] text-[var(--pplx-ink-secondary)] line-clamp-2 leading-snug">
                          {src.snippet}
                        </p>
                      )}
                    </a>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        {/* Manus-Style Right Split-Pane Workspace Drawer (Desktop Split-Pane + Mobile Overlay Drawer) */}
        {workspacePaneOpen && session.workspace && onUpdateWorkspace && onEditElementWithAi && (
          <div
            data-slot="manus-workspace-container"
            className="fixed inset-0 z-50 w-full max-w-full overflow-hidden lg:static lg:inset-auto lg:z-auto lg:w-[50%] xl:w-[52%] lg:min-w-[440px] lg:max-w-[760px] flex min-h-0 shrink-0 bg-[var(--pplx-bg)]"
          >
            <ManusWorkspacePane
              project={session.workspace}
              onUpdateProject={onUpdateWorkspace}
              onClosePane={() => onToggleWorkspacePane?.(false)}
              onCreateNewTab={onCreateWorkspaceTab}
              onDuplicateToNewTask={onDuplicateWorkspaceToNewTask}
              onAddToProject={onAddWorkspaceToProject}
              onEditElementWithAi={onEditElementWithAi}
              onNotify={onNotify}
            />
          </div>
        )}
      </div>
    </div>
  );
}
