import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';
import type { AppToast } from '../types/perplexity';
import { LONG_TEXT_THRESHOLD } from '../lib/perplexity-utils';

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: AppToast[];
  onDismiss: (id: string) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="fixed top-4 right-4 z-[90] flex flex-col gap-2 w-[min(360px,calc(100vw-2rem))] pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const icon =
            toast.variant === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            ) : toast.variant === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            ) : toast.variant === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-[var(--pplx-accent)] shrink-0 mt-0.5" />
            );

          const accentRing =
            toast.variant === 'error'
              ? 'border-red-200 bg-white/95'
              : toast.variant === 'warning'
              ? 'border-amber-200 bg-white/95'
              : toast.variant === 'success'
              ? 'border-emerald-200 bg-white/95'
              : 'border-[var(--pplx-border-strong)] bg-white/95';

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              className={`pointer-events-auto rounded-xl border px-3.5 py-2.5 shadow-[0_12px_32px_rgba(31,30,28,0.12)] backdrop-blur-md flex items-start gap-2.5 ${accentRing}`}
            >
              {icon}
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-[#1F1E1C] leading-snug">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="text-[12px] text-[#5F5C55] mt-0.5 leading-snug">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 rounded-md text-[#8C887F] hover:text-[#1F1E1C] hover:bg-black/5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export function ContextMeter({
  length,
  threshold = LONG_TEXT_THRESHOLD,
}: {
  length: number;
  threshold?: number;
}) {
  const ratio = Math.min(1, length / threshold);
  const pct = Math.round(ratio * 100);
  const isOver = length > threshold;

  return (
    <div className="flex items-center gap-2 text-[11px] font-pplx-mono select-none">
      <div className="w-16 h-1.5 rounded-full bg-black/8 overflow-hidden">
        <motion.div
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          className={`h-full rounded-full ${
            isOver ? 'bg-[#d97757]' : pct >= 80 ? 'bg-amber-500' : 'bg-[var(--pplx-accent)]'
          }`}
        />
      </div>
      <span className={isOver ? 'text-[#d97757] font-medium' : 'text-[var(--pplx-ink-muted)]'}>
        {length.toLocaleString()} / {threshold.toLocaleString()}
      </span>
    </div>
  );
}

export function LiquidToggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label || 'Toggle'}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
        checked ? 'bg-[var(--pplx-accent)]' : 'bg-black/15'
      }`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        className={`h-5 w-5 rounded-full bg-white shadow-xs ${
          checked ? 'ml-auto' : 'mr-auto'
        }`}
      />
    </button>
  );
}

