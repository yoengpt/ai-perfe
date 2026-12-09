import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowUpRight,
  Brain,
  Check,
  ChevronRight,
  Cpu,
  FileCode2,
  FileText,
  Film,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Layers,
  MicOff,
  Paperclip,
  Sparkles,
  Square,
  Telescope,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ModelPicker, type PickerCapability, type PickerModel } from '@/components/ui/model-picker';
import {
  classifyAttachmentKind,
  CONNECTORS,
  convertLongTextToTxtAttachment,
  detectComposerTrigger,
  detectLongTextThreshold,
  detectPastedImageUrl,
  formatBytes,
  HERMES_SELECTABLE_MODELS,
} from '../lib/perplexity-utils';
import type {
  AttachedFile,
  CapabilityId,
  ComputerEffort,
  ConnectorId,
  ModelId,
  PluginItem,
  ProjectItem,
  SearchMode,
} from '../types/perplexity';
import { ContextMeter } from './BenchoBlocks';
import {
  ProviderLogoIcon,
  PplxIconChevronDown,
  PplxIconComputer,
  PplxIconEffortGrid,
  PplxIconFolder,
  PplxIconMicrophone,
  PplxIconPlug,
  PplxIconPlusLarge,
  PplxIconSearch,
  VoiceWaveformIcon,
} from './PerplexityIcons';

const PICKER_MODELS: PickerModel[] = [
  {
    id: 'best',
    name: "perfelyniX's Auto",
    provider: "perfelyniX's",
    icon: <ProviderLogoIcon provider="perfelynix" className="size-3.5" />,
    description: 'Smart routing across Bansos, Dahl, MegaSeek & Gemini',
    speed: 4,
    intelligence: 5,
  },
  {
    id: 'hermes-agent',
    name: 'Hermes Agent',
    provider: 'InstaBox Hermes',
    icon: <ProviderLogoIcon provider="hermes" className="size-3.5" />,
    description: 'InstaBox SSH Hermes engine with live switchable model',
    speed: 4,
    intelligence: 5,
  },
  {
    id: 'claude-fable-5.2',
    name: 'Claude Fable 5.2',
    provider: 'Bansos.Gratis',
    icon: <ProviderLogoIcon provider="anthropic" className="size-3.5" />,
    description: 'Bansos · Deep editorial reasoning & nuanced coding',
    speed: 4,
    intelligence: 5,
  },
  {
    id: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    provider: 'Bansos.Gratis',
    icon: <ProviderLogoIcon provider="openai" className="size-3.5" />,
    description: 'Bansos · Frontier architecture & structured tool execution',
    speed: 4,
    intelligence: 5,
  },
  {
    id: 'glm-5.4',
    name: 'GLM-5.4',
    provider: 'Bansos.Gratis',
    icon: <ProviderLogoIcon provider="glm" className="size-3.5" />,
    description: 'Bansos · Latest Zhipu reasoning & bilingual fluency',
    speed: 4,
    intelligence: 5,
  },
  {
    id: 'kimi-k3.1-pro',
    name: 'Kimi K3.1 Pro',
    provider: 'Bansos.Gratis',
    icon: <ProviderLogoIcon provider="kimi" className="size-3.5" />,
    description: 'Bansos · Long-context research synthesis',
    speed: 4,
    intelligence: 5,
  },
  {
    id: 'qwen4-max',
    name: 'Qwen4 Max',
    provider: 'Bansos.Gratis',
    icon: <ProviderLogoIcon provider="qwen" className="size-3.5" />,
    description: 'Bansos · High-precision engineering & math reasoning',
    speed: 4,
    intelligence: 5,
  },
  {
    id: 'deepseek-v4.1-flash-1017',
    name: 'DeepSeek V4.1 1017',
    provider: 'Bansos.Gratis',
    icon: <ProviderLogoIcon provider="deepseek" className="size-3.5" />,
    description: 'Bansos · Rapid chain-of-thought & coding',
    speed: 5,
    intelligence: 5,
  },
  {
    id: 'deepseek-v4.1-flash',
    name: 'DeepSeek V4.1',
    provider: 'MegaSeek & Dahl',
    icon: <ProviderLogoIcon provider="deepseek" className="size-3.5" />,
    description: 'High-speed reasoning, math & code synthesis',
    speed: 5,
    intelligence: 5,
  },
  {
    id: 'glm-5.3-flash',
    name: 'GLM-5.3 Flash',
    provider: 'Dahl Inference',
    icon: <ProviderLogoIcon provider="glm" className="size-3.5" />,
    description: 'Deep reasoning with native Thought stream',
    speed: 3,
    intelligence: 5,
  },
  {
    id: 'gemini-4-hydrogen-fast',
    name: 'Gemini 4 Fast',
    provider: 'Google Gemini',
    icon: <ProviderLogoIcon provider="gemini" className="size-3.5" />,
    description: 'Low-latency grounded web answers',
    speed: 5,
    intelligence: 3,
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Balanced',
    provider: 'Google Gemini',
    icon: <ProviderLogoIcon provider="gemini" className="size-3.5" />,
    description: 'Balanced speed, synthesis & multimodal vision',
    speed: 4,
    intelligence: 4,
  },
  {
    id: 'gemini-4-hydrogen-deep',
    name: 'Gemini 4 Deep',
    provider: 'Google Gemini',
    icon: <ProviderLogoIcon provider="gemini" className="size-3.5" />,
    description: 'Extended multi-step architectural reasoning',
    speed: 3,
    intelligence: 5,
  },
];

const PICKER_CAPABILITIES: Array<PickerCapability & { id: CapabilityId }> = [
  { id: 'auto', label: 'Standard', shortLabel: 'Auto', desc: 'Adaptive search, tools & balanced response speed' },
  { id: 'deep-research', label: 'Deep Research', shortLabel: 'Deep', desc: 'Multi-angle web verification & long cited brief' },
  { id: 'model-council', label: 'Model Council', shortLabel: 'Council', desc: 'Multi-perspective analytical cross-examination' },
];

