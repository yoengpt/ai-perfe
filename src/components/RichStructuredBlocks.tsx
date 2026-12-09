import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  GitBranch,
  HelpCircle,
  Info,
  Lightbulb,
  ListChecks,
  Scale,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { autoLinkifyBareUrls } from '../lib/perplexity-utils';
import { sanitizeRichUrl } from '../lib/response-protocol';
import type {
  RichCalloutBlock,
  RichCitationBlock,
  RichFaqBlock,
  RichStatsBlock,
  RichStepsBlock,
  RichTabsBlock,
  RichTimelineBlock,
} from '../types/perplexity';
import { ImageLightboxModal, SafeExternalImage } from './RichMediaBlocks';

export function TimelineRenderer({ block }: { block: RichTimelineBlock }) {
  const [selectedImage, setSelectedImage] = useState<{
    url: string;
    title: string;
    sourceUrl?: string;
    attribution?: string;
  } | null>(null);

  return (
    <div
      data-rich-block="timeline"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--pplx-ink)]">
          <GitBranch className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span>{block.title}</span>
        </div>
        {block.subtitle && (
          <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5">{block.subtitle}</p>
        )}
      </div>

      <div className="p-4 space-y-5">
        {block.steps.map((step, idx) => {
          const num = String(step.stepNumber || idx + 1).padStart(2, '0');
          const isLast = idx === block.steps.length - 1;
          return (
            <div key={`${num}-${idx}`} className="relative flex gap-3.5">
              {/* Hairline editorial spine */}
              <div className="flex flex-col items-center shrink-0">
                <div className="w-7 h-7 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] flex items-center justify-center font-pplx-mono tabular-nums text-[11px] font-semibold text-[var(--pplx-accent)]">
                  {num}
                </div>
                {!isLast && <div className="w-px flex-1 bg-[var(--pplx-border)] mt-1.5" />}
              </div>

              <div className={`min-w-0 flex-1 ${!isLast ? 'pb-2' : ''} space-y-2`}>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] uppercase tracking-wide">
                  <span className="text-[var(--pplx-accent)] font-semibold">{step.stageLabel}</span>
                  {step.date && <span>· {step.date}</span>}
                  {step.badge && <span>· {step.badge}</span>}
                </div>

                <h4 className="text-[15px] font-semibold text-[var(--pplx-ink)] leading-snug">
                  {step.title}
                </h4>

                <div className="text-[13.5px] leading-relaxed text-[var(--pplx-ink-secondary)]">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                    {autoLinkifyBareUrls(step.description)}
                  </ReactMarkdown>
                </div>

                {step.imageUrl && (
                  <div className="rounded-lg overflow-hidden border border-[var(--pplx-border)] bg-black/5 max-w-md">
                    <div className="aspect-video overflow-hidden">
                      <SafeExternalImage
                        src={step.imageUrl}
                        alt={step.title}
                        sourceUrl={step.imageSourceUrl}
                        attribution={step.attribution}
                        onOpenLightbox={() =>
                          setSelectedImage({
                            url: step.imageUrl!,
                            title: step.title,
                            sourceUrl: step.imageSourceUrl,
                            attribution: step.attribution,
                          })
                        }
                      />
                    </div>
                    {(step.attribution || step.imageDomain || step.imageSourceUrl) && (
                      <div className="px-2.5 py-1.5 bg-[var(--pplx-bg)] border-t border-[var(--pplx-border)] flex items-center justify-between gap-2 text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                        <span className="truncate">{step.attribution || step.imageDomain}</span>
                        {step.imageSourceUrl && sanitizeRichUrl(step.imageSourceUrl) && (
                          <a
                            href={sanitizeRichUrl(step.imageSourceUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--pplx-accent)] hover:underline shrink-0"
                          >
                            <span>Sumber</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ImageLightboxModal
        src={selectedImage?.url || null}
        title={selectedImage?.title}
        sourceUrl={selectedImage?.sourceUrl}
        attribution={selectedImage?.attribution}
        onClose={() => setSelectedImage(null)}
      />
    </div>
  );
}

export function StepsRenderer({ block }: { block: RichStepsBlock }) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  return (
    <div
      data-rich-block="steps"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--pplx-ink)]">
          <ListChecks className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
          <span>{block.title}</span>
        </div>
        {block.subtitle && (
          <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5">{block.subtitle}</p>
        )}
      </div>

      <div className="divide-y divide-[var(--pplx-border)]">
        {block.items.map((item, idx) => (
          <div key={`${item.stepNumber}-${idx}`} className="p-4 space-y-2.5">
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-md bg-[var(--pplx-surface-soft)] border border-[var(--pplx-border)] flex items-center justify-center font-pplx-mono tabular-nums text-[11.5px] font-semibold text-[var(--pplx-accent)] shrink-0 mt-0.5">
                {item.stepNumber || idx + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <h4 className="text-[14.5px] font-semibold text-[var(--pplx-ink)] leading-snug">
                  {item.title}
                </h4>
                <div className="text-[13.5px] leading-relaxed text-[var(--pplx-ink-secondary)]">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                    {autoLinkifyBareUrls(item.description)}
                  </ReactMarkdown>
                </div>

                {item.codeSnippet && (
                  <div className="rounded-lg border border-[var(--pplx-border)] bg-[#181715] text-[#F4F2ED] overflow-hidden">
                    <div className="flex justify-end px-2.5 py-1 border-b border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(item.codeSnippet || '').catch(() => {});
                          setCopiedIdx(idx);
                          window.setTimeout(() => setCopiedIdx(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-white/75 hover:text-white cursor-pointer"
                      >
                        {copiedIdx === idx ? (
                          <Check className="w-3 h-3 text-[#D97757]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedIdx === idx ? 'Disalin' : 'Salin'}</span>
                      </button>
                    </div>
                    <pre className="p-3 overflow-x-auto text-[12px] font-pplx-mono">
                      <code>{item.codeSnippet}</code>
                    </pre>
                  </div>
                )}

                {item.imageUrl && (
                  <div className="rounded-lg overflow-hidden border border-[var(--pplx-border)] max-w-sm aspect-video bg-black/5">
                    <SafeExternalImage src={item.imageUrl} alt={item.title} />
                  </div>
                )}

                {item.tip && (
                  <div className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] px-3 py-2 text-[12px] text-[var(--pplx-ink-secondary)] flex items-start gap-2">
                    <Lightbulb className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0 mt-0.5" />
                    <span>{item.tip}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FaqRenderer({ block }: { block: RichFaqBlock }) {
  const [openSet, setOpenSet] = useState<Record<number, boolean>>({ 0: true });

  return (
    <div
      data-rich-block="faq"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-4 py-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex items-center gap-2 text-[13px] font-semibold text-[var(--pplx-ink)]">
        <HelpCircle className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
        <span>{block.title}</span>
      </div>
      <div className="divide-y divide-[var(--pplx-border)]">
        {block.items.map((item, idx) => {
          const isOpen = Boolean(openSet[idx]);
          return (
            <div key={idx}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenSet((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-[13.5px] font-medium text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]/50 transition-colors cursor-pointer"
              >
                <span>{item.question}</span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-[var(--pplx-ink-muted)] transition-transform ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {isOpen && (
                <div className="px-4 pb-3.5 text-[13px] leading-relaxed text-[var(--pplx-ink-secondary)]">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                    {autoLinkifyBareUrls(item.answer)}
                  </ReactMarkdown>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CalloutRenderer({ block }: { block: RichCalloutBlock }) {
  const styleMap: Record<
    RichCalloutBlock['variant'],
    {
      container: string;
      icon: React.ReactNode;
      label: string;
    }
  > = {
    info: {
      container: 'border-[var(--pplx-border)] bg-[var(--pplx-bg)]',
      icon: <Info className="w-4 h-4 text-[var(--pplx-accent)] shrink-0" />,
      label: 'Catatan',
    },
    fact: {
      container: 'border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)]',
      icon: <BookOpen className="w-4 h-4 text-[var(--pplx-accent)] shrink-0" />,
      label: 'Fakta Terverifikasi',
    },
    tip: {
      container: 'border-emerald-600/25 bg-emerald-50/40 dark:bg-emerald-950/20',
      icon: <Lightbulb className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />,
      label: 'Tips Praktis',
    },
    warning: {
      container: 'border-amber-600/30 bg-amber-50/50 dark:bg-amber-950/20',
      icon: <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />,
      label: 'Perhatian',
    },
    conflict: {
      container: 'border-rose-600/30 bg-rose-50/50 dark:bg-rose-950/20',
      icon: <Scale className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />,
      label: 'Perbedaan Sumber Terdeteksi',
    },
  };

  const theme = styleMap[block.variant] || styleMap.info;

  return (
    <div
      data-rich-block="callout"
      className={`rounded-xl border ${theme.container} px-4 py-3.5 space-y-2`}
    >
      <div className="flex items-center gap-2">
        {theme.icon}
        <span className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">{block.title}</span>
        <span className="ml-auto text-[10.5px] font-pplx-mono uppercase tracking-wider text-[var(--pplx-ink-muted)]">
          {theme.label}
        </span>
      </div>
      <div className="text-[13px] leading-relaxed text-[var(--pplx-ink-secondary)]">
        <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
          {autoLinkifyBareUrls(block.content)}
        </ReactMarkdown>
      </div>
      {block.sources && block.sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 pt-1 text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)]">
          {block.sources.map((src, i) => {
            const safeUrl = sanitizeRichUrl(src.url);
            return safeUrl ? (
              <a
                key={i}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--pplx-accent)] hover:underline"
              >
                <span>{src.label}</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            ) : (
              <span key={i}>{src.label}</span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function StatsRenderer({ block }: { block: RichStatsBlock }) {
  return (
    <div
      data-rich-block="stats"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      {(block.title || block.subtitle) && (
        <div className="px-4 py-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]">
          {block.title && (
            <div className="text-[13px] font-semibold text-[var(--pplx-ink)]">{block.title}</div>
          )}
          {block.subtitle && (
            <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5">{block.subtitle}</p>
          )}
        </div>
      )}
      <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {block.items.map((st, idx) => (
          <div
            key={idx}
            className="rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] px-3.5 py-2.5 space-y-1"
          >
            <div className="text-[11.5px] text-[var(--pplx-ink-muted)] truncate">{st.label}</div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[18px] font-semibold text-[var(--pplx-ink)] font-pplx-mono tabular-nums">
                {st.value}
              </span>
              {st.delta && (
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-pplx-mono font-medium ${
                    st.positive === false
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {st.positive === false ? (
                    <TrendingDown className="w-3 h-3" />
                  ) : (
                    <TrendingUp className="w-3 h-3" />
                  )}
                  <span>{st.delta}</span>
                </span>
              )}
            </div>
            {st.detail && (
              <div className="text-[11px] text-[var(--pplx-ink-secondary)] leading-snug">
                {st.detail}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function TabsRenderer({ block }: { block: RichTabsBlock }) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const activeTab = block.tabs[Math.min(activeIdx, Math.max(0, block.tabs.length - 1))];
  if (!activeTab) return null;

  return (
    <div
      data-rich-block="tabs"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex flex-wrap items-center justify-between gap-2">
        {block.title && (
          <span className="text-[12.5px] font-semibold text-[var(--pplx-ink)]">{block.title}</span>
        )}
        <div role="tablist" className="flex flex-wrap items-center gap-1">
          {block.tabs.map((tb, idx) => {
            const active = idx === activeIdx;
            return (
              <button
                key={tb.id || idx}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveIdx(idx)}
                className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--pplx-btn-dark)] text-white'
                    : 'text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                {tb.label}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" className="p-4 space-y-3">
        {activeTab.summary && (
          <div className="text-[12.5px] font-medium text-[var(--pplx-ink-secondary)]">
            {activeTab.summary}
          </div>
        )}
        {activeTab.content && (
          <div className="text-[14px] leading-relaxed text-[var(--pplx-ink)]">
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
              {autoLinkifyBareUrls(activeTab.content)}
            </ReactMarkdown>
          </div>
        )}
        {activeTab.code && activeTab.code.snippet && (
          <div className="rounded-lg border border-[var(--pplx-border)] bg-[#181715] text-[#F4F2ED] overflow-hidden">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10 text-[11px] font-pplx-mono">
              <span>{activeTab.code.language}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(activeTab.code?.snippet || '').catch(() => {});
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }}
                className="inline-flex items-center gap-1 text-white/75 hover:text-white cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-[#D97757]" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
            <pre className="p-3 overflow-x-auto text-[12.5px] font-pplx-mono">
              <code>{activeTab.code.snippet}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

export function CitationBlockRenderer({ block }: { block: RichCitationBlock }) {
  return (
    <div
      data-rich-block="citation"
      className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] overflow-hidden"
    >
      <div className="px-3.5 py-2 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-[var(--pplx-ink)]">
          {block.title || 'Referensi Sumber'}
        </span>
        <span className="text-[11px] font-pplx-mono tabular-nums text-[var(--pplx-ink-muted)]">
          {block.sources.length} rujukan
        </span>
      </div>
      <div className="divide-y divide-[var(--pplx-border)]">
        {block.sources.map((src) => {
          const safeUrl = sanitizeRichUrl(src.url);
          if (!safeUrl) return null;
          return (
            <a
              key={`${src.id}-${safeUrl}`}
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-start gap-3 px-3.5 py-2.5 hover:bg-[var(--pplx-surface-soft)]/50 transition-colors"
            >
              <span className="font-pplx-mono tabular-nums text-[11px] text-[var(--pplx-accent)] font-semibold pt-0.5 shrink-0">
                [{src.id}]
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[13px] font-medium text-[var(--pplx-ink)] group-hover:text-[var(--pplx-accent)] line-clamp-1">
                  {src.title}
                </div>
                <div className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)] truncate">
                  {[src.publisher || src.domain, src.publishedAt, src.sourceType]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {src.snippet && (
                  <p className="text-[12px] text-[var(--pplx-ink-secondary)] line-clamp-2">
                    {src.snippet}
                  </p>
                )}
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)] group-hover:text-[var(--pplx-accent)] shrink-0 mt-0.5" />
            </a>
          );
        })}
      </div>
    </div>
  );
}
