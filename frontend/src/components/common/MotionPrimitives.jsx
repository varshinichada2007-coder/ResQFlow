import { motion } from 'framer-motion';
import { AlertTriangle, Inbox, Info } from 'lucide-react';

const TONE_MAP = {
  critical: 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]',
  red: 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]',
  high: 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]',
  warning: 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]',
  amber: 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]',
  moderate: 'border-[#C7D7FE] bg-[#EEF2FF] text-[#3538CD]',
  info: 'border-[#C7D7FE] bg-[#EEF2FF] text-[#3538CD]',
  indigo: 'border-[#C7D7FE] bg-[#EEF2FF] text-[#3538CD]',
  blue: 'border-[#B2DDFF] bg-[#EFF8FF] text-[#175CD3]',
  success: 'border-[#A6F4C5] bg-[#ECFDF3] text-[#027A48]',
  green: 'border-[#A6F4C5] bg-[#ECFDF3] text-[#027A48]',
  neutral: 'border-[#EAECF0] bg-[#F9FAFB] text-[#344054]',
};

/**
 * Clean enterprise SaaS status pill.
 */
export function StatusBadge({ label, tone = 'neutral', dot = false, className = '' }) {
  const classes = TONE_MAP[String(tone).toLowerCase()] || TONE_MAP.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${classes} ${className}`}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {label}
    </span>
  );
}

/**
 * Standard section header inside white SaaS cards.
 */
export function SectionHeader({
  icon: Icon,
  title,
  subtitle,
  action,
  accentClass = 'text-[#4F46E5]',
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        {Icon && (
          <div
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#EAECF0] bg-[#F9FAFB] ${accentClass}`}
          >
            <Icon className="h-4 w-4" />
          </div>
        )}
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-[#101828]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-[#667085]">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * Subtle informational disclosure strip.
 */
export function SampleDataBanner({ text }) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-[#C7D7FE] bg-[#EEF2FF]/70 px-3.5 py-2 text-xs text-[#3538CD]">
      <Info className="h-4 w-4 shrink-0 text-[#4F46E5]" />
      <span>{text}</span>
    </div>
  );
}

/**
 * Light-mode loading skeleton card.
 */
export function SkeletonCard({ lines = 3, className = '' }) {
  return (
    <div
      className={`animate-pulse rounded-xl border border-[#EAECF0] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${className}`}
    >
      <div className="h-3 w-24 rounded bg-[#EAECF0]" />
      <div className="mt-3 h-7 w-20 rounded bg-[#F2F4F7]" />
      {Array.from({ length: Math.max(0, lines - 2) }).map((_, i) => (
        <div key={i} className="mt-3 h-2.5 w-full rounded bg-[#F2F4F7]" />
      ))}
    </div>
  );
}

/**
 * Clean empty state for tables and panels.
 */
export function EmptyState({ title = 'No matching records', description, onReset }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D0D5DD] bg-[#F9FAFB] px-6 py-9 text-center">
      <div className="rounded-lg border border-[#EAECF0] bg-white p-2.5 text-[#667085] shadow-xs">
        <Inbox className="h-5 w-5" />
      </div>
      <p className="mt-3 text-sm font-medium text-[#101828]">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs text-[#667085]">{description}</p>}
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="mt-4 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] shadow-xs transition hover:bg-[#F9FAFB]"
        >
          Clear Filters
        </button>
      )}
    </div>
  );
}

/**
 * Error banner for backend connectivity issues.
 */
export function ApiErrorBanner({ message, onRetry }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-4 py-2.5 text-xs text-[#B42318]">
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-[#F04438]" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-[#FECDCA] bg-white px-3 py-1 font-medium text-[#B42318] transition hover:bg-[#FEF3F2]"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function PanelCard({ children, className = '' }) {
  return (
    <div
      className={`rounded-xl border border-[#EAECF0] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)] ${className}`}
    >
      {children}
    </div>
  );
}

export function FadeSection({ children, delay = 0, className = '' }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay, ease: 'easeOut' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