const EFFORT_OPTIONS: Array<{
  id: ComputerEffort;
  label: string;
  desc: string;
  engineLabel: string;
}> = [
  { id: 'light', label: 'Light', desc: 'Straightforward, everyday tasks.', engineLabel: 'Fast' },
  { id: 'standard', label: 'Standard', desc: 'Balanced research, analysis & structured deliverables.', engineLabel: 'Pro' },
  { id: 'max', label: 'Max', desc: 'Deep multi-step reasoning, architecture & diagrams.', engineLabel: 'Max' },
];

interface SlashModeOption {
  id: string;
  command: string;
  label: string;
  description: string;
  mode?: SearchMode;
  capability?: CapabilityId;
  prefix?: string;
}

const SLASH_MODES: SlashModeOption[] = [
  { id: 'search', command: '/search', label: 'Search', description: 'Fast web-grounded cited answer', mode: 'search' },
  { id: 'computer', command: '/computer', label: 'Computer', description: 'Build deliverables, specs, and workflows', mode: 'computer' },
  { id: 'deep', command: '/deep', label: 'Deep Research', description: 'In-depth multi-angle synthesis', mode: 'search', capability: 'deep-research' },
  { id: 'council', command: '/council', label: 'Model Council', description: 'Compare perspectives across reasoning angles', mode: 'search', capability: 'model-council' },
  { id: 'diagram', command: '/diagram', label: 'Diagram', description: 'Generate an editorial schematic SVG diagram', mode: 'computer', prefix: 'Create a system diagram for: ' },
];

const SEARCH_PLACEHOLDERS = [
  'Type @ for connectors',
  'Type / for search modes',
  'Ask anything…',
];

interface SearchComposerProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: (options?: { keepAsPlainText?: boolean }) => void;
  onStop?: () => void;
  isStreaming?: boolean;
  mode: SearchMode;
  onModeChange: (mode: SearchMode) => void;
  model: ModelId;
  onModelChange: (model: ModelId) => void;
  hermesSubModel?: string;
  onHermesSubModelChange?: (subModelId: string) => void;
  capability?: CapabilityId;
  onCapabilityChange?: (cap: CapabilityId) => void;
  effort?: ComputerEffort;
  onEffortChange?: (effort: ComputerEffort) => void;
  incognito?: boolean;
  hideModeSwitch?: boolean;
  connector: ConnectorId | null;
  onConnectorChange: (c: ConnectorId | null) => void;
  attachments: AttachedFile[];
  onAttachmentsChange: (files: AttachedFile[]) => void;
  projects: ProjectItem[];
  activeProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onOpenCreateProject?: () => void;
  plugins: PluginItem[];
  onTogglePlugin: (id: string) => void;
  onOpenPlans: () => void;
  onOpenVoiceMode: () => void;
  isAuthenticated?: boolean;
  onRequireAuth?: (featureName: string) => void;
  compact?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

