import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  EmptyState,
  PanelCard,
  SectionHeader,
  StatusBadge,
} from '../common/MotionPrimitives.jsx';

const STATUS_CONFIG = {
  Success: {
    icon: CheckCircle2,
    tone: 'green',
    iconColor: 'border-[#A6F4C5] bg-[#ECFDF3] text-[#12B76A]',
  },
  Audit: {
    icon: ShieldCheck,
    tone: 'indigo',
    iconColor: 'border-[#C7D7FE] bg-[#EEF2FF] text-[#4F46E5]',
  },
  Warning: {
    icon: AlertTriangle,
    tone: 'warning',
    iconColor: 'border-[#FEDF89] bg-[#FFFAEB] text-[#F79009]',
  },
  Failed: {
    icon: XCircle,
    tone: 'red',
    iconColor: 'border-[#FECDCA] bg-[#FEF3F2] text-[#F04438]',
  },
  Skipped: {
    icon: Cpu,
    tone: 'neutral',
    iconColor: 'border-[#EAECF0] bg-[#F9FAFB] text-[#667085]',
  },
};

export default function ActivityTimeline({ logs = [], auditLogs = [] }) {
  const [filter, setFilter] = useState('All');

  const combinedEvents = useMemo(() => {
    const mappedAgentLogs = logs.map((l) => ({
      key: `agent-${l.id}`,
      category: l.status,
      source: l.agent_name,
      badge: l.status,
      title: l.task,
      meta: `${l.execution_time_ms}ms`,
      sub: l.run_id ? l.run_id.slice(0, 14) : null,
      error: l.error_message,
      createdAt: l.created_at || '',
    }));

    const mappedAudits = auditLogs.map((a) => ({
      key: `audit-${a.id}`,
      category: 'Audit',
      source: `Admin @${a.actor}`,
      badge: 'Audit',
      title: `${a.action} (${a.entity_type}:${a.entity_id})`,
      meta: a.new_state || 'Recorded',
      sub: a.previous_state && a.new_state ? `${a.previous_state} → ${a.new_state}` : null,
      error: null,
      createdAt: a.created_at || '',
    }));

    return [...mappedAudits, ...mappedAgentLogs].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }, [logs, auditLogs]);

  const filtered =
    filter === 'All'
      ? combinedEvents
      : combinedEvents.filter((event) => event.category === filter);

  return (
    <PanelCard className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <SectionHeader
          icon={Activity}
          title="Activity & Audit Timeline"
          subtitle="Agent execution logs and administrator approval/dispatch events"
        />

        <div className="flex flex-wrap gap-1">
          {['All', 'Audit', 'Success', 'Warning', 'Failed', 'Skipped'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                filter === tab
                  ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#3538CD]'
                  : 'border-[#EAECF0] bg-white text-[#667085] hover:bg-[#F9FAFB] hover:text-[#101828]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No timeline events recorded yet"
          description="Agent runs and administrator actions will appear here."
          onReset={filter !== 'All' ? () => setFilter('All') : undefined}
        />
      ) : (
        <div className="max-h-[480px] space-y-2.5 overflow-y-auto pr-1">
          {filtered.map((event) => {
            const cfg = STATUS_CONFIG[event.category] || STATUS_CONFIG.Success;
            const Icon = cfg.icon;

            return (
              <div
                key={event.key}
                className="flex gap-3 rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3"
              >
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${cfg.iconColor}`}
                >
                  <Icon className="h-4 w-4" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#4F46E5]">
                      {event.source}
                    </span>
                    <div className="flex items-center gap-2">
                      {event.sub && (
                        <span className="font-mono text-[10px] text-[#667085]">
                          {event.sub}
                        </span>
                      )}
                      <StatusBadge label={event.badge} tone={cfg.tone} />
                      <span className="font-mono text-[11px] text-[#667085]">
                        {event.meta}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-[#101828]">{event.title}</p>
                  {event.error && (
                    <p className="mt-0.5 text-xs text-[#B42318]">{event.error}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PanelCard>
  );
}
