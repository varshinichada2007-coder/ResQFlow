import { useEffect, useState } from 'react';
import {
  Bot,
  Database,
  Globe,
  RefreshCw,
  Route,
  Server,
  ShieldCheck,
} from 'lucide-react';
import {
  API_BASE_URL,
  fetchGeminiHealth,
  fetchOsrmHealth,
} from '../../api/client.js';
import {
  ApiErrorBanner,
  PanelCard,
  SectionHeader,
  StatusBadge,
} from '../common/MotionPrimitives.jsx';

export default function SettingsView({
  health,
  healthLoading,
  healthError,
  onRefreshHealth,
  snapshotCounts = {},
}) {
  const isConnected = health?.status === 'healthy';

  const [geminiHealth, setGeminiHealth] = useState(null);
  const [osrmHealth, setOsrmHealth] = useState(null);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [servicesError, setServicesError] = useState('');

  async function checkExternalServices() {
    setServicesLoading(true);
    setServicesError('');
    try {
      const [gemini, osrm] = await Promise.all([
        fetchGeminiHealth(),
        fetchOsrmHealth(),
      ]);
      setGeminiHealth(gemini);
      setOsrmHealth(osrm);
    } catch (err) {
      setServicesError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to check external service health'
      );
    } finally {
      setServicesLoading(false);
    }
  }

  useEffect(() => {
    checkExternalServices();
  }, []);

  function getGeminiBadge() {
    if (servicesLoading && !geminiHealth) return { label: 'Checking...', tone: 'neutral' };
    if (!geminiHealth) return { label: 'Unknown', tone: 'neutral' };
    if (geminiHealth.connected) return { label: 'Connected', tone: 'green' };
    if (!geminiHealth.configured) return { label: 'API Key Missing', tone: 'warning' };
    return { label: geminiHealth.status || 'Error', tone: 'red' };
  }

  function getOsrmBadge() {
    if (servicesLoading && !osrmHealth) return { label: 'Checking...', tone: 'neutral' };
    if (!osrmHealth) return { label: 'Unknown', tone: 'neutral' };
    return osrmHealth.connected
      ? { label: 'Connected', tone: 'green' }
      : { label: 'Unavailable', tone: 'red' };
  }

  const geminiBadge = getGeminiBadge();
  const osrmBadge = getOsrmBadge();

  return (
    <div className="space-y-5">
      {healthError && <ApiErrorBanner message={healthError} onRetry={onRefreshHealth} />}
      {servicesError && (
        <ApiErrorBanner message={servicesError} onRetry={checkExternalServices} />
      )}

      {/* Backend & SQLite Diagnostics */}
      <PanelCard>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <SectionHeader
            icon={Server}
            title="Backend & SQLite Diagnostics"
            subtitle="Live telemetry fetched directly from Express /api/health"
          />
          <button
            type="button"
            onClick={onRefreshHealth}
            disabled={healthLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054] shadow-2xs transition hover:bg-[#F9FAFB] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
            Re-check Health
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-[#EAECF0] bg-[#F9FAFB] p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-medium text-[#667085]">
                <Server className="h-4 w-4 text-[#4F46E5]" />
                Express API
              </span>
              <StatusBadge
                label={isConnected ? 'Healthy' : 'Offline'}
                tone={isConnected ? 'green' : 'red'}
                dot
              />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#101828]">
              {health?.service || 'ResQFlow AI Backend'}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[#667085]">{API_BASE_URL}/health</p>
          </div>

          <div className="rounded-xl border border-[#EAECF0] bg-[#F9FAFB] p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-medium text-[#667085]">
                <Database className="h-4 w-4 text-[#6366F1]" />
                SQLite Engine
              </span>
              <StatusBadge
                label={health?.database?.connected ? 'Connected' : 'Unavailable'}
                tone={health?.database?.connected ? 'green' : 'warning'}
                dot
              />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#101828]">
              {health?.database?.driver || 'better-sqlite3'}
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              SQLite v{health?.database?.sqliteVersion || '—'} &middot; FK:{' '}
              {health?.database?.foreignKeysEnabled ? 'ON' : 'OFF'}
            </p>
          </div>

          <div className="rounded-xl border border-[#EAECF0] bg-[#F9FAFB] p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-medium text-[#667085]">
                <Globe className="h-4 w-4 text-[#12B76A]" />
                Live Table Counts
              </span>
              <StatusBadge label="REST Synced" tone="indigo" dot />
            </div>
            <p className="mt-3 text-xs text-[#344054]">
              Incidents: <strong className="font-mono">{snapshotCounts.incidents ?? 0}</strong>{' '}
              &middot; Regions:{' '}
              <strong className="font-mono">{snapshotCounts.regions ?? 0}</strong> &middot;
              Depots: <strong className="font-mono">{snapshotCounts.depots ?? 0}</strong>
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              Routes: <strong className="font-mono">{snapshotCounts.routes ?? 0}</strong>{' '}
              &middot; Vehicles:{' '}
              <strong className="font-mono">{snapshotCounts.vehicles ?? 0}</strong> &middot;
              Dispatches:{' '}
              <strong className="font-mono">{snapshotCounts.dispatches ?? 0}</strong>
            </p>
          </div>
        </div>
      </PanelCard>

      {/* External AI & Routing Service Status (Phase 3) */}
      <PanelCard>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <SectionHeader
            icon={Bot}
            title="External Services: Gemini AI & OSRM Routing"
            subtitle="Live backend connectivity checks for Phase 3 external APIs (keys remain server-only)"
          />
          <button
            type="button"
            onClick={checkExternalServices}
            disabled={servicesLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054] shadow-2xs transition hover:bg-[#F9FAFB] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${servicesLoading ? 'animate-spin' : ''}`} />
            Verify External Services
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {/* Gemini Status Card */}
          <div className="rounded-xl border border-[#EAECF0] bg-[#F9FAFB] p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-medium text-[#667085]">
                <Bot className="h-4 w-4 text-[#4F46E5]" />
                Google Gemini API
              </span>
              <StatusBadge label={geminiBadge.label} tone={geminiBadge.tone} dot />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#101828]">
              Model: {geminiHealth?.model || 'gemini-3.5-flash-lite'}
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              {geminiHealth?.message || 'Checking Gemini API configuration...'}
            </p>
            {geminiHealth?.latencyMs > 0 && (
              <p className="mt-1 font-mono text-[11px] text-[#344054]">
                Latency: {geminiHealth.latencyMs}ms
              </p>
            )}
          </div>

          {/* OSRM Status Card */}
          <div className="rounded-xl border border-[#EAECF0] bg-[#F9FAFB] p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-medium text-[#667085]">
                <Route className="h-4 w-4 text-[#12B76A]" />
                OSRM Routing Service
              </span>
              <StatusBadge label={osrmBadge.label} tone={osrmBadge.tone} dot />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#101828]">
              Provider: {(osrmHealth?.provider || 'osrm').toUpperCase()}
            </p>
            <p className="mt-1 truncate font-mono text-[11px] text-[#667085]">
              {osrmHealth?.baseUrl || 'https://router.project-osrm.org'}
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              {osrmHealth?.message || 'Checking OSRM routing endpoint...'}
              {osrmHealth?.latencyMs ? ` · ${osrmHealth.latencyMs}ms` : ''}
            </p>
          </div>
        </div>
      </PanelCard>

      <PanelCard>
        <div className="pb-3">
          <SectionHeader
            icon={ShieldCheck}
            accentClass="text-[#12B76A]"
            title="Integration Roadmap Status"
            subtitle="Active platform modules and upcoming phases"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { phase: 'Phase 1', name: 'Core Platform & Health', state: 'Completed', tone: 'green' },
            { phase: 'Phase 2', name: 'SQLite Schema & APIs', state: 'Completed', tone: 'green' },
            { phase: 'Phase 3', name: 'Gemini & OSRM', state: 'Completed', tone: 'green' },
            { phase: 'Phase 4', name: '6-Agent Swarm', state: 'Completed', tone: 'green' },
            { phase: 'Phase 5', name: 'Approval & Dispatch Ops', state: 'Active', tone: 'indigo' },
          ].map((item) => (
            <div
              key={item.phase}
              className="flex items-center justify-between rounded-xl border border-[#EAECF0] bg-[#F9FAFB] px-4 py-3"
            >
              <div>
                <p className="text-[11px] font-semibold text-[#4F46E5]">{item.phase}</p>
                <p className="text-xs font-medium text-[#101828]">{item.name}</p>
              </div>
              <StatusBadge label={item.state} tone={item.tone} />
            </div>
          ))}
        </div>
      </PanelCard>
    </div>
  );
}