export function SearchComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  isStreaming = false,
  mode,
  onModeChange,
  model,
  onModelChange,
  hermesSubModel = 'deepseek-v4.1-flash',
  onHermesSubModelChange,
  capability = 'auto',
  onCapabilityChange,
  effort = 'light',
  onEffortChange,
  incognito = false,
  hideModeSwitch = false,
  connector,
  onConnectorChange,
  attachments,
  onAttachmentsChange,
  projects,
  activeProjectId,
  onSelectProject,
  onOpenCreateProject,
  plugins,
  onTogglePlugin,
  onOpenPlans,
  onOpenVoiceMode,
  isAuthenticated = false,
  onRequireAuth,
  compact = false,
  placeholder,
  autoFocus = false,
  inputRef: externalInputRef,
}: SearchComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = externalInputRef || internalRef;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [plusOpen, setPlusOpen] = useState(false);
  const [plusPane, setPlusPane] = useState<'media' | 'files' | 'cloud' | 'plugins' | 'projects' | 'deep' | 'council' | 'skills'>('media');
  const [modelOpen, setModelOpen] = useState(false);
  const [shelfPopover, setShelfPopover] = useState<'project' | 'plugins' | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState(0);
  const [menuActiveIndex, setMenuActiveIndex] = useState(0);
  const [dismissedTrigger, setDismissedTrigger] = useState(false);
  const [keepRawLongText, setKeepRawLongText] = useState(false);

  const recognitionRef = useRef<unknown>(null);

  const longTextInfo = useMemo(() => detectLongTextThreshold(value), [value]);

  useEffect(() => {
    if (!longTextInfo.isOverThreshold && keepRawLongText) {
      setKeepRawLongText(false);
    }
  }, [longTextInfo.isOverThreshold, keepRawLongText]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPlaceholderIndex((i) => (i + 1) % SEARCH_PLACEHOLDERS.length);
    }, 3400);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPlusOpen(false);
        setModelOpen(false);
        setShelfPopover(null);
        setDismissedTrigger(true);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(200, Math.max(compact ? 40 : 48, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [value, compact, textareaRef]);

  const triggerMatch = useMemo(() => {
    if (dismissedTrigger) return null;
    return detectComposerTrigger(value, cursorPos);
  }, [value, cursorPos, dismissedTrigger]);

  const filteredConnectors = useMemo(() => {
    if (!triggerMatch || triggerMatch.type !== 'connector') return [];
    const q = triggerMatch.query;
    return CONNECTORS.filter(
      (c) => c.label.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)
    );
  }, [triggerMatch]);

  const filteredSlashModes = useMemo(() => {
    if (!triggerMatch || triggerMatch.type !== 'slash') return [];
    const q = triggerMatch.query;
    return SLASH_MODES.filter(
      (m) => m.label.toLowerCase().includes(q) || m.command.toLowerCase().includes(`/${q}`)
    );
  }, [triggerMatch]);

  const activeMenuItemsCount =
    triggerMatch?.type === 'connector'
      ? filteredConnectors.length
      : triggerMatch?.type === 'slash'
      ? filteredSlashModes.length
      : 0;

  useEffect(() => {
    setMenuActiveIndex(0);
  }, [triggerMatch?.type, triggerMatch?.query]);

  const applyConnectorSelection = (selectedId: ConnectorId) => {
    if (!triggerMatch) return;
    const before = value.slice(0, triggerMatch.startIndex);
    const after = value.slice(cursorPos);
    const nextText = `${before}${after}`.replace(/^\s+/, '');
    onChange(nextText);
    onConnectorChange(selectedId);
    setDismissedTrigger(true);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const applySlashSelection = (item: SlashModeOption) => {
    if (!triggerMatch) return;
    const before = value.slice(0, triggerMatch.startIndex);
    const after = value.slice(cursorPos);
    const combined = `${before}${item.prefix || ''}${after}`.replace(/^\s+/, '');
    onChange(combined);
    if (item.mode) onModeChange(item.mode);
    if (item.capability) onCapabilityChange?.(item.capability);
    setDismissedTrigger(true);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleFileInput = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const parsed: AttachedFile[] = [];
    for (const file of Array.from(files).slice(0, 4)) {
      const id = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const kind = classifyAttachmentKind(file.type, file.name);
      if (kind === 'image') {
        const { base64Data, previewUrl } = await new Promise<{ base64Data: string; previewUrl: string }>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            resolve({
              previewUrl: result,
              base64Data: result.includes(',') ? result.split(',')[1] : result,
            });
          };
          reader.readAsDataURL(file);
        });
        parsed.push({
          id,
          name: file.name,
          mimeType: file.type || 'image/png',
          size: file.size,
          kind: 'image',
          previewUrl,
          base64Data,
        });
      } else if (kind === 'video') {
        const previewUrl = URL.createObjectURL(file);
        const durationSec = await new Promise<number | undefined>((resolve) => {
          const vid = document.createElement('video');
          vid.preload = 'metadata';
          vid.onloadedmetadata = () => {
            const dur = Number.isFinite(vid.duration) ? Math.round(vid.duration) : undefined;
            resolve(dur);
          };
          vid.onerror = () => resolve(undefined);
          vid.src = previewUrl;
        });
        let base64Data: string | undefined;
        if (file.size <= 4 * 1024 * 1024) {
          base64Data = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const result = typeof reader.result === 'string' ? reader.result : '';
              resolve(result.includes(',') ? result.split(',')[1] : result);
            };
            reader.readAsDataURL(file);
          });
        }
        parsed.push({
          id,
          name: file.name,
          mimeType: file.type || 'video/mp4',
          size: file.size,
          kind: 'video',
          previewUrl,
          durationSec,
          base64Data,
        });
      } else {
        const rawText = await file.text().catch(() => '');
        const sliced = rawText.slice(0, 24000);
        parsed.push({
          id,
          name: file.name,
          mimeType: file.type || 'text/plain',
          size: file.size,
          kind,
          lineCount: sliced ? sliced.split(/\r?\n/).length : 0,
          charCount: sliced.length,
          textContent: sliced,
        });
      }
    }
    onAttachmentsChange([...attachments, ...parsed].slice(0, 4));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (mediaInputRef.current) {
      mediaInputRef.current.value = '';
    }
    setPlusOpen(false);
  };

  const handleConvertLongTextToTxt = () => {
    const converted = convertLongTextToTxtAttachment(value);
    onAttachmentsChange([...attachments, converted.attachment].slice(0, 4));
    onChange(converted.promptText);
    setKeepRawLongText(false);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const toggleDictation = () => {
    setDictationError(null);
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setDictationError('Voice dictation is not supported in this browser.');
      return;
    }

    if (isDictating && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setIsDictating(false);
      return;
    }

    const rec = new (SpeechRec as new () => {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    })();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i++) {
        transcript += ev.results[i][0]?.transcript || '';
      }
      if (transcript.trim()) {
        onChange(transcript.trim());
      }
    };
    rec.onerror = () => setIsDictating(false);
    rec.onend = () => setIsDictating(false);
    recognitionRef.current = rec;
    setIsDictating(true);
    rec.start();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (triggerMatch && activeMenuItemsCount > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMenuActiveIndex((i) => (i + 1) % activeMenuItemsCount);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMenuActiveIndex((i) => (i - 1 + activeMenuItemsCount) % activeMenuItemsCount);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        if (triggerMatch.type === 'connector') {
          const item = filteredConnectors[menuActiveIndex];
          if (item) applyConnectorSelection(item.id);
        } else {
          const item = filteredSlashModes[menuActiveIndex];
          if (item) applySlashSelection(item);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedTrigger(true);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if ((value.trim() || attachments.length > 0) && !isStreaming) {
        onSubmit({ keepAsPlainText: keepRawLongText });
      }
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = e.clipboardData?.files;
    if (pastedFiles && pastedFiles.length > 0) {
      const hasMedia = Array.from(pastedFiles).some(
        (f) => f.type.startsWith('image/') || f.type.startsWith('video/')
      );
      if (hasMedia) {
        e.preventDefault();
        await handleFileInput(pastedFiles);
        return;
      }
    }

    const pastedText = e.clipboardData?.getData('text/plain') || '';
    const imageUrl = detectPastedImageUrl(pastedText);
    if (imageUrl) {
      let hostname = 'internet-image';
      try {
        hostname = new URL(imageUrl).hostname.replace(/^www\./, '');
      } catch {
        hostname = 'internet-image';
      }
      const nextAttachment: AttachedFile = {
        id: `img-url-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${hostname}-image.jpg`,
        mimeType: 'image/jpeg',
        size: 0,
        kind: 'image',
        previewUrl: imageUrl,
      };
      onAttachmentsChange([...attachments, nextAttachment].slice(0, 4));
      if (pastedText.trim() === imageUrl) {
        e.preventDefault();
      }
    }
  };

  const activeEffortObj = EFFORT_OPTIONS.find((e) => e.id === effort) || EFFORT_OPTIONS[0];
  const activeProjectObj = projects.find((p) => p.id === activeProjectId) || null;
  const activeConnectorObj = CONNECTORS.find((c) => c.id === connector) || null;
  const canSend = value.trim().length > 0 || attachments.length > 0;
  const showComputerHalo = mode === 'computer' && !compact && !incognito;
  const pillLayoutId = compact ? 'composer-mode-pill-thread' : 'composer-mode-pill-home';

  const effectivePlaceholder =
    placeholder ||
    (incognito
      ? 'Ask anything…'
      : mode === 'computer'
      ? 'Do anything…'
      : SEARCH_PLACEHOLDERS[placeholderIndex]);

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,.txt,.md,.csv,.json,.ts,.tsx,.js,.py,.pdf"
        className="hidden"
        onChange={(e) => handleFileInput(e.target.files)}
      />
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => handleFileInput(e.target.files)}
      />

      {/* Grok-style >3,000-character long text to .txt prompt */}
      <AnimatePresence>
        {longTextInfo.isOverThreshold && !keepRawLongText && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            className="mb-2 rounded-2xl border border-[#d97757]/35 bg-[#fdf6f2] dark:bg-[#2a211d] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-[#d97757] shrink-0" />
              <p className="text-[12.5px] text-[var(--pplx-ink)] leading-snug">
                Teks sangat panjang (<strong>{longTextInfo.length.toLocaleString()}</strong> karakter). Mau dijadikan file{' '}
                <code className="font-pplx-mono text-[11.5px] px-1 py-0.5 rounded bg-black/5 dark:bg-white/10">.txt</code> atau tetap teks?
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleConvertLongTextToTxt}
                className="px-2.5 py-1 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[12px] font-medium cursor-pointer transition-colors"
              >
                Jadikan file .txt
              </button>
              <button
                type="button"
                onClick={() => setKeepRawLongText(true)}
                className="px-2.5 py-1 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)] text-[12px] font-medium cursor-pointer transition-colors"
              >
                Tetap teks
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Outer Halo Shell: Computer Teal Halo OR Claude.ai Incognito #2B2A27 Frame */}
      <div
        data-computer-halo={showComputerHalo ? 'true' : 'false'}
        data-incognito-composer={incognito ? 'true' : 'false'}
        className={`transition-[background-color,border-color,box-shadow,padding] duration-200 ease-[var(--ease-pplx)] ${
          incognito
            ? 'rounded-[20px] bg-transparent p-0 border border-transparent'
            : showComputerHalo
            ? 'rounded-[20px] bg-[#F3ECE7]/90 dark:bg-[#2B2A27]/90 p-[3px] shadow-[0_6px_26px_rgba(201,100,66,0.10)] border border-[#C96442]/25'
            : 'rounded-[18px] p-0 border border-transparent'
        }`}
      >
        <div
          className={`rounded-[17px] transition-[border-color,box-shadow,background-color] duration-200 ${
            incognito
              ? 'bg-[#2B2A27] text-[#F4F2ED] border border-white/[0.11] shadow-[0_6px_24px_rgba(0,0,0,0.28)]'
              : showComputerHalo
              ? 'bg-[var(--pplx-surface)] border border-[#C96442]/50 shadow-[0_2px_12px_rgba(201,100,66,0.08)]'
              : 'bg-[var(--pplx-surface)] border border-[var(--pplx-border-strong)] shadow-[0_2px_12px_rgba(31,30,28,0.04)] focus-within:border-[rgba(31,30,28,0.3)] focus-within:shadow-[0_4px_20px_rgba(31,30,28,0.07)]'
          } ${compact ? 'px-3.5 py-2.5' : 'px-4 pt-3.5 pb-3'}`}
        >
          {/* Active Context & Visually Distinct Media/File Chips */}
          {(activeConnectorObj || activeProjectObj || attachments.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              {activeConnectorObj && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] text-[12px] font-medium">
                  <span>@{activeConnectorObj.label}</span>
                  <button
                    type="button"
                    onClick={() => onConnectorChange(null)}
                    aria-label={`Remove ${activeConnectorObj.label} connector`}
                    className="hover:opacity-70 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {activeProjectObj && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)] text-[12px] font-medium">
                  <PplxIconFolder className="w-3 h-3 text-[var(--pplx-ink-secondary)]" />
                  <span>{activeProjectObj.name}</span>
                  <button
                    type="button"
                    onClick={() => onSelectProject(null)}
                    aria-label="Clear project context"
                    className="hover:opacity-70 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {attachments.map((file) => {
                const kind = file.kind || classifyAttachmentKind(file.mimeType, file.name);
                if (kind === 'image' && (file.previewUrl || file.base64Data)) {
                  const src = file.previewUrl || `data:${file.mimeType};base64,${file.base64Data}`;
                  return (
                    <div
                      key={file.id}
                      data-attachment-kind="image"
                      className="inline-flex items-center gap-2 pr-2 pl-1 py-1 rounded-xl border border-emerald-500/25 bg-emerald-50/70 text-[12px] text-[#1F1E1C]"
                    >
                      <img src={src} alt={file.name} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                      <div className="min-w-0 max-w-[130px]">
                        <div className="truncate font-medium leading-tight">{file.name}</div>
                        <div className="text-[10px] font-pplx-mono text-emerald-700">
                          PHOTO · {file.size > 0 ? formatBytes(file.size) : 'WEB'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAttachmentsChange(attachments.filter((f) => f.id !== file.id))}
                        aria-label={`Remove ${file.name}`}
                        className="p-0.5 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }
                if (kind === 'video') {
                  return (
                    <div
                      key={file.id}
                      data-attachment-kind="video"
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-violet-500/25 bg-violet-50/80 text-[12px] text-[#1F1E1C]"
                    >
                      <div className="w-7 h-7 rounded-lg bg-violet-600 text-white flex items-center justify-center shrink-0">
                        <Film className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 max-w-[140px]">
                        <div className="truncate font-medium leading-tight">{file.name}</div>
                        <div className="text-[10px] font-pplx-mono text-violet-700">
                          VIDEO{file.durationSec ? ` · ${file.durationSec}s` : ''} · {formatBytes(file.size)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAttachmentsChange(attachments.filter((f) => f.id !== file.id))}
                        aria-label={`Remove ${file.name}`}
                        className="p-0.5 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }
                if (kind === 'txt') {
                  return (
                    <div
                      key={file.id}
                      data-attachment-kind="txt"
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-[#d97757]/35 bg-[#fdf4ef] text-[12px] text-[#1F1E1C]"
                    >
                      <div className="w-7 h-7 rounded-lg bg-[#d97757] text-white flex items-center justify-center shrink-0">
                        <FileText className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 max-w-[140px]">
                        <div className="truncate font-medium leading-tight">{file.name}</div>
                        <div className="text-[10px] font-pplx-mono text-[#b3583b]">
                          TXT{file.lineCount ? ` · ${file.lineCount}L` : ''} · {formatBytes(file.size)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAttachmentsChange(attachments.filter((f) => f.id !== file.id))}
                        aria-label={`Remove ${file.name}`}
                        className="p-0.5 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }
                if (kind === 'code') {
                  return (
                    <div
                      key={file.id}
                      data-attachment-kind="code"
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-sky-500/25 bg-sky-50/80 text-[12px] text-[#1F1E1C]"
                    >
                      <FileCode2 className="w-4 h-4 text-sky-600 shrink-0" />
                      <div className="min-w-0 max-w-[140px]">
                        <div className="truncate font-medium leading-tight">{file.name}</div>
                        <div className="text-[10px] font-pplx-mono text-sky-700">CODE · {formatBytes(file.size)}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAttachmentsChange(attachments.filter((f) => f.id !== file.id))}
                        aria-label={`Remove ${file.name}`}
                        className="p-0.5 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }
                return (
                  <div
                    key={file.id}
                    data-attachment-kind="document"
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[12px] text-[var(--pplx-ink)]"
                  >
                    <Paperclip className="w-3.5 h-3.5 text-[var(--pplx-ink-secondary)] shrink-0" />
                    <span className="max-w-[140px] truncate">{file.name}</span>
                    <span className="text-[10px] font-pplx-mono text-[var(--pplx-ink-muted)]">{formatBytes(file.size)}</span>
                    <button
                      type="button"
                      onClick={() => onAttachmentsChange(attachments.filter((f) => f.id !== file.id))}
                      aria-label={`Remove ${file.name}`}
                      className="hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            value={value}
            autoFocus={autoFocus}
            rows={1}
            aria-label="Ask perfelyniX's"
            placeholder={effectivePlaceholder}
            onChange={(e) => {
              setDismissedTrigger(false);
              setCursorPos(e.target.selectionStart || e.target.value.length);
              onChange(e.target.value);
            }}
            onSelect={(e) => {
              setCursorPos((e.target as HTMLTextAreaElement).selectionStart || 0);
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            className={`w-full resize-none bg-transparent text-[15.5px] leading-[1.45] focus:outline-none focus-visible:outline-none ${
              incognito
                ? 'text-[#f5f3ef] placeholder:text-[#a8a29e]'
                : 'text-[var(--pplx-ink)] placeholder:text-[var(--pplx-ink-muted)]'
            }`}
          />

          {value.length >= 400 && (
            <div className="mt-1.5 flex items-center justify-end">
              <ContextMeter length={value.length} />
            </div>
          )}

          {dictationError && (
            <p className="text-[11.5px] text-amber-700 mt-1">{dictationError}</p>
          )}

          {model === 'hermes-agent' && mode !== 'computer' && (
            <div className="mt-2 pt-2 border-t border-[var(--pplx-border)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <div className="flex items-center gap-1.5 text-[var(--pplx-ink-secondary)]">
                <Cpu className="w-3.5 h-3.5 text-[#C96442]" />
                <span className="font-medium">Hermes Node Engine:</span>
              </div>
              <select
                aria-label="Hermes Engine Model"
                value={hermesSubModel}
                onChange={(e) => onHermesSubModelChange?.(e.target.value)}
                className="h-7 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-2 text-[12px] font-medium text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)] cursor-pointer"
              >
                {HERMES_SELECTABLE_MODELS.map((hm) => (
                  <option key={hm.id} value={hm.id}>
                    {hm.label} ({hm.providerLabel})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Bottom Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-y-2 gap-x-1.5 mt-2.5">
            {/* Left side: + button & Search | Computer segmented toggle */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  setPlusOpen((v) => !v);
                  setModelOpen(false);
                  setShelfPopover(null);
                }}
                aria-label="Add files, plugins, and more"
                aria-expanded={plusOpen}
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                  plusOpen
                    ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                    : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <motion.span
                  animate={{ rotate: plusOpen ? 45 : 0 }}
                  transition={{ duration: 0.18 }}
                  className="inline-flex items-center justify-center"
                >
                  <PplxIconPlusLarge className="w-4 h-4" />
                </motion.span>
              </motion.button>

              {!hideModeSwitch && (
                <div
                  role="tablist"
                  aria-label="Execution mode"
                  className={`relative inline-flex items-center rounded-full p-0.5 border ${
                    incognito
                      ? 'bg-[#201f1c] border-white/10'
                      : 'bg-[var(--pplx-surface-soft)] border-[var(--pplx-border)]'
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'search'}
                    onClick={() => {
                      onModeChange('search');
                      setModelOpen(false);
                    }}
                    className={`relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12.5px] sm:text-[13px] font-medium transition-colors cursor-pointer ${
                      mode === 'search'
                        ? 'text-[var(--pplx-ink)]'
                        : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                    }`}
                  >
                    {mode === 'search' && (
                      <motion.span
                        layoutId={pillLayoutId}
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 -z-10 rounded-full bg-[var(--pplx-surface)] shadow-xs border border-[var(--pplx-border)]"
                      />
                    )}
                    <PplxIconSearch className="w-3.5 h-3.5" />
                    <span>Search</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'computer'}
                    onClick={() => {
                      onModeChange('computer');
                      setModelOpen(false);
                    }}
                    className={`relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12.5px] sm:text-[13px] font-medium transition-colors cursor-pointer ${
                      mode === 'computer'
                        ? 'text-[var(--pplx-ink)]'
                        : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                    }`}
                  >
                    {mode === 'computer' && (
                      <motion.span
                        layoutId={pillLayoutId}
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 -z-10 rounded-full bg-[var(--pplx-surface)] shadow-xs border border-[#C96442]/45"
                      />
                    )}
                    <PplxIconComputer className="w-3.5 h-3.5" />
                    <span>Computer</span>
                  </button>
                </div>
              )}
            </div>

            {/* Right side: Capabilities + ModelPicker (Search) or Effort Selector (Computer), Dictation, Voice/Submit */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {mode === 'computer' ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setModelOpen((v) => !v);
                      setPlusOpen(false);
                      setShelfPopover(null);
                    }}
                    aria-expanded={modelOpen}
                    aria-label="Select Computer effort"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 sm:py-1.5 rounded-full text-[12px] sm:text-[13px] font-medium transition-colors cursor-pointer ${
                      modelOpen
                        ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                        : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
                    }`}
                  >
                    <PplxIconEffortGrid level={effort} className="w-3.5 h-3.5 text-[var(--pplx-ink-secondary)]" />
                    <span>{activeEffortObj.label}</span>
                    <PplxIconChevronDown className="w-3.5 h-3.5" />
                  </button>

                  <AnimatePresence>
                    {modelOpen && (
                      <motion.div
                        role="menu"
                        initial={{ opacity: 0, y: 6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.97 }}
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className={`absolute right-0 z-50 w-[260px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl p-3.5 ${
                          compact ? 'bottom-full mb-2' : 'bottom-full mb-2 sm:bottom-auto sm:top-full sm:mt-2'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2.5">
                          <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                            <PplxIconEffortGrid level={effort} className="w-4 h-4 text-[var(--pplx-ink)]" />
                            <span>{activeEffortObj.label}</span>
                          </div>
                          <span className="text-[11px] font-pplx-mono px-1.5 py-0.5 rounded bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)]">
                            {activeEffortObj.engineLabel}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#F3ECE7] dark:bg-[#2B2A27] border border-[#C96442]/25">
                          {EFFORT_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                onEffortChange?.(opt.id);
                                setModelOpen(false);
                              }}
                              className={`py-1 rounded-full text-[11.5px] font-medium transition-[background-color,color,box-shadow] cursor-pointer ${
                                effort === opt.id
                                  ? 'bg-[var(--pplx-surface)] text-[#C96442] dark:text-[#D97757] shadow-xs ring-1 ring-[#C96442]/45'
                                  : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-2.5 text-center">
                          {activeEffortObj.desc}
                        </p>

                        <div className="mt-3 pt-2 border-t border-[var(--pplx-border)]">
                          <button
                            type="button"
                            onClick={() => {
                              setModelOpen(false);
                              onOpenPlans();
                            }}
                            className="w-full flex items-center justify-between text-[12.5px] font-medium text-[var(--pplx-ink)] hover:text-[var(--pplx-accent)] cursor-pointer"
                          >
                            <span>Upgrade effort limits</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <ModelPicker
                  models={PICKER_MODELS}
                  value={model}
                  onChange={(id) => onModelChange(id as ModelId)}
                  capabilities={PICKER_CAPABILITIES}
                  capabilityValue={capability}
                  onCapabilityChange={
                    onCapabilityChange
                      ? (id) => onCapabilityChange(id as CapabilityId)
                      : undefined
                  }
                  className={`shrink-0 ${
                    incognito ? '[&>button]:text-[#F4F2ED] [&>button]:hover:bg-white/10' : ''
                  }`}
                />
              )}

              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={toggleDictation}
                aria-label={isDictating ? 'Stop dictation' : 'Dictation'}
                title={isDictating ? 'Stop dictation' : 'Voice dictation'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isDictating
                    ? 'bg-red-50 text-red-600'
                    : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                {isDictating ? <MicOff className="w-4 h-4" /> : <PplxIconMicrophone className="w-4 h-4" />}
              </motion.button>

              {isStreaming ? (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={onStop}
                  aria-label="Stop generating"
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    incognito
                      ? 'bg-[#d97757] hover:bg-[#c46547] text-white'
                      : 'bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white'
                  }`}
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </motion.button>
              ) : canSend ? (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => onSubmit({ keepAsPlainText: keepRawLongText })}
                  aria-label="Submit"
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    incognito
                      ? 'bg-[#d97757] hover:bg-[#c46547] text-white'
                      : 'bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white'
                  }`}
                >
                  <ArrowUp className="w-4 h-4" strokeWidth={2} />
                </motion.button>
              ) : (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => {
                    if (!isAuthenticated && onRequireAuth) {
                      onRequireAuth('Voice Mode');
                      return;
                    }
                    onOpenVoiceMode();
                  }}
                  aria-label="Use voice mode"
                  title="Use voice mode"
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    incognito
                      ? 'bg-[#3b3733] hover:bg-[#d97757] text-[#F4F2ED]'
                      : 'bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white'
                  }`}
                >
                  <VoiceWaveformIcon className="w-3.5 h-3.5" />
                </motion.button>
              )}
            </div>
          </div>
        </div>

        {/* Computer Mode Bottom Halo Shelf: Choose a project & Plugins (matches live-computer.png) */}
        <AnimatePresence initial={false}>
          {showComputerHalo && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-4 px-3.5 py-2 text-[12.5px] text-[var(--pplx-ink-secondary)]">
                <button
                  type="button"
                  onClick={() => {
                    setShelfPopover((v) => (v === 'project' ? null : 'project'));
                    setPlusOpen(false);
                    setModelOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 hover:text-[var(--pplx-ink)] transition-colors cursor-pointer"
                >
                  <PplxIconFolder className="w-3.5 h-3.5" />
                  <span>{activeProjectObj ? activeProjectObj.name : 'Choose a project'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShelfPopover((v) => (v === 'plugins' ? null : 'plugins'));
                    setPlusOpen(false);
                    setModelOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 hover:text-[var(--pplx-ink)] transition-colors cursor-pointer"
                >
                  <PplxIconPlug className="w-3.5 h-3.5" />
                  <span>{activeConnectorObj ? `Plugin: ${activeConnectorObj.label}` : 'Plugins'}</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Computer Shelf Popovers (Choose a project / Plugins) */}
      <AnimatePresence>
        {shelfPopover && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className={`absolute left-3 z-50 w-[290px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl p-2.5 ${
              compact ? 'bottom-full mb-2' : 'mt-1.5'
            }`}
          >
            {shelfPopover === 'project' ? (
              <div>
                <div className="flex items-center justify-between px-2 py-1 mb-1">
                  <span className="text-[12px] font-semibold text-[var(--pplx-ink)]">Select project</span>
                  {onOpenCreateProject && (
                    <button
                      type="button"
                      onClick={() => {
                        setShelfPopover(null);
                        onOpenCreateProject();
                      }}
                      className="text-[11.5px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer"
                    >
                      + New project
                    </button>
                  )}
                </div>
                {projects.length === 0 ? (
                  <p className="px-2 py-2 text-[12px] text-[var(--pplx-ink-muted)]">
                    No projects yet. Create one to attach persistent instructions to Computer tasks.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {projects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectProject(activeProjectId === p.id ? null : p.id);
                          setShelfPopover(null);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] cursor-pointer ${
                          activeProjectId === p.id
                            ? 'bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] font-medium'
                            : 'hover:bg-[var(--pplx-surface-soft)]'
                        }`}
                      >
                        <span className="truncate">{p.name}</span>
                        {activeProjectId === p.id && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div>
                <div className="px-2 py-1 mb-1 text-[12px] font-semibold text-[var(--pplx-ink)]">
                  Computer Plugins
                </div>
                <div className="space-y-1 max-h-52 overflow-y-auto">
                  {plugins.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        onTogglePlugin(pl.id);
                        if (['web', 'academic', 'finance', 'code', 'nejm', 'rsc', 'bmj'].includes(pl.id)) {
                          onConnectorChange(pl.id as ConnectorId);
                          setShelfPopover(null);
                        }
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12.5px] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                    >
                      <span className="truncate font-medium">{pl.name}</span>
                      <span className="text-[10.5px] font-pplx-mono text-[var(--pplx-accent)]">
                        {pl.enabled ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* @ Connectors & / Search Modes Typeahead Popover */}
      <AnimatePresence>
        {triggerMatch && activeMenuItemsCount > 0 && (
          <motion.div
            role="listbox"
            aria-label={triggerMatch.type === 'connector' ? 'Connectors' : 'Search modes'}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.14 }}
            className={`absolute left-0 right-auto z-50 w-[300px] rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl py-1.5 ${
              compact ? 'bottom-full mb-2' : 'mt-1.5'
            }`}
          >
            <div className="px-3 py-1 text-[11px] font-medium text-[var(--pplx-ink-muted)] uppercase tracking-wider">
              {triggerMatch.type === 'connector' ? 'Connectors' : 'Search modes'}
            </div>
            {triggerMatch.type === 'connector'
              ? filteredConnectors.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={idx === menuActiveIndex}
                    onClick={() => applyConnectorSelection(c.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 text-left transition-colors cursor-pointer ${
                      idx === menuActiveIndex ? 'bg-[var(--pplx-surface-soft)]' : 'hover:bg-[var(--pplx-surface-soft)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[var(--pplx-ink)] flex items-center gap-2">
                        <span>{c.label}</span>
                        <span className="text-[10px] font-pplx-mono px-1.5 py-0.5 rounded bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)]">
                          {c.badge}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-[var(--pplx-ink-muted)] truncate">{c.description}</p>
                    </div>
                  </button>
                ))
              : filteredSlashModes.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={idx === menuActiveIndex}
                    onClick={() => applySlashSelection(m)}
                    className={`w-full flex items-center justify-between px-3 py-2 text-left transition-colors cursor-pointer ${
                      idx === menuActiveIndex ? 'bg-[var(--pplx-surface-soft)]' : 'hover:bg-[var(--pplx-surface-soft)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[var(--pplx-ink)] flex items-center gap-2">
                        <span className="font-pplx-mono text-[12px] text-[var(--pplx-accent)]">{m.command}</span>
                        <span>{m.label}</span>
                      </div>
                      <p className="text-[11.5px] text-[var(--pplx-ink-muted)] truncate">{m.description}</p>
                    </div>
                  </button>
                ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* + Two-Pane Rich Popover (Opens upward in compact ThreadView so it never clips) */}
      <AnimatePresence>
        {plusOpen && (
          <motion.div
            data-slot="plus-popover"
            initial={{ opacity: 0, y: compact ? -6 : 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: compact ? -6 : 6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute left-0 z-50 w-full max-w-[560px] max-h-[calc(100vh-130px)] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-2xl overflow-y-auto grid grid-cols-1 sm:grid-cols-2 ${
              compact ? 'bottom-full mb-2' : 'mt-1.5'
            }`}
          >
            <div className="p-2 border-b sm:border-b-0 sm:border-r border-[var(--pplx-border)] space-y-0.5 max-h-[min(420px,calc(100vh-150px))] overflow-y-auto">
              <button
                type="button"
                onMouseEnter={() => setPlusPane('media')}
                onClick={() => mediaInputRef.current?.click()}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'media' ? 'bg-[var(--pplx-surface-soft)] font-medium' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <ImageIcon className="w-4 h-4 text-[var(--pplx-accent)]" strokeWidth={1.75} />
                <span>Upload Photo / Video</span>
              </button>

              <button
                type="button"
                onMouseEnter={() => setPlusPane('files')}
                onClick={() => fileInputRef.current?.click()}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'files' ? 'bg-[var(--pplx-surface-soft)] font-medium' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <Paperclip className="w-4 h-4 text-[var(--pplx-ink-secondary)]" strokeWidth={1.75} />
                <span>Add documents &amp; code</span>
              </button>

              <button
                type="button"
                onMouseEnter={() => setPlusPane('cloud')}
                onClick={() => setPlusPane('cloud')}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'cloud' ? 'bg-[var(--pplx-surface-soft)] font-medium' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <HardDrive className="w-4 h-4 text-[var(--pplx-ink-secondary)]" strokeWidth={1.75} />
                <span>Add files from cloud</span>
              </button>

              <button
                type="button"
                onMouseEnter={() => setPlusPane('plugins')}
                onClick={() => setPlusPane('plugins')}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'plugins' ? 'bg-[var(--pplx-surface-soft)] font-medium' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <PplxIconPlug className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                  <span>Use a plugin</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)]" />
              </button>

              <button
                type="button"
                onMouseEnter={() => setPlusPane('projects')}
                onClick={() => setPlusPane('projects')}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'projects' ? 'bg-[var(--pplx-surface-soft)] font-medium' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <PplxIconFolder className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                  <span>Work in a project</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)]" />
              </button>

              <div className="my-1 border-t border-[var(--pplx-border)]" />

              <button
                type="button"
                onMouseEnter={() => setPlusPane('deep')}
                onClick={() => {
                  onCapabilityChange?.('deep-research');
                  setPlusOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'deep' ? 'bg-[var(--pplx-surface-soft)]' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Telescope className="w-4 h-4 text-[var(--pplx-ink-secondary)]" strokeWidth={1.75} />
                  <span>Deep Research</span>
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--pplx-surface-soft)] text-[10.5px] text-[var(--pplx-ink-secondary)]">
                  Capability
                </span>
              </button>

              <button
                type="button"
                onMouseEnter={() => setPlusPane('council')}
                onClick={() => {
                  onCapabilityChange?.('model-council');
                  setPlusOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'council' ? 'bg-[var(--pplx-surface-soft)]' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <Layers className="w-4 h-4 text-[var(--pplx-ink-secondary)]" strokeWidth={1.75} />
                <span>Model Council</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onModeChange('computer');
                  onChange((value ? `${value} ` : '') + 'Analyze web page: https://');
                  setPlusOpen(false);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] text-left hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Globe className="w-4 h-4 text-[var(--pplx-ink-secondary)]" strokeWidth={1.75} />
                  <span>Control Browser</span>
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)]" />
              </button>

              <button
                type="button"
                onMouseEnter={() => setPlusPane('skills')}
                onClick={() => {
                  onModeChange('computer');
                  setPlusOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer ${
                  plusPane === 'skills' ? 'bg-[var(--pplx-surface-soft)]' : 'hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Cpu className="w-4 h-4 text-[var(--pplx-ink-secondary)]" strokeWidth={1.75} />
                  <span>Skills</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)]" />
              </button>
            </div>

            {/* Right Pane Details */}
            <div className="p-4 bg-[var(--pplx-bg)] flex flex-col justify-between min-h-[250px]">
              {plusPane === 'media' && (
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pplx-ink)]">
                    <ImageIcon className="w-4 h-4 text-[var(--pplx-accent)]" />
                    <span>Upload Photo or Video</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-relaxed">
                    Kirim foto atau klip video langsung ke dalam percakapan aktif untuk dianalisis secara visual.
                  </p>
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Pilih Foto / Video</span>
                  </button>
                </div>
              )}

              {plusPane === 'files' && (
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pplx-ink)]">
                    <Paperclip className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                    <span>Add documents &amp; files</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-relaxed">
                    Upload photos, videos, code files, CSVs, .txt, or documents for grounded analysis.
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[13px] font-medium cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose files</span>
                  </button>
                </div>
              )}

              {plusPane === 'cloud' && (
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pplx-ink)]">
                    <Globe className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                    <span>Import from local or URL</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-relaxed">
                    Paste any public URL directly into your prompt and perfelyniX&#39;s will inspect it via live web grounding, or attach local files directly.
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[13px] font-medium cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload local file</span>
                  </button>
                </div>
              )}

              {plusPane === 'plugins' && (
                <div>
                  <div className="text-[13px] font-semibold text-[var(--pplx-ink)] mb-2">Active Plugins</div>
                  <div className="space-y-1 max-h-[190px] overflow-y-auto">
                    {plugins.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          onTogglePlugin(pl.id);
                          if (['web', 'academic', 'finance', 'code', 'nejm', 'rsc', 'bmj'].includes(pl.id)) {
                            onConnectorChange(pl.id as ConnectorId);
                            setPlusOpen(false);
                          }
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--pplx-surface)] border border-[var(--pplx-border)] text-[12.5px] cursor-pointer hover:bg-[var(--pplx-surface-soft)]"
                      >
                        <span className="truncate font-medium">{pl.name}</span>
                        <span className="text-[10.5px] font-pplx-mono text-[var(--pplx-accent)]">
                          {pl.enabled ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {plusPane === 'projects' && (
                <div>
                  <div className="text-[13px] font-semibold text-[var(--pplx-ink)] mb-2">Work in a project</div>
                  {projects.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--pplx-ink-secondary)]">
                      No projects yet. Create a project from the sidebar to attach persistent custom instructions.
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-[190px] overflow-y-auto">
                      {projects.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            onSelectProject(activeProjectId === p.id ? null : p.id);
                            setPlusOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12.5px] cursor-pointer ${
                            activeProjectId === p.id
                              ? 'bg-[var(--pplx-accent-soft)] text-[var(--pplx-accent)] font-medium'
                              : 'bg-[var(--pplx-surface)] border border-[var(--pplx-border)]'
                          }`}
                        >
                          <span className="truncate">{p.name}</span>
                          {activeProjectId === p.id && <Check className="w-3.5 h-3.5" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {plusPane === 'deep' && (
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pplx-ink)]">
                    <Telescope className="w-4 h-4 text-[var(--pplx-accent)]" />
                    <span>Deep Research</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-relaxed">
                    Performs extended high-thinking synthesis across authoritative web sources to produce comprehensive cited briefs.
                  </p>
                </div>
              )}

              {plusPane === 'council' && (
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pplx-ink)]">
                    <Layers className="w-4 h-4 text-[var(--pplx-accent)]" />
                    <span>Model Council</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-relaxed">
                    Evaluates complex questions from multiple technical and strategic perspectives before synthesizing a consensus answer.
                  </p>
                </div>
              )}

              {plusPane === 'skills' && (
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pplx-ink)]">
                    <Sparkles className="w-4 h-4 text-[var(--pplx-accent)]" />
                    <span>Computer &amp; Diagram Skills</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-relaxed">
                    Switches into perfelyniX&#39;s Computer mode for architecture blueprints, interactive specs, and crisp SVG schematic diagrams.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
