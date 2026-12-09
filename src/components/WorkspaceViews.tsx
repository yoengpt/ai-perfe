import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileSearch,
  Film,
  HardDrive,
  Heart,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  List,
  Network,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Settings2,
  Share2,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react';
import GridReveal from '@/components/ui/grid-reveal';
import { PromptBox } from '@/components/ui/prompt-box';
import { StreamingResponse } from '@/components/ui/streaming-response';
import {
  buildEditorialCoverDataUrl,
  formatBytes,
  formatRelativeTime,
  MCP_TOOL_CATALOG,
  wrapDiagramAsStandaloneHtml,
} from '../lib/perplexity-utils';
import type {
  ArtifactItem,
  AttachedFile,
  AutomationItem,
  CapabilityId,
  ComputerEffort,
  ConnectorId,
  CustomMcpServerItem,
  DiscoverStory,
  FinanceAsset,
  FinanceSnapshot,
  ModelId,
  NavView,
  PluginConnectionState,
  PluginItem,
  ProjectItem,
  SearchMode,
  StorageQuotaStatus,
} from '../types/perplexity';
import { LiquidToggle } from './BenchoBlocks';
import {
  KimiSidebarRailIcon,
  PplxIconChevronDown,
  PplxIconClockBolt,
  PplxIconCompass,
  PplxIconComputer,
  PplxIconGavel,
  PplxIconHeart,
  PplxIconLayoutCollage,
  PplxIconPlus,
  PplxIconSearch,
  PplxIconTrendingUp,
  PplxIconX,
} from './PerplexityIcons';
import { SearchComposer } from './SearchComposer';

export interface ComposerBridgeProps {
  mode: SearchMode;
  onModeChange: (mode: SearchMode) => void;
  model: ModelId;
  onModelChange: (model: ModelId) => void;
  capability?: CapabilityId;
  onCapabilityChange?: (capability: CapabilityId) => void;
  effort: ComputerEffort;
  onEffortChange: (effort: ComputerEffort) => void;
  incognito: boolean;
  connector: ConnectorId | null;
  onConnectorChange: (c: ConnectorId | null) => void;
  attachments: AttachedFile[];
  onAttachmentsChange: (files: AttachedFile[]) => void;
  projects: ProjectItem[];
  activeProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onOpenCreateProject: () => void;
  plugins: PluginItem[];
  onTogglePlugin: (id: string) => void;
  onOpenPlans: () => void;
  onOpenVoiceMode: () => void;
  isAuthenticated?: boolean;
  onRequireAuth?: (featureName: string) => void;
  isStreaming: boolean;
  onSubmitQuery: (query: string, overrides?: { mode?: SearchMode; connector?: ConnectorId | null }) => void;
}

// Module-level session caches prevent redundant Gemini calls when switching tabs back and forth
const discoverCache = new Map<string, DiscoverStory[]>();
const financeCache = new Map<string, FinanceSnapshot>();

/* -------------------------------------------------------------------------- */
/*                              Automations View                              */
/* -------------------------------------------------------------------------- */

const AUTOMATION_SUGGESTIONS: Array<{
  id: string;
  title: string;
  desc: string;
  prompt: string;
  cadence: 'hourly' | 'daily' | 'weekly';
  kind: 'news' | 'digest' | 'notes';
}> = [
  {
    id: 'sug-1',
    title: 'Industry news digest',
    desc: 'Send a rundown of relevant breakthroughs and competitive moves in AI & semiconductors.',
    prompt: 'Compile a daily executive rundown of top AI, cloud infrastructure, and semiconductor developments with cited sources.',
    cadence: 'daily',
    kind: 'news',
  },
  {
    id: 'sug-2',
    title: 'Morning Market Briefing',
    desc: 'Every morning, summarize overnight equity futures, Fed catalysts, and macro movers.',
    prompt: 'Prepare a concise morning briefing covering S&P 500 futures, Treasury yields, key earnings, and top macro catalysts today.',
    cadence: 'daily',
    kind: 'digest',
  },
  {
    id: 'sug-3',
    title: 'Draft Weekly notes',
    desc: 'Scan notable research papers and synthesize concise standup & engineering notes.',
    prompt: 'Synthesize a structured weekly technical briefing highlighting notable software, systems engineering, and arXiv papers.',
    cadence: 'weekly',
    kind: 'notes',
  },
  {
    id: 'sug-4',
    title: 'Patent & IP watch',
    desc: 'Monitor recent AI hardware and robotics patent filings across major assignees.',
    prompt: 'Summarize noteworthy recent patent filings and IP developments in AI accelerators and autonomous robotics.',
    cadence: 'weekly',
    kind: 'news',
  },
  {
    id: 'sug-5',
    title: 'Clinical trials tracker',
    desc: 'Track Phase III readouts and FDA decisions in longevity, GLP-1s, and oncology.',
    prompt: 'Summarize recent Phase III clinical trial readouts, FDA regulatory actions, and NEJM/BMJ highlights.',
    cadence: 'weekly',
    kind: 'digest',
  },
];

export function AutomationsView({
  automations,
  onCreateAutomation,
  onToggleAutomation,
  onRunAutomation,
  composerBridge,
}: {
  automations: AutomationItem[];
  onCreateAutomation: (title: string, prompt: string, cadence: 'hourly' | 'daily' | 'weekly') => Promise<void>;
  onToggleAutomation: (id: string) => void;
  onRunAutomation: (id: string) => Promise<void>;
  composerBridge: ComposerBridgeProps;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [cadence, setCadence] = useState<'hourly' | 'daily' | 'weekly'>('daily');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [quickInput, setQuickInput] = useState('');
  const [suggestionOffset, setSuggestionOffset] = useState(0);
  const [creatingQuick, setCreatingQuick] = useState(false);

  const visibleSuggestions = useMemo(() => {
    const res = [];
    for (let i = 0; i < 3; i++) {
      res.push(AUTOMATION_SUGGESTIONS[(suggestionOffset + i) % AUTOMATION_SUGGESTIONS.length]);
    }
    return res;
  }, [suggestionOffset]);

  const handleQuickCreateAndRun = async (
    text: string,
    chosenCadence: 'hourly' | 'daily' | 'weekly' = 'daily'
  ) => {
    const trimmed = text.trim();
    if (!trimmed || creatingQuick) return;
    setCreatingQuick(true);
    try {
      const derivedTitle = trimmed.length > 52 ? `${trimmed.slice(0, 50)}…` : trimmed;
      await onCreateAutomation(derivedTitle, trimmed, chosenCadence);
      setQuickInput('');
    } finally {
      setCreatingQuick(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-10 py-8 bg-[var(--pplx-bg)]">
      <div className="max-w-[780px] mx-auto min-h-full flex flex-col justify-between gap-8">
        {/* Top Hero matching live-automations.png */}
        <div className="pt-4 sm:pt-8 text-center">
          <div className="inline-flex items-center justify-center gap-2 mb-5">
            <span className="w-10 h-10 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xs flex items-center justify-center -rotate-6 text-[var(--pplx-ink-secondary)]">
              <PplxIconClockBolt className="w-4 h-4" />
            </span>
            <span className="w-10 h-10 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xs flex items-center justify-center -translate-y-2 text-[var(--pplx-ink-secondary)]">
              <CheckSquare className="w-4 h-4" strokeWidth={1.75} />
            </span>
            <span className="w-10 h-10 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xs flex items-center justify-center rotate-6 text-[var(--pplx-ink-secondary)]">
              <Calendar className="w-4 h-4" strokeWidth={1.75} />
            </span>
          </div>

          <h1 className="font-pplx-serif text-[34px] sm:text-[38px] leading-[1.15] text-[var(--pplx-ink)] tracking-[-0.015em]">
            Automate anything with Computer
          </h1>
          <p className="text-[14px] text-[var(--pplx-ink-secondary)] max-w-[460px] mx-auto mt-2 leading-relaxed">
            Run workflows on a custom schedule or when specific conditions are met and get results delivered automatically
          </p>

          <div className="mt-5">
            <button
              type="button"
              onClick={() => setFormOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13.5px] font-medium transition-colors cursor-pointer"
            >
              <PplxIconPlus className="w-3.5 h-3.5" />
              <span>{formOpen ? 'Close' : 'Create'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Create Form */}
        <AnimatePresence initial={false}>
          {formOpen && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!title.trim() || !prompt.trim()) return;
                await onCreateAutomation(title.trim(), prompt.trim(), cadence);
                setTitle('');
                setPrompt('');
                setFormOpen(false);
              }}
              className="overflow-hidden"
            >
              <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-5 space-y-3 shadow-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Briefing title (e.g. AI Chip Market Watch)"
                    className="sm:col-span-2 h-9 rounded-lg border border-[var(--pplx-border-strong)] px-3 text-[13.5px]"
                  />
                  <select
                    value={cadence}
                    onChange={(e) => setCadence(e.target.value as 'hourly' | 'daily' | 'weekly')}
                    aria-label="Cadence"
                    className="h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] px-3 text-[13.5px]"
                  >
                    <option value="hourly">Hourly</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  required
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="What should Computer monitor and summarize?"
                  className="w-full rounded-lg border border-[var(--pplx-border-strong)] p-3 text-[13.5px]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-[var(--pplx-border)] text-[13px] font-medium hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium cursor-pointer"
                  >
                    <PplxIconPlus className="w-3.5 h-3.5" />
                    <span>Save automation</span>
                  </button>
                </div>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Active Automations List */}
        {automations.length > 0 && (
          <div className="space-y-3">
            <div className="text-[12.5px] font-medium text-[var(--pplx-ink-secondary)]">
              Your Automations ({automations.length})
            </div>
            {automations.map((auto) => (
              <div
                key={auto.id}
                className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-[15px] font-semibold text-[var(--pplx-ink)]">
                        {auto.title}
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-[var(--pplx-surface-soft)] font-pplx-mono text-[11px] uppercase text-[var(--pplx-ink-secondary)]">
                        {auto.cadence}
                      </span>
                    </div>
                    <p className="text-[13px] text-[var(--pplx-ink-secondary)] mt-1">{auto.prompt}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleAutomation(auto.id)}
                      className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer ${
                        auto.enabled
                          ? 'bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)]'
                          : 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-muted)]'
                      }`}
                    >
                      {auto.enabled ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      disabled={runningId === auto.id}
                      onClick={async () => {
                        setRunningId(auto.id);
                        try {
                          await onRunAutomation(auto.id);
                        } finally {
                          setRunningId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      <span>{runningId === auto.id ? 'Running…' : 'Run now'}</span>
                    </button>
                  </div>
                </div>

                {auto.lastOutput && (
                  <div className="rounded-xl bg-[var(--pplx-bg)] border border-[var(--pplx-border)] p-4">
                    <StreamingResponse
                      text={auto.lastOutput}
                      status="done"
                      actions={false}
                      className="text-[13.5px] leading-relaxed"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Suggested for you + Bottom Teal Halo Computer Composer */}
        <div className="space-y-3 pb-2">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-[var(--pplx-ink-secondary)]">
              Suggested for you
            </span>
            <button
              type="button"
              onClick={() => setSuggestionOffset((v) => (v + 1) % AUTOMATION_SUGGESTIONS.length)}
              aria-label="Shuffle suggestions"
              title="Shuffle suggestions"
              className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {visibleSuggestions.map((sug) => (
              <button
                key={sug.id}
                type="button"
                onClick={async () => {
                  await onCreateAutomation(sug.title, sug.prompt, sug.cadence);
                }}
                className="rounded-xl border border-dashed border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] hover:border-[#C96442]/60 hover:bg-[#FAF5F1] dark:hover:bg-[#2B2A27] p-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="text-[var(--pplx-ink-secondary)] mb-2">
                  {sug.kind === 'news' ? (
                    <PplxIconCompass className="w-4 h-4" />
                  ) : sug.kind === 'digest' ? (
                    <PplxIconTrendingUp className="w-4 h-4" />
                  ) : (
                    <PplxIconClockBolt className="w-4 h-4" />
                  )}
                </div>
                <div className="text-[13.5px] font-medium text-[var(--pplx-ink)]">{sug.title}</div>
                <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-1 line-clamp-2 leading-snug">
                  {sug.desc}
                </p>
              </button>
            ))}
          </div>

          <div className="pt-1">
            <PromptBox
              className="w-full shadow-[0_6px_26px_rgba(201,100,66,0.10)] border-[#C96442]/25"
              value={quickInput}
              onValueChange={setQuickInput}
              status={creatingQuick ? 'streaming' : 'idle'}
              placeholder={[
                'Summarize morning semiconductor & AI news',
                'Track daily S&P 500 & Treasury moves',
                'Weekly arXiv & systems engineering digest',
              ]}
              hint="Hold to set schedule"
              efforts={[
                { id: 'daily', label: 'Daily', color: '#C96442' },
                { id: 'hourly', label: 'Hourly', color: '#F5A524' },
                { id: 'weekly', label: 'Weekly', color: '#6366f1' },
              ]}
              onSubmit={(text, eff) =>
                handleQuickCreateAndRun(
                  text,
                  (eff.id as 'hourly' | 'daily' | 'weekly') || 'daily'
                )
              }
              actions={
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFormOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--pplx-border)] bg-[var(--pplx-surface-soft)] hover:bg-[var(--pplx-surface-hover)] text-[12px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] transition-colors cursor-pointer"
                  >
                    <PplxIconPlus className="w-3 h-3" />
                    <span>Custom form</span>
                  </button>
                  <button
                    type="button"
                    onClick={composerBridge.onOpenVoiceMode}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--pplx-border)] bg-[var(--pplx-surface-soft)] hover:bg-[var(--pplx-surface-hover)] text-[12px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] transition-colors cursor-pointer"
                  >
                    <span>Voice</span>
                  </button>
                </div>
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Artifacts View                               */
/* -------------------------------------------------------------------------- */

export function ArtifactsView({
  artifacts,
  storageStatus,
  quotaAlert,
  onDismissQuotaAlert,
  onUploadArtifact,
  onDeleteArtifact,
  onOpenPlans,
  onOpenHomeComputer,
}: {
  artifacts: ArtifactItem[];
  storageStatus?: StorageQuotaStatus | null;
  quotaAlert?: string | null;
  onDismissQuotaAlert?: () => void;
  onUploadArtifact?: (input: {
    title: string;
    kind: 'diagram' | 'document' | 'code';
    content: string;
    sizeBytes?: number;
  }) => Promise<boolean>;
  onDeleteArtifact?: (id: string) => void;
  onOpenPlans?: () => void;
  onOpenHomeComputer?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'diagram' | 'document' | 'code'>('all');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const filteredArtifacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return artifacts.filter((a) => {
      if (kindFilter !== 'all' && a.kind !== kindFilter) return false;
      if (!q) return true;
      return a.title.toLowerCase().includes(q) || a.content.toLowerCase().includes(q);
    });
  }, [artifacts, search, kindFilter]);

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyContent = async (id: string, content: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadArtifact) return;
    setUploading(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const isSvg = ext === 'svg';
      const isCode = ['ts', 'tsx', 'js', 'jsx', 'py', 'json', 'sh', 'css', 'html', 'sql'].includes(ext);
      let content = '';
      if (file.size <= 4 * 1024 * 1024 && (file.type.startsWith('text/') || isSvg || isCode || ext === 'md' || ext === 'csv')) {
        content = await file.text();
      } else {
        content = `# ${file.name}\n\nUploaded file metadata (${file.type || 'application/octet-stream'}, ${formatBytes(file.size)}).`;
      }
      await onUploadArtifact({
        title: file.name.slice(0, 140),
        kind: isSvg ? 'diagram' : isCode ? 'code' : 'document',
        content,
        sizeBytes: file.size,
      });
    } finally {
      setUploading(false);
    }
  };

  const usedBytes =
    storageStatus?.usedBytes ??
    artifacts.reduce((acc, item) => acc + (item.sizeBytes ?? new Blob([item.content]).size), 0);
  const quotaBytes = storageStatus?.quotaBytes ?? 512 * 1024 * 1024;
  const percentUsed =
    storageStatus?.percentUsed ??
    Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10);
  const isNearLimit = percentUsed >= 85;
  const isOverLimit = usedBytes >= quotaBytes;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-10 py-8 bg-[var(--pplx-bg)]">
      <div className="max-w-[960px] mx-auto space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold text-[var(--pplx-ink)] tracking-tight">
              Artifacts
            </h1>
            <p className="text-[13.5px] text-[var(--pplx-ink-secondary)] mt-0.5">
              Files and deliverables stored in your isolated Cloud Artifacts Vault.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {onUploadArtifact && (
              <>
                <input
                  ref={uploadInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleFileUpload}
                  aria-label="Upload file to Cloud artifact vault"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => uploadInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[13px] font-medium cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Uploading…' : 'Upload file'}</span>
                </button>
              </>
            )}
            {onOpenPlans && (
              <button
                type="button"
                onClick={onOpenPlans}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Upgrade storage</span>
              </button>
            )}
          </div>
        </div>

        {/* 512 MB Per-User Cloud Storage Vault Card */}
        <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <div className="flex items-center gap-2 font-medium text-[var(--pplx-ink)]">
              <HardDrive className="w-4 h-4 text-[var(--pplx-accent)]" />
              <span>Cloud Storage Vault</span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--pplx-surface-soft)] font-pplx-mono text-[10.5px] uppercase text-[var(--pplx-ink-secondary)]">
                {(storageStatus?.plan || 'free').toUpperCase()} TIER
              </span>
            </div>
            <div className="font-pplx-mono text-[12px] text-[var(--pplx-ink-secondary)]">
              <strong className={isOverLimit ? 'text-red-600' : 'text-[var(--pplx-ink)]'}>
                {formatBytes(usedBytes)}
              </strong>{' '}
              / {formatBytes(quotaBytes)} ({percentUsed}%)
            </div>
          </div>

          <div className="w-full h-2 rounded-full bg-[var(--pplx-surface-soft)] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isOverLimit
                  ? 'bg-red-600'
                  : isNearLimit
                  ? 'bg-amber-500'
                  : 'bg-[var(--pplx-accent)]'
              }`}
              style={{ width: `${Math.max(percentUsed > 0 ? 2 : 0, Math.min(100, percentUsed))}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--pplx-ink-muted)]">
            <span>
              Vault: {storageStatus?.vpsNode || 'Managed Cloud Vault'} · Remaining:{' '}
              {formatBytes(Math.max(0, quotaBytes - usedBytes))}
            </span>
            <span>Free users receive 512 MB; delete items or upgrade plan when full.</span>
          </div>
        </div>

        {/* Quota Exceeded Alert Banner */}
        {(quotaAlert || isOverLimit) && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50/90 p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div className="text-[13px] text-red-900">
                <div className="font-semibold">Penyimpanan Artifact melebihi batas (512 MB)</div>
                <p className="text-[12px] text-red-800 mt-0.5">
                  {quotaAlert ||
                    'Kapasitas penyimpanan Anda sudah penuh. Hapus artifact lama di bawah ini atau beli/upgrade plan untuk melanjutkan penyimpanan.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onDismissQuotaAlert && quotaAlert && (
                <button
                  type="button"
                  onClick={onDismissQuotaAlert}
                  className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-white text-[12px] font-medium text-red-800 cursor-pointer"
                >
                  Dismiss
                </button>
              )}
              {onOpenPlans && (
                <button
                  type="button"
                  onClick={onOpenPlans}
                  className="px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[12px] font-medium cursor-pointer"
                >
                  Beli / Upgrade Plan
                </button>
              )}
            </div>
          </div>
        )}

        {/* Search Input matching live-artifacts.png */}
        <div className="relative">
          <PplxIconSearch className="w-4 h-4 text-[var(--pplx-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search artifacts"
            className="w-full h-10 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] pl-10 pr-4 text-[13.5px] focus:outline-none focus:border-[var(--pplx-border-strong)]"
          />
        </div>

        {/* Filter Pills + Grid/List Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'diagram', label: 'Diagrams' },
                { id: 'document', label: 'Documents' },
                { id: 'code', label: 'Code' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setKindFilter(pill.id)}
                className={`px-3 py-1 rounded-full text-[12.5px] font-medium transition-colors cursor-pointer ${
                  kindFilter === pill.id
                    ? 'bg-[var(--pplx-btn-dark)] text-white'
                    : 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-md cursor-pointer ${
                layoutMode === 'grid'
                  ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                  : 'text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('list')}
              aria-label="List view"
              className={`p-1.5 rounded-md cursor-pointer ${
                layoutMode === 'list'
                  ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                  : 'text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {filteredArtifacts.length === 0 ? (
          <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-12 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] flex items-center justify-center mx-auto">
              <PplxIconLayoutCollage className="w-5 h-5" />
            </div>
            <div className="text-[14.5px] font-medium text-[var(--pplx-ink)]">
              {artifacts.length === 0
                ? "Files and deliverables perfelyniX's creates or you upload will appear here"
                : 'No artifacts match your filter'}
            </div>
            <p className="text-[13px] text-[var(--pplx-ink-secondary)] max-w-md mx-auto">
              Ask Computer mode to generate a schematic (e.g.{' '}
              <span className="font-pplx-mono text-[var(--pplx-accent)]">/diagram RAG pipeline</span>) and click Save Artifact, or upload files above.
            </p>
            {onOpenHomeComputer && artifacts.length === 0 && (
              <button
                type="button"
                onClick={onOpenHomeComputer}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[13px] font-medium hover:bg-[var(--pplx-btn-dark-hover)] cursor-pointer"
              >
                <PplxIconComputer className="w-3.5 h-3.5" />
                <span>Try Computer mode</span>
              </button>
            )}
          </div>
        ) : (
          <div
            className={
              layoutMode === 'grid'
                ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
                : 'space-y-3'
            }
          >
            {filteredArtifacts.map((art) => {
              const bytes = art.sizeBytes ?? new Blob([art.content]).size;
              return (
                <div
                  key={art.id}
                  className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--pplx-border)]">
                    <div className="min-w-0">
                      <h3 className="text-[14.5px] font-semibold text-[var(--pplx-ink)] truncate">
                        {art.title}
                      </h3>
                      <span className="text-[11.5px] text-[var(--pplx-ink-muted)] font-pplx-mono">
                        {formatRelativeTime(art.createdAt)} · {art.kind.toUpperCase()} · {formatBytes(bytes)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyContent(art.id, art.content)}
                        aria-label="Copy content"
                        className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                      >
                        {copiedId === art.id ? (
                          <Check className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {art.kind === 'diagram' && (
                        <>
                          <button
                            type="button"
                            onClick={() => downloadFile(`${art.title}.svg`, art.content, 'image/svg+xml')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] text-[11.5px] font-medium cursor-pointer hover:bg-[var(--pplx-surface-soft)]"
                          >
                            <Download className="w-3 h-3" />
                            <span>SVG</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadFile(
                                `${art.title}.html`,
                                wrapDiagramAsStandaloneHtml(art.title, art.content),
                                'text/html'
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--pplx-border)] text-[11.5px] font-medium cursor-pointer hover:bg-[var(--pplx-surface-soft)]"
                          >
                            <Download className="w-3 h-3" />
                            <span>HTML</span>
                          </button>
                        </>
                      )}
                      {onDeleteArtifact && (
                        <button
                          type="button"
                          onClick={() => onDeleteArtifact(art.id)}
                          aria-label={`Delete ${art.title}`}
                          className="p-1.5 rounded-lg text-[var(--pplx-ink-muted)] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {art.kind === 'diagram' ? (
                    <div
                      className="p-4 overflow-x-auto bg-[#fcfcf9] max-h-[260px]"
                      dangerouslySetInnerHTML={{ __html: art.content }}
                    />
                  ) : (
                    <div className="p-4 text-[13.5px] max-h-[220px] overflow-y-auto overscroll-contain">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{art.content}</ReactMarkdown>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                Plugins View                                */
/* -------------------------------------------------------------------------- */

const COMPUTER_SKILLS_BUNDLES = [
  {
    id: 'skill-diagram',
    name: 'Editorial Architecture Blueprint',
    category: 'SKILL',
    badgeColor: '#C96442',
    description: 'Synthesize crisp multi-node vector system diagrams and downloadable standalone HTML artifacts.',
    promptPrefix: '/diagram ',
  },
  {
    id: 'skill-research',
    name: 'Deep Literature Review',
    category: 'SKILL',
    badgeColor: '#3b82f6',
    description: 'Cross-reference peer-reviewed journals, clinical trials, and technical specifications.',
    promptPrefix: '/deep ',
  },
  {
    id: 'skill-council',
    name: 'Model Council Comparison',
    category: 'SKILL',
    badgeColor: '#7c3aed',
    description: 'Evaluate strategic, architectural, and risk trade-offs across multiple analytical perspectives.',
    promptPrefix: '/council ',
  },
];

export function PluginsView({
  plugins,
  pluginStates = {},
  customMcpServers = [],
  initialTab = 'plugins',
  onTogglePlugin,
  onTestPlugin,
  onSavePluginConfig,
  onSaveCustomMcp,
  onToggleCustomMcp,
  onTestCustomMcp,
  onDeleteCustomMcp,
  onOpenSecurityArchitecture,
  onUseConnector,
  onTriggerSkill,
}: {
  plugins: PluginItem[];
  pluginStates?: Record<string, PluginConnectionState>;
  customMcpServers?: CustomMcpServerItem[];
  initialTab?: 'plugins' | 'skills';
  onTogglePlugin: (id: string) => void;
  onTestPlugin?: (id: string) => Promise<void>;
  onSavePluginConfig?: (id: string, cfg: { customEndpoint?: string; apiToken?: string }) => Promise<void>;
  onSaveCustomMcp?: (payload: {
    name: string;
    endpointUrl: string;
    transport: 'http' | 'sse';
    apiToken?: string;
  }) => Promise<void>;
  onToggleCustomMcp?: (id: string, enabled: boolean) => Promise<void> | void;
  onTestCustomMcp?: (id: string) => Promise<void>;
  onDeleteCustomMcp?: (id: string) => Promise<void>;
  onOpenSecurityArchitecture?: () => void;
  onUseConnector: (id: string) => void;
  onTriggerSkill?: (prefix: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'plugins' | 'skills'>(initialTab);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [configuringId, setConfiguringId] = useState<string | null>(null);
  const [endpointDraft, setEndpointDraft] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  const [configStatusMsg, setConfigStatusMsg] = useState<string | null>(null);

  const [showAddMcp, setShowAddMcp] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'http' | 'sse'>('http');
  const [mcpToken, setMcpToken] = useState('');
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [testingMcpId, setTestingMcpId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(plugins.map((p) => p.category)))],
    [plugins]
  );

  const filteredPlugins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plugins.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [plugins, search, categoryFilter]);

  const filteredCustomServers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customMcpServers;
    return customMcpServers.filter(
      (srv) =>
        srv.name.toLowerCase().includes(q) ||
        srv.endpointUrl.toLowerCase().includes(q) ||
        srv.tools.some((t) => t.name.toLowerCase().includes(q))
    );
  }, [customMcpServers, search]);

  const popularPlugins = filteredPlugins.slice(0, 3);
  const clinicalAcademic = filteredPlugins.filter((p) =>
    ['SCHOLAR', 'MEDICAL', 'CHEM'].includes(p.category)
  );
  const engineeringMarkets = filteredPlugins.filter((p) =>
    ['LIVE', 'MARKETS', 'DEV'].includes(p.category)
  );

  const renderPluginCard = (pl: PluginItem) => {
    const live = pluginStates[pl.id];
    const isTesting = testingId === pl.id;
    const isConfiguring = configuringId === pl.id;
    const samples = live?.sampleResults || [];
    const catalog = MCP_TOOL_CATALOG[pl.id as ConnectorId];
    const toolNames = (live?.tools?.map((t) => t.name) || catalog?.tools || []).slice(0, 3);

    return (
      <div
        key={pl.id}
        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--pplx-border-strong)] transition-colors"
      >
        <div className="space-y-2">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-[var(--pplx-surface-soft)] border border-[var(--pplx-border)] flex items-center justify-center shrink-0 font-pplx-mono text-[11px] font-semibold text-[var(--pplx-ink)]">
              {pl.id.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[14px] font-semibold text-[var(--pplx-ink)] truncate">
                    {pl.name}
                  </span>
                  <span
                    title="Live MCP connector"
                    className="w-3.5 h-3.5 rounded-full bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] inline-flex items-center justify-center shrink-0"
                  >
                    <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                  </span>
                </div>
                {live?.connected && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-pplx-mono text-[10px] shrink-0">
                    {live.latencyMs ? `${live.latencyMs}ms` : 'MCP LIVE'}
                  </span>
                )}
              </div>
              <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1 leading-snug line-clamp-2">
                {pl.description}
              </p>
              <div className="mt-1.5 text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] truncate">
                {catalog?.transport || 'MCP · Streamable HTTP'} · {live?.endpointLabel || pl.endpointLabel || 'Live API'}
              </div>
              {toolNames.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {toolNames.map((toolName) => (
                    <span
                      key={toolName}
                      className="px-1.5 py-0.5 rounded bg-[var(--pplx-bg)] border border-[var(--pplx-border)] font-pplx-mono text-[10px] text-[var(--pplx-ink-secondary)]"
                    >
                      {toolName}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Inline Custom MCP Endpoint Configuration Drawer */}
          {isConfiguring && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!onSavePluginConfig) return;
                setConfigStatusMsg(null);
                try {
                  await onSavePluginConfig(pl.id, {
                    customEndpoint: endpointDraft.trim(),
                    apiToken: tokenDraft.trim() || undefined,
                  });
                  setConfiguringId(null);
                  setTokenDraft('');
                } catch (err) {
                  setConfigStatusMsg(err instanceof Error ? err.message : 'Invalid config');
                }
              }}
              className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-2.5 space-y-2 text-[12px]"
            >
              <input
                type="url"
                value={endpointDraft}
                onChange={(e) => setEndpointDraft(e.target.value)}
                placeholder="Custom MCP HTTPS endpoint URL (optional)"
                className="w-full h-8 rounded-md border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] px-2.5 text-[12px] text-[var(--pplx-ink)]"
              />
              <input
                type="password"
                value={tokenDraft}
                onChange={(e) => setTokenDraft(e.target.value)}
                placeholder={live?.hasSecretToken ? 'Token saved (enter to replace)' : 'Bearer token (optional)'}
                className="w-full h-8 rounded-md border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] px-2.5 text-[12px] text-[var(--pplx-ink)]"
              />
              {configStatusMsg && <p className="text-[11px] text-red-600">{configStatusMsg}</p>}
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfiguringId(null)}
                  className="px-2 py-1 rounded border border-[var(--pplx-border)] text-[11px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded bg-[var(--pplx-btn-dark)] text-white text-[11px] font-medium cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {/* Live Test Status & Sample Results */}
          {live?.lastTestedAt && (
            <div className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className={live.connected ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                  {live.statusText}
                </span>
              </div>
              {samples.length > 0 && (
                <div className="space-y-1 max-h-[110px] overflow-y-auto overscroll-contain">
                  {samples.slice(0, 3).map((s) => (
                    <a
                      key={s.url}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded px-2 py-1 bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11px] truncate text-[var(--pplx-accent)]"
                    >
                      ↗ {s.title}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--pplx-border)]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUseConnector(pl.id)}
              className="text-[12px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer"
            >
              Use @{pl.id} ↗
            </button>
            {onTestPlugin && (
              <button
                type="button"
                disabled={isTesting}
                onClick={async () => {
                  setTestingId(pl.id);
                  try {
                    await onTestPlugin(pl.id);
                  } finally {
                    setTestingId(null);
                  }
                }}
                className="px-2 py-0.5 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium text-[var(--pplx-ink-secondary)] cursor-pointer disabled:opacity-50"
              >
                {isTesting ? 'Testing…' : 'Test MCP'}
              </button>
            )}
            {onSavePluginConfig && (
              <button
                type="button"
                onClick={() => {
                  setConfiguringId(isConfiguring ? null : pl.id);
                  setEndpointDraft(live?.customEndpoint || '');
                  setTokenDraft('');
                  setConfigStatusMsg(null);
                }}
                aria-label={`Configure ${pl.name}`}
                className="p-1 rounded-md text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <LiquidToggle
            checked={pl.enabled}
            onChange={() => onTogglePlugin(pl.id)}
            label={pl.enabled ? 'Enabled' : 'Enable'}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-10 py-8 bg-[var(--pplx-bg)]">
      <div className="max-w-[980px] mx-auto space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold text-[var(--pplx-ink)] tracking-tight">
              MCP Plugins &amp; Connectors
            </h1>
            <p className="text-[13.5px] text-[var(--pplx-ink-secondary)] mt-0.5">
              Connect Model Context Protocol (MCP) servers, custom HTTP/SSE tool endpoints, and built-in @connectors.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onSaveCustomMcp && (
              <button
                type="button"
                onClick={() => {
                  setTab('plugins');
                  setShowAddMcp((v) => !v);
                  setMcpError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Custom MCP Server</span>
              </button>
            )}
            {onOpenSecurityArchitecture && (
              <button
                type="button"
                onClick={onOpenSecurityArchitecture}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[12.5px] font-medium cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
                <span>AI &amp; Security</span>
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <PplxIconSearch className="w-4 h-4 text-[var(--pplx-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search MCP servers, tools, skills, and @connectors"
            className="w-full h-10 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] pl-10 pr-4 text-[13.5px] focus:outline-none focus:border-[var(--pplx-border-strong)]"
          />
        </div>

        {/* Sub-bar: MCP Servers | Agent Skills + Category Select */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('plugins')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12.5px] font-medium cursor-pointer transition-colors ${
                tab === 'plugins'
                  ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)] border border-[var(--pplx-border-strong)]'
                  : 'text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]'
              }`}
            >
              <Plug className="w-3 h-3" />
              <span>MCP Servers</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('skills')}
              className={`px-3 py-1 rounded-full text-[12.5px] font-medium cursor-pointer transition-colors ${
                tab === 'skills'
                  ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)] border border-[var(--pplx-border-strong)]'
                  : 'text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]'
              }`}
            >
              Agent Skills
            </button>
          </div>

          {tab === 'plugins' && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter category"
              className="h-8 rounded-full border border-[var(--pplx-border)] bg-[var(--pplx-surface)] px-3 text-[12.5px] font-medium text-[var(--pplx-ink)] cursor-pointer"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'ALL' ? 'All categories' : cat}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Collapsible Add Custom MCP Server Form */}
        {tab === 'plugins' && showAddMcp && onSaveCustomMcp && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setMcpError(null);
              if (!mcpName.trim() || !mcpUrl.trim()) {
                setMcpError('Nama server dan URL HTTPS wajib diisi.');
                return;
              }
              setMcpBusy(true);
              try {
                await onSaveCustomMcp({
                  name: mcpName.trim(),
                  endpointUrl: mcpUrl.trim(),
                  transport: mcpTransport,
                  apiToken: mcpToken.trim() || undefined,
                });
                setMcpName('');
                setMcpUrl('');
                setMcpToken('');
                setShowAddMcp(false);
              } catch (err) {
                setMcpError(err instanceof Error ? err.message : 'Gagal menambahkan MCP server.');
              } finally {
                setMcpBusy(false);
              }
            }}
            className="rounded-2xl border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pplx-ink)]">
                <Plug className="w-4 h-4 text-[var(--pplx-accent)]" />
                <span>Connect Custom MCP Server (JSON-RPC / Streamable HTTP / SSE)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddMcp(false)}
                aria-label="Close MCP form"
                className="p-1 rounded-md text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
              >
                <PplxIconX className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                type="text"
                value={mcpName}
                onChange={(e) => setMcpName(e.target.value)}
                placeholder="Server name (e.g. Linear MCP)"
                aria-label="MCP Server Name"
                className="h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
              />
              <input
                type="url"
                value={mcpUrl}
                onChange={(e) => setMcpUrl(e.target.value)}
                placeholder="https://mcp.example.com/sse"
                aria-label="MCP Endpoint URL"
                className="sm:col-span-2 h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
              />
              <select
                value={mcpTransport}
                onChange={(e) => setMcpTransport(e.target.value as 'http' | 'sse')}
                aria-label="MCP Transport"
                className="h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)] cursor-pointer"
              >
                <option value="http">Streamable HTTP</option>
                <option value="sse">SSE Transport</option>
              </select>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <input
                type="password"
                value={mcpToken}
                onChange={(e) => setMcpToken(e.target.value)}
                placeholder="Optional Bearer API token (encrypted with AES-256-GCM)"
                aria-label="MCP Bearer Token"
                className="flex-1 h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13px] text-[var(--pplx-ink)]"
              />
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddMcp(false)}
                  className="px-3 h-9 rounded-lg border border-[var(--pplx-border)] text-[12.5px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mcpBusy}
                  className="px-4 h-9 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
                >
                  {mcpBusy ? 'Handshaking…' : 'Save & Test Handshake'}
                </button>
              </div>
            </div>
            {mcpError && <p className="text-[12px] text-red-600">{mcpError}</p>}
          </form>
        )}

        {tab === 'skills' ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {COMPUTER_SKILLS_BUNDLES.map((sk) => (
              <div
                key={sk.id}
                className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <span className="px-2 py-0.5 rounded bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] font-pplx-mono text-[10.5px]">
                    {sk.category}
                  </span>
                  <h3 className="text-[14.5px] font-semibold text-[var(--pplx-ink)] mt-2">
                    {sk.name}
                  </h3>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1 leading-snug">
                    {sk.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onTriggerSkill?.(sk.promptPrefix)}
                  className="text-left text-[12.5px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer"
                >
                  Launch with {sk.promptPrefix.trim()} →
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-6">
            {filteredCustomServers.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[14.5px] font-semibold text-[var(--pplx-ink)]">
                    <Plug className="w-4 h-4 text-[var(--pplx-accent)]" />
                    <span>Custom MCP Servers</span>
                  </div>
                  <span className="text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                    {filteredCustomServers.filter((s) => s.enabled).length} active
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {filteredCustomServers.map((srv) => {
                    let host = srv.endpointUrl;
                    try {
                      host = new URL(srv.endpointUrl).hostname;
                    } catch {
                      // keep raw URL
                    }
                    const isBusy = testingMcpId === srv.id;
                    return (
                      <div
                        key={srv.id}
                        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[14px] font-semibold text-[var(--pplx-ink)] truncate">
                                  {srv.name}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-[var(--pplx-surface-soft)] font-pplx-mono text-[10px] uppercase text-[var(--pplx-ink-secondary)]">
                                  MCP · {srv.transport.toUpperCase()}
                                </span>
                              </div>
                              <div className="text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)] truncate mt-0.5">
                                {host}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 ${
                                srv.connected
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)]'
                              }`}
                            >
                              {srv.connected
                                ? srv.latencyMs
                                  ? `${srv.latencyMs}ms`
                                  : 'Connected'
                                : 'Configured'}
                            </span>
                          </div>

                          {srv.statusText && (
                            <p className="text-[11.5px] text-[var(--pplx-ink-secondary)] truncate">
                              {srv.statusText}
                            </p>
                          )}

                          {srv.tools.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {srv.tools.slice(0, 5).map((tool) => (
                                <span
                                  key={tool.name}
                                  title={tool.description || tool.name}
                                  className="px-1.5 py-0.5 rounded bg-[var(--pplx-bg)] border border-[var(--pplx-border)] font-pplx-mono text-[10px] text-[var(--pplx-ink-secondary)]"
                                >
                                  {tool.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--pplx-border)]">
                          <div className="flex items-center gap-2">
                            {onTestCustomMcp && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  setTestingMcpId(srv.id);
                                  try {
                                    await onTestCustomMcp(srv.id);
                                  } finally {
                                    setTestingMcpId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[11px] font-medium text-[var(--pplx-ink-secondary)] cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? 'Handshaking…' : 'Test MCP'}
                              </button>
                            )}
                            {onDeleteCustomMcp && (
                              <button
                                type="button"
                                onClick={() => onDeleteCustomMcp(srv.id)}
                                aria-label={`Delete ${srv.name}`}
                                className="p-1.5 rounded-md text-[var(--pplx-ink-muted)] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {onToggleCustomMcp && (
                            <LiquidToggle
                              checked={srv.enabled}
                              onChange={() => onToggleCustomMcp(srv.id, !srv.enabled)}
                              label={srv.enabled ? 'Enabled' : 'Enable'}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {popularPlugins.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center gap-1 text-[14.5px] font-semibold text-[var(--pplx-ink)]">
                  <span>Built-in MCP Connectors · Popular</span>
                  <ChevronRight className="w-4 h-4 text-[var(--pplx-ink-muted)]" />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {popularPlugins.map(renderPluginCard)}
                </div>
              </section>
            )}

            {engineeringMarkets.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center gap-1 text-[14.5px] font-semibold text-[var(--pplx-ink)]">
                  <span>Markets, Web &amp; Engineering</span>
                  <ChevronRight className="w-4 h-4 text-[var(--pplx-ink-muted)]" />
                </div>
                <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] -mt-1">
                  Live market filings, web grounding, and technical documentation MCP tools.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {engineeringMarkets.map(renderPluginCard)}
                </div>
              </section>
            )}

            {clinicalAcademic.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center gap-1 text-[14.5px] font-semibold text-[var(--pplx-ink)]">
                  <span>Research &amp; Clinical Literature</span>
                  <ChevronRight className="w-4 h-4 text-[var(--pplx-ink-muted)]" />
                </div>
                <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] -mt-1">
                  Peer-reviewed medical journals, chemistry literature, and scholarly citations.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {clinicalAcademic.map(renderPluginCard)}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                       Discover Editorial View                              */
/* -------------------------------------------------------------------------- */

const DISCOVER_TOPICS = ['Tech & Science', 'Business', 'Arts & Culture', 'Sports', 'Entertainment'];

function EditorialCoverArtwork({ domain, index }: { domain: string; index: number }) {
  const palettes = [
    'from-[#29221F] via-[#9C4C32] to-[#E5A992]',
    'from-[#1c2541] via-[#3a506b] to-[#8ea4c8]',
    'from-[#3d291a] via-[#8c5a32] to-[#dfb382]',
    'from-[#263829] via-[#4a7c59] to-[#a7c9a9]',
    'from-[#3b1c32] via-[#6a1e55] to-[#c98bb9]',
    'from-[#1b263b] via-[#415a77] to-[#b0c4de]',
  ];
  const gradient = palettes[index % palettes.length];
  return (
    <div className={`relative w-full h-full bg-gradient-to-br ${gradient} overflow-hidden flex items-end p-4`}>
      <div className="absolute -right-6 -top-6 w-28 h-28 rounded-full bg-white/10 blur-sm" />
      <div className="absolute left-6 top-6 w-12 h-12 rounded-xl border border-white/20 rotate-12" />
      <div className="relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/30 backdrop-blur-xs text-white text-[11px] font-pplx-mono">
        <PplxIconCompass className="w-3 h-3" />
        <span>{domain}</span>
      </div>
    </div>
  );
}

function DiscoverView({
  onSearchTopic,
  onOpenFinance,
  onOpenMobileSidebar,
  headerActionsSlot,
}: {
  onSearchTopic: (query: string) => void;
  onOpenFinance: () => void;
  onOpenMobileSidebar?: () => void;
  headerActionsSlot?: React.ReactNode;
}) {
  const [selectedTopic, setSelectedTopic] = useState('Top');
  const [topicsDropdownOpen, setTopicsDropdownOpen] = useState(false);
  const [savedInterests, setSavedInterests] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('pplx_discover_interests');
      return raw ? (JSON.parse(raw) as string[]) : ['Tech & Science'];
    } catch {
      return ['Tech & Science'];
    }
  });
  const [showMakeItYours, setShowMakeItYours] = useState(true);
  const [bookmarked, setBookmarked] = useState<Record<string, boolean>>({});
  const [stories, setStories] = useState<DiscoverStory[]>(() => discoverCache.get('discover:Top') || []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const loadFeed = async (topicLabel: string, force = false) => {
    const cacheKey = `discover:${topicLabel}`;
    if (!force && discoverCache.has(cacheKey)) {
      setStories(discoverCache.get(cacheKey)!);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: `Discover: ${topicLabel}` }),
      });
      const data = (await res.json()) as { stories?: DiscoverStory[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not fetch live stories.');
      const next = data.stories || [];
      discoverCache.set(cacheKey, next);
      setStories(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Discover feed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed(selectedTopic);
  }, [selectedTopic]);

  const leadStory = stories[0] || null;
  const gridStories = stories.slice(1, 4);
  const secondaryStories = stories.slice(4);

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--pplx-bg)]">
      {/* Sticky Top Header matching live-discover.png */}
      <header className="h-12 shrink-0 border-b border-[var(--pplx-border)] px-3 sm:px-5 flex items-center justify-between gap-2 bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[14.5px] font-medium text-[var(--pplx-ink)] shrink-0">
          {onOpenMobileSidebar && (
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              aria-label="Open navigation"
              className="md:hidden p-1.5 -ml-1 rounded-lg text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <KimiSidebarRailIcon className="w-5 h-5" />
            </button>
          )}
          <span className="hidden sm:inline">Discover</span>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-4 relative h-12 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSelectedTopic('Top');
              setTopicsDropdownOpen(false);
            }}
            className={`h-full px-1 text-[13.5px] font-medium border-b-2 transition-colors cursor-pointer ${
              selectedTopic === 'Top'
                ? 'border-[var(--pplx-ink)] text-[var(--pplx-ink)]'
                : 'border-transparent text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
            }`}
          >
            Top
          </button>

          <div className="relative h-full flex items-center">
            <button
              type="button"
              onClick={() => setTopicsDropdownOpen((v) => !v)}
              className={`h-full inline-flex items-center gap-1 px-1 text-[13.5px] font-medium border-b-2 transition-colors cursor-pointer ${
                selectedTopic !== 'Top'
                  ? 'border-[var(--pplx-ink)] text-[var(--pplx-ink)]'
                  : 'border-transparent text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              <span>{selectedTopic !== 'Top' ? selectedTopic : 'Topics'}</span>
              <PplxIconChevronDown className="w-3.5 h-3.5" />
            </button>

            {topicsDropdownOpen && (
              <div className="absolute left-0 top-11 z-40 w-48 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl py-1.5">
                {DISCOVER_TOPICS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setSelectedTopic(t);
                      setTopicsDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 text-[13px] hover:bg-[var(--pplx-surface-soft)] cursor-pointer ${
                      selectedTopic === t ? 'font-semibold text-[var(--pplx-accent)]' : ''
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => loadFeed(selectedTopic, true)}
            aria-label="Refresh Discover"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(window.location.href).catch(() => {});
              setShareCopied(true);
              window.setTimeout(() => setShareCopied(false), 1600);
            }}
            aria-label="Share Discover"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[12.5px] font-medium hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{shareCopied ? 'Copied' : 'Share'}</span>
          </button>
          {headerActionsSlot}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-8 py-6">
        <div className="max-w-[1060px] mx-auto grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-7 items-start">
          {/* Left Editorial Stream */}
          <div className="space-y-6 min-w-0">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-800 flex items-center justify-between gap-2">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => loadFeed(selectedTopic, true)}
                  className="px-2.5 py-1 rounded-md bg-white border border-red-200 text-[12px] font-medium cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {loading && stories.length === 0 ? (
              <div className="space-y-5">
                <div className="h-56 rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-44 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] animate-pulse" />
                  ))}
                </div>
              </div>
            ) : (
              <>
                {leadStory && (
                  <article className="grid grid-cols-1 sm:grid-cols-[1.15fr_1fr] gap-5 pb-5 border-b border-[var(--pplx-border)] items-center">
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        onClick={() => onSearchTopic(`Summarize and analyze: ${leadStory.title}`)}
                        className="text-left group cursor-pointer"
                      >
                        <h2 className="font-pplx-serif text-[26px] sm:text-[29px] leading-[1.16] text-[var(--pplx-ink)] group-hover:text-[var(--pplx-accent)] transition-colors">
                          {leadStory.title}
                        </h2>
                      </button>
                      <div className="text-[12px] text-[var(--pplx-ink-muted)] flex items-center gap-1.5">
                        <span>Published {leadStory.publishedLabel}</span>
                      </div>
                      <p className="text-[13.5px] text-[var(--pplx-ink-secondary)] leading-relaxed">
                        {leadStory.summary}
                      </p>
                      <div className="flex items-center justify-between pt-2">
                        <a
                          href={leadStory.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]"
                        >
                          <span className="font-pplx-mono">{leadStory.sourceDomain}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setBookmarked((prev) => ({ ...prev, [leadStory.id]: !prev[leadStory.id] }))
                            }
                            aria-label="Save story"
                            className="p-1 text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-accent)] cursor-pointer"
                          >
                            <Heart className={`w-4 h-4 ${bookmarked[leadStory.id] ? 'fill-[var(--pplx-accent)] text-[var(--pplx-accent)]' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSearchTopic(`Summarize and analyze: ${leadStory.title}`)}
                            className="text-[12px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer"
                          >
                            Explore →
                          </button>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSearchTopic(`Summarize and analyze: ${leadStory.title}`)}
                      className="aspect-[16/10] rounded-xl overflow-hidden border border-[var(--pplx-border)] cursor-pointer hover:opacity-95 transition-opacity"
                    >
                      <GridReveal
                        src={buildEditorialCoverDataUrl(leadStory.sourceDomain, 0)}
                        aspect={16 / 10}
                        alt={leadStory.title}
                        caption={`Loading ${leadStory.sourceDomain}`}
                        estimatedDuration={950}
                        className="w-full h-full rounded-none"
                      />
                    </button>
                  </article>
                )}

                {gridStories.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-[var(--pplx-border)]">
                    {gridStories.map((story, idx) => (
                      <article
                        key={story.id}
                        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden flex flex-col justify-between hover:border-[var(--pplx-border-strong)] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onSearchTopic(`Summarize and analyze: ${story.title}`)}
                          className="text-left cursor-pointer"
                        >
                          <div className="aspect-[16/10] overflow-hidden">
                            <GridReveal
                              src={buildEditorialCoverDataUrl(story.sourceDomain, idx + 1)}
                              aspect={16 / 10}
                              alt={story.title}
                              caption={`Loading ${story.sourceDomain}`}
                              estimatedDuration={950}
                              className="w-full h-full rounded-none"
                            />
                          </div>
                          <div className="p-3.5">
                            <h3 className="text-[14px] font-semibold text-[var(--pplx-ink)] leading-snug line-clamp-3">
                              {story.title}
                            </h3>
                          </div>
                        </button>
                        <div className="px-3.5 pb-3 flex items-center justify-between text-[11.5px] text-[var(--pplx-ink-muted)]">
                          <span className="truncate">{story.publishedLabel}</span>
                          <a
                            href={story.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-[var(--pplx-ink)] shrink-0"
                          >
                            Source ↗
                          </a>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                {secondaryStories.map((story, idx) => (
                  <article
                    key={story.id}
                    className="grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-4 pb-5 border-b border-[var(--pplx-border)] items-center"
                  >
                    <button
                      type="button"
                      onClick={() => onSearchTopic(`Summarize and analyze: ${story.title}`)}
                      className="aspect-[16/10] rounded-xl overflow-hidden border border-[var(--pplx-border)] cursor-pointer"
                    >
                      <EditorialCoverArtwork domain={story.sourceDomain} index={idx + 4} />
                    </button>
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => onSearchTopic(`Summarize and analyze: ${story.title}`)}
                        className="text-left cursor-pointer hover:text-[var(--pplx-accent)] transition-colors"
                      >
                        <h3 className="font-pplx-serif text-[22px] leading-snug">{story.title}</h3>
                      </button>
                      <p className="text-[13px] text-[var(--pplx-ink-secondary)] line-clamp-2">
                        {story.summary}
                      </p>
                      <div className="flex items-center gap-3 text-[11.5px] text-[var(--pplx-ink-muted)] pt-1">
                        <span className="font-pplx-mono">{story.sourceDomain}</span>
                        <span>·</span>
                        <span>{story.publishedLabel}</span>
                      </div>
                    </div>
                  </article>
                ))}
              </>
            )}
          </div>

          {/* Right Rail: Make it yours + Market Outlook */}
          <aside className="space-y-4">
            {showMakeItYours && (
              <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-semibold text-[var(--pplx-ink)]">Make it yours</h3>
                    <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5 leading-snug">
                      Select topics and interests to customize your Discover experience
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMakeItYours(false)}
                    aria-label="Dismiss interests"
                    className="p-1 text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
                  >
                    <PplxIconX className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {DISCOVER_TOPICS.map((topic) => {
                    const active = savedInterests.includes(topic);
                    return (
                      <button
                        key={topic}
                        type="button"
                        onClick={() =>
                          setSavedInterests((prev) =>
                            prev.includes(topic) ? prev.filter((x) => x !== topic) : [...prev, topic]
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-[12px] font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--pplx-accent-soft)] border-[var(--pplx-accent)]/40 text-[var(--pplx-accent)]'
                            : 'bg-[var(--pplx-bg)] border-[var(--pplx-border)] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                        }`}
                      >
                        {topic}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem('pplx_discover_interests', JSON.stringify(savedInterests));
                    if (savedInterests[0]) {
                      setSelectedTopic(savedInterests[0]);
                    }
                  }}
                  className="w-full py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] font-medium cursor-pointer transition-colors"
                >
                  Save Interests
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onOpenFinance}
              className="w-full text-left rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 hover:border-[var(--pplx-border-strong)] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[13.5px] font-semibold text-[var(--pplx-ink)] flex items-center gap-1.5">
                  <PplxIconTrendingUp className="w-4 h-4 text-[var(--pplx-accent)]" />
                  <span>Market Outlook</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--pplx-ink-muted)]" />
              </div>
              <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-snug">
                Open live S&amp;P 500, NASDAQ, VIX sparklines, sector heatmaps, and Market Summaries in perfelyniX&#39;s Finance.
              </p>
            </button>
          </aside>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Perplexity Finance Terminal                        */
/* -------------------------------------------------------------------------- */

const FINANCE_TABS = ['US Markets', 'Crypto', 'Earnings', 'Predictions', 'Screener', 'Politicians', 'Watchlist'] as const;

function SparklineSvg({ points, positive }: { points: number[]; positive: boolean }) {
  const vals = points.length >= 2 ? points : [10, 10.2, 10.1, 10.4, 10.6];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min || 1;
  const w = 120;
  const h = 34;
  const pts = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * w;
      const y = h - 4 - ((v - min) / range) * (h - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const stroke = positive ? '#15803d' : '#b91c1c';
  const baselineY = (h / 2).toFixed(1);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-8 overflow-visible" aria-hidden="true">
      <line x1="0" y1={baselineY} x2={w} y2={baselineY} stroke="rgba(31,30,28,0.14)" strokeDasharray="2 2" strokeWidth="1" />
      <polyline fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
}

function FinanceView({
  composerBridge,
  onOpenMobileSidebar,
  headerActionsSlot,
}: {
  composerBridge: ComposerBridgeProps;
  onOpenMobileSidebar?: () => void;
  headerActionsSlot?: React.ReactNode;
}) {
  const [activeTab, setActiveTab] = useState<(typeof FINANCE_TABS)[number]>('US Markets');
  const [tickerQuery, setTickerQuery] = useState('');
  const [bottomInput, setBottomInput] = useState('');
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(() => financeCache.get('US Markets') || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedIdx, setExpandedIdx] = useState<number>(0);
  const [alertSaved, setAlertSaved] = useState(false);
  const [starredTickers, setStarredTickers] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('pplx_finance_stars');
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : { NVDA: true, MSFT: true };
    } catch {
      return { NVDA: true, MSFT: true };
    }
  });

  const loadFinanceTab = async (tabName: string, force = false) => {
    if (!force && financeCache.has(tabName)) {
      setSnapshot(financeCache.get(tabName)!);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tab: tabName }),
      });
      const data = (await res.json()) as { snapshot?: FinanceSnapshot; error?: string };
      if (!res.ok || !data.snapshot) {
        throw new Error(data.error || 'Could not fetch Finance intelligence.');
      }
      financeCache.set(tabName, data.snapshot);
      setSnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load market data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFinanceTab(activeTab);
  }, [activeTab]);

  const toggleStar = (sym: string) => {
    setStarredTickers((prev) => {
      const next = { ...prev, [sym]: !prev[sym] };
      localStorage.setItem('pplx_finance_stars', JSON.stringify(next));
      return next;
    });
  };

  const sectorGroups = useMemo(() => {
    const groups: Record<string, FinanceSnapshot['heatmap']> = {};
    for (const tile of snapshot?.heatmap || []) {
      const sec = tile.sector || 'Equities';
      if (!groups[sec]) groups[sec] = [];
      groups[sec].push(tile);
    }
    return Object.entries(groups);
  }, [snapshot]);

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--pplx-bg)]">
      {/* Top Finance Header matching live-finance.png */}
      <header className="h-12 shrink-0 border-b border-[var(--pplx-border)] px-4 sm:px-6 flex items-center justify-between gap-3 bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 shrink-0">
          {onOpenMobileSidebar && (
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              aria-label="Open navigation"
              className="md:hidden p-1.5 -ml-1 rounded-lg text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <KimiSidebarRailIcon className="w-5 h-5" />
            </button>
          )}
          <span className="text-[14px] font-medium text-[var(--pplx-ink)] underline underline-offset-4 decoration-[var(--pplx-border-strong)]">
            perfelyniX&#39;s Finance
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!tickerQuery.trim()) return;
            composerBridge.onSubmitQuery(`Live financial analysis and latest price action for ${tickerQuery.trim()}`, {
              connector: 'finance',
            });
          }}
          className="hidden sm:flex items-center flex-1 max-w-[360px] relative"
        >
          <PplxIconSearch className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)] absolute left-3" />
          <input
            type="text"
            value={tickerQuery}
            onChange={(e) => setTickerQuery(e.target.value)}
            placeholder="Search for stocks, crypto, and more..."
            className="w-full h-8 rounded-full border border-[var(--pplx-border)] bg-[var(--pplx-surface)] pl-8 pr-3 text-[12.5px] focus:outline-none focus:border-[var(--pplx-border-strong)]"
          />
        </form>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              composerBridge.onSubmitQuery(
                `Build a comprehensive equity research memo and technical outlook for ${activeTab}`,
                { mode: 'computer', connector: 'finance' }
              )
            }
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-[var(--pplx-surface-soft)] text-[12.5px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] cursor-pointer"
          >
            <PplxIconComputer className="w-3.5 h-3.5" />
            <span>Computer for Finance</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAlertSaved(true);
              window.setTimeout(() => setAlertSaved(false), 1800);
            }}
            aria-label="Price Alert"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg hover:bg-[var(--pplx-surface-soft)] text-[12.5px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] cursor-pointer"
          >
            <Bell className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{alertSaved ? 'Alert Armed' : 'Price Alert'}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => loadFinanceTab(activeTab, true)}
            aria-label="Refresh Finance"
            className="p-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {headerActionsSlot}
        </div>
      </header>

      {/* Main Scrollable Terminal + Floating Bottom Composer */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-8 pt-4 pb-8">
        <div className="max-w-[1080px] mx-auto space-y-5">
          {/* Sub-navigation Tabs + Live Sentiment */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pplx-border)] pb-2">
            <div className="flex items-center gap-1 overflow-x-auto">
              {FINANCE_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`px-3 py-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === tab
                      ? 'bg-[var(--pplx-surface)] text-[var(--pplx-ink)] shadow-xs border border-[var(--pplx-border)]'
                      : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {snapshot && (
              <div className="text-right text-[11.5px]">
                <div className="inline-flex items-center gap-1.5 font-medium text-[#15803d]">
                  <span className="inline-flex gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <span key={n} className="w-1 h-2.5 rounded-full bg-[#15803d]/80" />
                    ))}
                  </span>
                  <span>{snapshot.sentimentLabel}</span>
                </div>
                <div className="text-[var(--pplx-ink-muted)]">{snapshot.marketStatus}</div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800 flex items-center justify-between">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => loadFinanceTab(activeTab, true)}
                className="px-2.5 py-1 rounded-md bg-white border border-red-200 text-[12px] font-medium cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {loading && !snapshot ? (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_295px] gap-5">
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="h-28 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] animate-pulse" />
                  ))}
                </div>
                <div className="h-64 rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] animate-pulse" />
              </div>
              <div className="h-80 rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] animate-pulse" />
            </div>
          ) : snapshot ? (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_295px] gap-5 items-start">
              {/* Left Column: Top Assets, Market Summary, S&P 500 Heatmap */}
              <div className="space-y-5 min-w-0">
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between text-[13px] font-medium text-[var(--pplx-ink)]">
                    <span>Top Assets</span>
                    <span className="text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">{activeTab}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {snapshot.topAssets.slice(0, 4).map((asset) => (
                      <button
                        key={asset.symbol}
                        type="button"
                        onClick={() =>
                          composerBridge.onSubmitQuery(`Analyze live price action and catalysts for ${asset.name} (${asset.symbol})`, {
                            connector: 'finance',
                          })
                        }
                        className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-3 text-left hover:border-[var(--pplx-border-strong)] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1 text-[12px]">
                          <span className="font-semibold text-[var(--pplx-ink)] truncate">{asset.name}</span>
                          <span className={`font-medium shrink-0 ${asset.positive ? 'text-[#15803d]' : 'text-[#b91c1c]'}`}>
                            {asset.positive ? '↗' : '↘'} {asset.changePct}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between mt-0.5 text-[12px]">
                          <span className="font-pplx-mono text-[var(--pplx-ink)]">{asset.price}</span>
                          <span className="text-[11px] text-[var(--pplx-ink-muted)]">{asset.changeAbs}</span>
                        </div>
                        <div className="mt-2">
                          <SparklineSvg points={asset.sparkline} positive={asset.positive} />
                        </div>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Market Summary Accordion */}
                <section className="space-y-2">
                  <div className="flex items-center justify-between text-[13px] font-medium text-[var(--pplx-ink)]">
                    <span>Market Summary</span>
                    <span className="text-[11.5px] text-[var(--pplx-ink-muted)]">Grounded live briefing</span>
                  </div>

                  <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] divide-y divide-[var(--pplx-border)]">
                    {snapshot.marketSummaries.map((item, idx) => {
                      const open = expandedIdx === idx;
                      return (
                        <div key={item.title} className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setExpandedIdx(open ? -1 : idx)}
                            className="w-full flex items-center justify-between gap-3 text-left text-[13.5px] font-medium text-[var(--pplx-ink)] cursor-pointer"
                          >
                            <span>{item.title}</span>
                            <ChevronDown
                              className={`w-4 h-4 text-[var(--pplx-ink-muted)] shrink-0 transition-transform ${
                                open ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          {open && (
                            <div className="mt-2 space-y-2">
                              <p className="text-[13px] text-[var(--pplx-ink-secondary)] leading-relaxed">
                                {item.detail}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  composerBridge.onSubmitQuery(`Deep dive: ${item.title}`, {
                                    connector: 'finance',
                                  })
                                }
                                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer"
                              >
                                <PplxIconSearch className="w-3 h-3" />
                                <span>Explore across {item.sourceCount || 24} sources →</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* S&P 500 Sector Heatmap */}
                {sectorGroups.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center justify-between text-[13px] font-medium text-[var(--pplx-ink)]">
                      <span>S&amp;P 500 Heatmap</span>
                      <span className="text-[11.5px] text-[var(--pplx-ink-muted)]">Click any ticker to research</span>
                    </div>

                    <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {sectorGroups.map(([sector, tiles]) => (
                        <div key={sector} className="space-y-1.5">
                          <div className="text-[11.5px] font-medium text-[var(--pplx-ink-secondary)] truncate">
                            {sector}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {tiles.map((t) => (
                              <button
                                key={t.ticker}
                                type="button"
                                onClick={() =>
                                  composerBridge.onSubmitQuery(`Analyze ${t.ticker} latest stock move (${t.change}) and fundamentals`, {
                                    connector: 'finance',
                                  })
                                }
                                className={`rounded-lg px-2.5 py-2 text-left transition-opacity hover:opacity-90 cursor-pointer ${
                                  t.positive
                                    ? 'bg-[#e6f4ea] text-[#137333]'
                                    : 'bg-[#fce8e6] text-[#c5221f]'
                                }`}
                              >
                                <div className="text-[12px] font-semibold font-pplx-mono">{t.ticker}</div>
                                <div className="text-[11px]">{t.change}</div>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>

              {/* Right Rail: Watchlist & Prediction Markets */}
              <aside className="space-y-4">
                <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">Watchlist</h3>
                    <span className="text-[11px] text-[var(--pplx-ink-muted)]">Star to pin</span>
                  </div>
                  <div className="divide-y divide-[var(--pplx-border)]">
                    {snapshot.watchlist.map((item: FinanceAsset) => (
                      <div key={item.symbol} className="py-2 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            composerBridge.onSubmitQuery(`Current outlook, valuation, and news for ${item.name} (${item.symbol})`, {
                              connector: 'finance',
                            })
                          }
                          className="min-w-0 text-left flex-1 cursor-pointer hover:text-[var(--pplx-accent)]"
                        >
                          <div className="text-[13px] font-medium text-[var(--pplx-ink)] truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                            {item.symbol}
                          </div>
                        </button>
                        <div className="text-right shrink-0">
                          <div className="text-[12.5px] font-pplx-mono text-[var(--pplx-ink)]">{item.price}</div>
                          <div className={`text-[11px] font-medium ${item.positive ? 'text-[#15803d]' : 'text-[#b91c1c]'}`}>
                            {item.changePct}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleStar(item.symbol)}
                          aria-label={`Star ${item.symbol}`}
                          className="p-1 text-[var(--pplx-ink-muted)] hover:text-amber-500 cursor-pointer"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              starredTickers[item.symbol] ? 'fill-amber-400 text-amber-500' : ''
                            }`}
                          />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {snapshot.predictions && snapshot.predictions.length > 0 && (
                  <div className="rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 space-y-3">
                    <h3 className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">Prediction Markets</h3>
                    {snapshot.predictions.map((pred) => (
                      <button
                        key={pred.question}
                        type="button"
                        onClick={() =>
                          composerBridge.onSubmitQuery(`Analyze probability & drivers for: ${pred.question}`, {
                            connector: 'finance',
                          })
                        }
                        className="w-full text-left rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-3 space-y-2 hover:border-[var(--pplx-border-strong)] cursor-pointer"
                      >
                        <div className="text-[12.5px] font-semibold text-[var(--pplx-ink)] leading-snug">
                          {pred.question}
                        </div>
                        <div className="space-y-1">
                          {pred.outcomes.map((o) => (
                            <div key={o.label} className="flex items-center justify-between text-[11.5px]">
                              <span className="text-[var(--pplx-ink-secondary)]">{o.label}</span>
                              <span className="flex items-center gap-1.5 font-pplx-mono">
                                <span className="text-[var(--pplx-ink)]">{o.prob}</span>
                                <span className="px-1.5 py-0.5 rounded bg-[#e6f4ea] text-[#137333] text-[10.5px]">
                                  {o.delta}
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </aside>
            </div>
          ) : null}
        </div>
      </div>

      {/* Bottom Sticky Composer matching live-finance.png */}
      <div className="shrink-0 px-4 sm:px-8 pb-4 pt-2 bg-[var(--pplx-bg)]/95 backdrop-blur-xs border-t border-[var(--pplx-border)]">
        <div className="max-w-[740px] mx-auto">
          <SearchComposer
            compact
            value={bottomInput}
            onChange={setBottomInput}
            onSubmit={() => {
              if (!bottomInput.trim()) return;
              composerBridge.onSubmitQuery(bottomInput.trim(), { connector: 'finance' });
              setBottomInput('');
            }}
            isStreaming={composerBridge.isStreaming}
            mode={composerBridge.mode}
            onModeChange={composerBridge.onModeChange}
            model={composerBridge.model}
            onModelChange={composerBridge.onModelChange}
            capability={composerBridge.capability}
            onCapabilityChange={composerBridge.onCapabilityChange}
            effort={composerBridge.effort}
            onEffortChange={composerBridge.onEffortChange}
            incognito={composerBridge.incognito}
            connector={composerBridge.connector}
            onConnectorChange={composerBridge.onConnectorChange}
            attachments={composerBridge.attachments}
            onAttachmentsChange={composerBridge.onAttachmentsChange}
            projects={composerBridge.projects}
            activeProjectId={composerBridge.activeProjectId}
            onSelectProject={composerBridge.onSelectProject}
            plugins={composerBridge.plugins}
            onTogglePlugin={composerBridge.onTogglePlugin}
            onOpenPlans={composerBridge.onOpenPlans}
            onOpenVoiceMode={composerBridge.onOpenVoiceMode}
            placeholder={`Ask anything about ${activeTab.toLowerCase()}`}
          />
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                          Perplexity Academic Hub                           */
/* -------------------------------------------------------------------------- */

const ACADEMIC_DOMAINS = ['Health', 'Law', 'Technology', 'Science', 'Humanities'];

function AcademicView({ composerBridge }: { composerBridge: ComposerBridgeProps }) {
  const [query, setQuery] = useState('');
  const [selectedDomain, setSelectedDomain] = useState('Technology');
  const [stories, setStories] = useState<DiscoverStory[]>(() => discoverCache.get('academic:Technology') || []);
  const [loading, setLoading] = useState(false);

  const loadAcademicDomain = async (domain: string) => {
    setSelectedDomain(domain);
    const cacheKey = `academic:${domain}`;
    if (discoverCache.has(cacheKey)) {
      setStories(discoverCache.get(cacheKey)!);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: `Academic peer-reviewed papers & journals: ${domain}` }),
      });
      const data = (await res.json()) as { stories?: DiscoverStory[] };
      if (res.ok && data.stories) {
        discoverCache.set(cacheKey, data.stories);
        setStories(data.stories);
      }
    } catch {
      // handled gracefully below
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAcademicDomain('Technology');
  }, []);

  const TRENDING_TOPICS = [
    {
      title: 'Technology and computer science',
      query: 'Recent peer-reviewed breakthroughs in reasoning models, distributed systems, and formal verification',
      palette: 'from-[#0d3b66] via-[#1d6fa3] to-[#f4a261]',
    },
    {
      title: 'Political science and economics',
      query: 'Recent empirical studies on AI labor productivity, monetary policy transmission, and global trade',
      palette: 'from-[#6b3a10] via-[#b86b24] to-[#e9c46a]',
    },
    {
      title: 'Finance & quantitative research',
      query: 'Recent academic papers in market microstructure, factor investing, and systemic risk',
      palette: 'from-[#1a1f2c] via-[#5c3c16] to-[#d97706]',
    },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-10 py-10 bg-[var(--pplx-bg)]">
      <div className="max-w-[740px] mx-auto space-y-6">
        {/* Wordmark matching live-academic.png */}
        <div className="text-center pt-4">
          <h1 className="text-[30px] sm:text-[34px] tracking-[-0.03em] text-[var(--pplx-ink)]">
            <span className="font-semibold">perfelyniX&#39;s</span>{' '}
            <span className="font-light text-[var(--pplx-ink-secondary)]">academic</span>
          </h1>
        </div>

        <SearchComposer
          value={query}
          onChange={setQuery}
          onSubmit={() => {
            if (!query.trim()) return;
            composerBridge.onSubmitQuery(query.trim(), { connector: 'academic' });
            setQuery('');
          }}
          isStreaming={composerBridge.isStreaming}
          mode={composerBridge.mode}
          onModeChange={composerBridge.onModeChange}
          model={composerBridge.model}
          onModelChange={composerBridge.onModelChange}
          capability={composerBridge.capability}
          onCapabilityChange={composerBridge.onCapabilityChange}
          effort={composerBridge.effort}
          onEffortChange={composerBridge.onEffortChange}
          incognito={composerBridge.incognito}
          connector={composerBridge.connector}
          onConnectorChange={composerBridge.onConnectorChange}
          attachments={composerBridge.attachments}
          onAttachmentsChange={composerBridge.onAttachmentsChange}
          projects={composerBridge.projects}
          activeProjectId={composerBridge.activeProjectId}
          onSelectProject={composerBridge.onSelectProject}
          plugins={composerBridge.plugins}
          onTogglePlugin={composerBridge.onTogglePlugin}
          onOpenPlans={composerBridge.onOpenPlans}
          onOpenVoiceMode={composerBridge.onOpenVoiceMode}
          placeholder="Explore academic papers, journals, and more"
        />

        {/* 5 Domain Filter Pills */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {ACADEMIC_DOMAINS.map((domain) => (
            <button
              key={domain}
              type="button"
              onClick={() => loadAcademicDomain(domain)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border text-[13px] font-medium transition-colors cursor-pointer ${
                selectedDomain === domain
                  ? 'border-[var(--pplx-ink)] bg-[var(--pplx-surface)] text-[var(--pplx-ink)] shadow-xs'
                  : 'border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              <PplxIconSearch className="w-3.5 h-3.5" />
              <span>{domain}</span>
            </button>
          ))}
        </div>

        {/* Trending Topics Editorial Cards */}
        <section className="space-y-3 pt-2">
          <h2 className="text-[14px] font-medium text-[var(--pplx-ink)]">Trending Topics</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {TRENDING_TOPICS.map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => composerBridge.onSubmitQuery(item.query, { connector: 'academic' })}
                className={`group relative h-36 rounded-xl overflow-hidden bg-gradient-to-br ${item.palette} p-4 text-left flex items-end cursor-pointer shadow-xs hover:shadow-md transition-shadow`}
              >
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                <span className="relative z-10 text-[13.5px] font-medium text-white leading-snug">
                  {item.title}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Live Scholar Feed for Selected Domain */}
        {(loading || stories.length > 0) && (
          <section className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-medium text-[var(--pplx-ink)]">
                Recent Literature · {selectedDomain}
              </h2>
              {loading && <span className="text-[12px] text-[var(--pplx-ink-muted)]">Updating…</span>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {stories.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    composerBridge.onSubmitQuery(`Academic literature breakdown: ${s.title}`, {
                      connector: 'academic',
                    })
                  }
                  className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 text-left hover:border-[var(--pplx-border-strong)] transition-colors cursor-pointer"
                >
                  <div className="text-[11px] font-pplx-mono text-[var(--pplx-accent)] uppercase">
                    {s.sourceDomain} · {s.publishedLabel}
                  </div>
                  <div className="text-[14px] font-semibold text-[var(--pplx-ink)] mt-1 leading-snug">
                    {s.title}
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 line-clamp-2">
                    {s.summary}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                           Perplexity Patents Hub                           */
/* -------------------------------------------------------------------------- */

function PatentsView({ composerBridge }: { composerBridge: ComposerBridgeProps }) {
  const [query, setQuery] = useState('');
  const [bannerOpen, setBannerOpen] = useState(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const POPULAR_PATENT_SEARCHES = [
    {
      title: 'Prior art search',
      desc: 'Find earlier patents and papers that disclose an invention.',
      prompt: 'Run a structured prior art search for: ',
      icon: <FileSearch className="w-4 h-4" />,
    },
    {
      title: 'Find similar patents',
      desc: 'Find the patents closest to one you already know.',
      prompt: 'Find similar patents and backward/forward citations to: ',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      title: 'Technology landscape',
      desc: 'Map the assignees, filing trends and sub-areas of a technology.',
      prompt: 'Map the global patent technology landscape and top assignees for: ',
      icon: <Network className="w-4 h-4" />,
    },
    {
      title: 'Company portfolio',
      desc: 'Break down a company’s patent holdings across technologies.',
      prompt: 'Analyze the active patent portfolio and core CPC classifications of: ',
      icon: <PplxIconGavel className="w-4 h-4" />,
    },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-10 py-10 bg-[var(--pplx-bg)]">
      <div className="max-w-[720px] mx-auto space-y-6">
        <div className="text-center pt-4">
          <h1 className="text-[30px] sm:text-[34px] tracking-[-0.03em] text-[var(--pplx-ink)]">
            <span className="font-semibold">perfelyniX&#39;s</span>{' '}
            <span className="font-light text-[var(--pplx-ink-secondary)]">patents</span>
          </h1>
        </div>

        {bannerOpen && (
          <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-[490px]">
              <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                Patent search now runs on perfelyniX&#39;s Computer
              </div>
              <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-0.5 leading-snug">
                Every search here starts a Computer task with our patent research tools built in — look up a publication or application number directly, or search across assignees, inventors, classifications, and dates.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setQuery('Compare recent USPTO and EPO patent filings for solid-state battery electrolytes');
                  inputRef.current?.focus();
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12.5px] font-medium cursor-pointer"
              >
                Try a search
              </button>
              <button
                type="button"
                onClick={() => setBannerOpen(false)}
                aria-label="Dismiss announcement"
                className="p-1 text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
              >
                <PplxIconX className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13.5px] font-medium text-[var(--pplx-ink)]">Patent Search</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11.5px] text-[var(--pplx-ink-secondary)]">
              <PplxIconComputer className="w-3.5 h-3.5" />
              <span>Powered by Computer</span>
            </span>
          </div>

          <SearchComposer
            inputRef={inputRef}
            value={query}
            onChange={setQuery}
            onSubmit={() => {
              if (!query.trim()) return;
              composerBridge.onSubmitQuery(query.trim(), { mode: 'computer', connector: 'academic' });
              setQuery('');
            }}
            isStreaming={composerBridge.isStreaming}
            mode="computer"
            onModeChange={() => {}}
            hideModeSwitch
            model={composerBridge.model}
            onModelChange={composerBridge.onModelChange}
            capability={composerBridge.capability}
            onCapabilityChange={composerBridge.onCapabilityChange}
            effort={composerBridge.effort}
            onEffortChange={composerBridge.onEffortChange}
            incognito={composerBridge.incognito}
            connector={composerBridge.connector}
            onConnectorChange={composerBridge.onConnectorChange}
            attachments={composerBridge.attachments}
            onAttachmentsChange={composerBridge.onAttachmentsChange}
            projects={composerBridge.projects}
            activeProjectId={composerBridge.activeProjectId}
            onSelectProject={composerBridge.onSelectProject}
            onOpenCreateProject={composerBridge.onOpenCreateProject}
            plugins={composerBridge.plugins}
            onTogglePlugin={composerBridge.onTogglePlugin}
            onOpenPlans={composerBridge.onOpenPlans}
            onOpenVoiceMode={composerBridge.onOpenVoiceMode}
            placeholder="Ask any question about patents"
          />
        </div>

        <section className="space-y-3 pt-2">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--pplx-ink)]">Popular Searches</h2>
            <p className="text-[12.5px] text-[var(--pplx-ink-secondary)]">
              Choose a starting point and Computer will run the patent research.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {POPULAR_PATENT_SEARCHES.map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => {
                  setQuery(item.prompt);
                  inputRef.current?.focus();
                }}
                className="flex items-start gap-3 p-3.5 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:border-[var(--pplx-border-strong)] text-left transition-colors cursor-pointer"
              >
                <span className="w-8 h-8 rounded-lg bg-[var(--pplx-surface-soft)] border border-[var(--pplx-border)] flex items-center justify-center shrink-0 text-[var(--pplx-ink-secondary)]">
                  {item.icon}
                </span>
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">{item.title}</div>
                  <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5 leading-snug">{item.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                            Perplexity Health Hub                           */
/* -------------------------------------------------------------------------- */

function HealthView({ composerBridge }: { composerBridge: ComposerBridgeProps }) {
  const [query, setQuery] = useState('');
  const [sourceFocus, setSourceFocus] = useState<'nejm' | 'bmj' | 'academic'>('nejm');
  const [stories, setStories] = useState<DiscoverStory[]>(() => discoverCache.get('health:Clinical') || []);

  useEffect(() => {
    const cacheKey = 'health:Clinical';
    if (discoverCache.has(cacheKey)) {
      setStories(discoverCache.get(cacheKey)!);
      return;
    }
    fetch('/api/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'Health: Clinical Trials & Evidence-Based Medicine' }),
    })
      .then((r) => r.json())
      .then((data: { stories?: DiscoverStory[] }) => {
        if (data.stories) {
          discoverCache.set(cacheKey, data.stories);
          setStories(data.stories);
        }
      })
      .catch(() => {});
  }, []);

  const HEALTH_STARTERS = [
    { title: 'Clinical trials & endpoints', prompt: 'Compare recent Phase III clinical trial endpoints for metabolic & GLP-1 therapies' },
    { title: 'Biomarkers & lab ranges', prompt: 'Explain ApoB, Lp(a), and hs-CRP cardiovascular risk stratification guidelines' },
    { title: 'Drug & supplement interactions', prompt: 'Review evidence-based interactions and safety considerations for: ' },
    { title: 'Peer-reviewed guidelines', prompt: 'Summarize current NEJM & BMJ consensus treatment guidelines for: ' },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-10 py-10 bg-[var(--pplx-bg)]">
      <div className="max-w-[720px] mx-auto space-y-6">
        <div className="text-center pt-4 space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] text-[11.5px] font-medium">
            <PplxIconHeart className="w-3.5 h-3.5" />
            <span>Evidence-based medical grounding</span>
          </div>
          <h1 className="text-[30px] sm:text-[34px] tracking-[-0.03em] text-[var(--pplx-ink)]">
            <span className="font-semibold">perfelyniX&#39;s</span>{' '}
            <span className="font-light text-[var(--pplx-ink-secondary)]">health</span>
          </h1>
        </div>

        <SearchComposer
          value={query}
          onChange={setQuery}
          onSubmit={() => {
            if (!query.trim()) return;
            composerBridge.onSubmitQuery(query.trim(), { connector: sourceFocus });
            setQuery('');
          }}
          isStreaming={composerBridge.isStreaming}
          mode={composerBridge.mode}
          onModeChange={composerBridge.onModeChange}
          model={composerBridge.model}
          onModelChange={composerBridge.onModelChange}
          capability={composerBridge.capability}
          onCapabilityChange={composerBridge.onCapabilityChange}
          effort={composerBridge.effort}
          onEffortChange={composerBridge.onEffortChange}
          incognito={composerBridge.incognito}
          connector={composerBridge.connector}
          onConnectorChange={composerBridge.onConnectorChange}
          attachments={composerBridge.attachments}
          onAttachmentsChange={composerBridge.onAttachmentsChange}
          projects={composerBridge.projects}
          activeProjectId={composerBridge.activeProjectId}
          onSelectProject={composerBridge.onSelectProject}
          plugins={composerBridge.plugins}
          onTogglePlugin={composerBridge.onTogglePlugin}
          onOpenPlans={composerBridge.onOpenPlans}
          onOpenVoiceMode={composerBridge.onOpenVoiceMode}
          placeholder="Ask clinical questions with NEJM, The BMJ, and peer-reviewed evidence…"
        />

        <div className="flex flex-wrap items-center justify-center gap-2">
          {(
            [
              { id: 'nejm', label: 'NEJM Clinical Evidence' },
              { id: 'bmj', label: 'The BMJ Guidelines' },
              { id: 'academic', label: 'PubMed / Scholarly' },
            ] as const
          ).map((src) => (
            <button
              key={src.id}
              type="button"
              onClick={() => setSourceFocus(src.id)}
              className={`px-3 py-1.5 rounded-lg border text-[12.5px] font-medium transition-colors cursor-pointer ${
                sourceFocus === src.id
                  ? 'border-[var(--pplx-accent)] bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)]'
                  : 'border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
              }`}
            >
              @{src.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {HEALTH_STARTERS.map((st) => (
            <button
              key={st.title}
              type="button"
              onClick={() => setQuery(st.prompt)}
              className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:border-[var(--pplx-border-strong)] p-3.5 text-left cursor-pointer transition-colors"
            >
              <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">{st.title}</div>
              <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5 line-clamp-2">{st.prompt}</p>
            </button>
          ))}
        </div>

        {stories.length > 0 && (
          <section className="space-y-2.5 pt-2">
            <h2 className="text-[14px] font-medium text-[var(--pplx-ink)]">Latest Clinical Updates</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {stories.slice(0, 4).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    composerBridge.onSubmitQuery(`Clinical summary and evidence review: ${s.title}`, {
                      connector: sourceFocus,
                    })
                  }
                  className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 text-left hover:border-[var(--pplx-border-strong)] cursor-pointer transition-colors"
                >
                  <div className="text-[11px] font-pplx-mono text-[var(--pplx-accent)] uppercase">
                    {s.sourceDomain} · {s.publishedLabel}
                  </div>
                  <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)] mt-1 leading-snug">
                    {s.title}
                  </div>
                  <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-1 line-clamp-2">{s.summary}</p>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                       Unified Hub Router Export                            */
/* -------------------------------------------------------------------------- */

export function HubFeedView({
  view,
  onSearchTopic,
  onNavigateView,
  composerBridge,
  onOpenMobileSidebar,
  headerActionsSlot,
}: {
  view: Extract<NavView, 'discover' | 'finance' | 'health' | 'academic' | 'patents'>;
  onSearchTopic: (query: string) => void;
  onNavigateView: (view: NavView) => void;
  composerBridge: ComposerBridgeProps;
  onOpenMobileSidebar?: () => void;
  headerActionsSlot?: React.ReactNode;
}) {
  if (view === 'discover') {
    return (
      <DiscoverView
        onSearchTopic={onSearchTopic}
        onOpenFinance={() => onNavigateView('finance')}
        onOpenMobileSidebar={onOpenMobileSidebar}
        headerActionsSlot={headerActionsSlot}
      />
    );
  }
  if (view === 'finance') {
    return (
      <FinanceView
        composerBridge={composerBridge}
        onOpenMobileSidebar={onOpenMobileSidebar}
        headerActionsSlot={headerActionsSlot}
      />
    );
  }
  if (view === 'academic') {
    return <AcademicView composerBridge={composerBridge} />;
  }
  if (view === 'patents') {
    return <PatentsView composerBridge={composerBridge} />;
  }
  return <HealthView composerBridge={composerBridge} />;
}


