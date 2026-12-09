import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Boxes,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  GitBranch,
  History,
  Lock,
  PackageCheck,
  Play,
  Radar,
  RefreshCw,
  Route,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { approveSwarmProposal, rejectSwarmProposal } from '../../api/client.js';
import {
  ApiErrorBanner,
  EmptyState,
  PanelCard,
  SectionHeader,
  StatusBadge,
} from '../common/MotionPrimitives.jsx';

const AGENT_DEFINITIONS = [
  {
    id: 'disaster-monitoring',
    step: '01',
    name: 'Disaster Monitoring Agent',
    shortTitle: 'Hazard Detection',
    outputLabel: 'Gemini Analysis & Requirements',
    accent: 'red',
    responsibility:
      'Reads incident telemetry and calls Gemini AI to estimate disaster type, severity, and supply needs.',
  },
  {
    id: 'resource-management',
    step: '02',
    name: 'Resource Management Agent',
    shortTitle: 'Inventory Audit',
    outputLabel: 'Stock & Depot Recommendations',
    accent: 'cyan',
    responsibility:
      'Audits warehouse stock in SQLite, detects shortages, and recommends depot allocations without exceeding stock.',
  },
  {
    id: 'priority-decision',
    step: '03',
    name: 'Priority Decision Agent',
    shortTitle: 'Priority Ranking',
    outputLabel: 'Deterministic Urgency Queue',
    accent: 'purple',
    responsibility:
      'Ranks affected regions deterministically by urgency, population, vulnerability, and incident severity.',
  },
  {
    id: 'route-optimisation',
    step: '04',
    name: 'Route Optimisation Agent',
    shortTitle: 'Route Solver',
    outputLabel: 'OSRM Corridors & Distances',
    accent: 'blue',
    responsibility:
      'Calculates and compares OSRM depot-to-region road paths and persists GeoJSON routes in SQLite.',
  },
  {
    id: 'logistics-coordination',
    step: '05',
    name: 'Logistics Coordination Agent',
    shortTitle: 'Dispatch Proposal',
    outputLabel: 'Fleet & Cargo Plan',
    accent: 'amber',
    responsibility:
      'Pairs strictly available vehicles and capacity with prioritized cargo to prepare a dispatch proposal.',
  },
  {
    id: 'safety-validation',
    step: '06',
    name: 'Safety & Validation Agent',
    shortTitle: 'Safety Gate',
    outputLabel: 'Approval Clearance',
    accent: 'green',
    responsibility:
      'Independently audits quantities, stock, vehicle capacity, duplicates, and routes before human approval.',
  },
];

const AGENT_ICONS = {
  'disaster-monitoring': Radar,
  'resource-management': Boxes,
  'priority-decision': Scale,
  'route-optimisation': Route,
  'logistics-coordination': Truck,
  'safety-validation': ShieldCheck,
};

const ICON_BG = {
  red: 'border-[#FECDCA] bg-[#FEF3F2] text-[#F04438]',
  cyan: 'border-[#B2DDFF] bg-[#EFF8FF] text-[#1570EF]',
  purple: 'border-[#C7D7FE] bg-[#EEF2FF] text-[#4F46E5]',
  blue: 'border-[#C7D7FE] bg-[#EEF2FF] text-[#4F46E5]',
  amber: 'border-[#FEDF89] bg-[#FFFAEB] text-[#F79009]',
  green: 'border-[#A6F4C5] bg-[#ECFDF3] text-[#12B76A]',
};

const STATUS_TONE = {
  Success: 'green',
  Completed: 'green',
  Approved: 'green',
  'Pending Review': 'warning',
  Warning: 'warning',
  Running: 'indigo',
  Failed: 'red',
  Rejected: 'red',
  Interrupted: 'red',
  Skipped: 'neutral',
  Idle: 'neutral',
};

function summarizeAgentOutput(agentName, output) {
  if (!output) return null;
  switch (agentName) {
    case 'Disaster Monitoring Agent':
      return `${output.ai_analysis?.identified_disaster_type || 'Analyzed'} (${
        output.ai_analysis?.suggested_severity || '—'
      }, Urgency ${output.ai_analysis?.estimated_urgency ?? '—'}/100 · AI Estimate)`;
    case 'Resource Management Agent':
      return `Evaluated ${output.depots_evaluated} depots across ${
        output.region_resource_plans?.length || 0
      } regions (${output.has_shortages ? 'Shortages flagged' : 'All needs covered'})`;
    case 'Priority Decision Agent':
      return (output.ranked_regions || [])
        .map((r) => `#${r.rank} ${r.region_name.split('—')[0].trim()} (${r.priority_score})`)
        .join(' · ');
    case 'Route Optimisation Agent':
      return `Calculated ${output.calculated_routes?.length || 0} OSRM routes; selected ${
        output.optimal_routes_by_region?.length || 0
      } optimal corridors`;
    case 'Logistics Coordination Agent':
      return `Proposed ${output.proposed_dispatches?.length || 0} dispatch lines across ${
        output.available_vehicles_count ?? 0
      } available vehicle(s); ${output.unfulfilled_needs?.length || 0} unmet`;
    case 'Safety & Validation Agent':
      return `${output.validation_status}: ${output.checks_passed} checks passed, ${output.checks_failed} failed`;
    default:
      return null;
  }
}

function summarizeAgentInput(input) {
  if (!input) return null;
  if (input.incident_id) {
    const parts = [`Incident #${input.incident_id}`];
    if (input.regions_count !== undefined) parts.push(`${input.regions_count} regions`);
    if (input.operational_depots !== undefined)
      parts.push(`${input.operational_depots} depots`);
    if (input.available_vehicles !== undefined)
      parts.push(`${input.available_vehicles} available vehicles`);
    if (input.proposed_dispatches_count !== undefined)
      parts.push(`${input.proposed_dispatches_count} proposed lines`);
    return parts.join(' · ');
  }
  return null;
}

export default function AgentControlCentre({
  incidents = [],
  selectedIncidentId,
  onSelectIncidentId,
  swarmRuns = [],
  activeRun = null,
  onSelectRun,
  swarmRunning = false,
  swarmError = '',
  onStartSimulation,
  onProposalActionComplete,
  authUser,
  onOpenLogin,
  searchQuery = '',
  onResetSearch,
}) {
  const [selectedAgentId, setSelectedAgentId] = useState('disaster-monitoring');
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState('');

  const isAdmin = authUser?.role === 'admin';
  const query = searchQuery.trim().toLowerCase();

  const agentExecutionsByName = useMemo(() => {
    const map = new Map();
    const list = activeRun?.final_result?.agent_executions || [];
    for (const item of list) {
      map.set(item.agent_name, item);
    }
    return map;
  }, [activeRun]);

  const filteredDefinitions = useMemo(() => {
    if (!query) return AGENT_DEFINITIONS;
    return AGENT_DEFINITIONS.filter(
      (a) =>
        a.name.toLowerCase().includes(query) ||
        a.responsibility.toLowerCase().includes(query)
    );
  }, [query]);

  const finalResult = activeRun?.final_result || null;
  const dispatchProposal = finalResult?.dispatch_proposal || null;
  const safetyValidation = finalResult?.safety_validation || null;
  const runStatus = swarmRunning ? 'Running' : activeRun?.status || 'Idle';
  const approvalStatus = activeRun?.approval_status || 'Pending Review';

  const canApprove =
    isAdmin &&
    activeRun?.status === 'Completed' &&
    approvalStatus === 'Pending Review' &&
    safetyValidation?.validation_status === 'Approved' &&
    safetyValidation?.ready_for_human_approval === true &&
    (dispatchProposal?.proposed_dispatches?.length || 0) > 0;

  const canReject =
    isAdmin && activeRun?.status === 'Completed' && approvalStatus === 'Pending Review';

  const pendingRunsCount = swarmRuns.filter(
    (r) => r.status === 'Completed' && (r.approval_status || 'Pending Review') === 'Pending Review'
  ).length;

  async function handleConfirmApprove() {
    if (!activeRun) return;
    setActionLoading(true);
    setActionError('');
    try {
      await approveSwarmProposal(activeRun.id, {
        confirm: true,
        notes: approvalNotes.trim(),
      });
      setConfirmApproveOpen(false);
      setApprovalNotes('');
      await onProposalActionComplete?.();
    } catch (err) {
      setActionError(
        err.response?.data?.error?.message || err.message || 'Approval execution failed'
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleConfirmReject(e) {
    e.preventDefault();
    if (!activeRun) return;
    setActionLoading(true);
    setActionError('');
    try {
      await rejectSwarmProposal(activeRun.id, {
        reason: rejectReason.trim(),
      });
      setRejectModalOpen(false);
      setRejectReason('');
      await onProposalActionComplete?.();
    } catch (err) {
      setActionError(
        err.response?.data?.error?.message || err.message || 'Proposal rejection failed'
      );
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Overall Swarm Execution Header & Workflow Pipeline */}
      <PanelCard>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <SectionHeader
            icon={GitBranch}
            title="Multi-Agent Swarm Orchestrator"
            subtitle={
              activeRun
                ? `Run ${activeRun.id} · Incident #${activeRun.incident_id} (${
                    activeRun.total_execution_time_ms || 0
                  }ms total) · ${pendingRunsCount} pending review`
                : 'Six specialized agents executing in dependency order via Central Orchestrator'
            }
          />

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              label={`Run: ${runStatus}`}
              tone={STATUS_TONE[runStatus] || 'neutral'}
              dot
            />
            {activeRun && (
              <StatusBadge
                label={`Approval: ${approvalStatus}`}
                tone={STATUS_TONE[approvalStatus] || 'neutral'}
                dot
              />
            )}

            {incidents.length > 0 && onSelectIncidentId && (
              <select
                value={selectedIncidentId || incidents[0]?.id || ''}
                onChange={(e) => onSelectIncidentId(Number(e.target.value))}
                disabled={swarmRunning}
                className="rounded-lg border border-[#D0D5DD] bg-[#F9FAFB] px-2.5 py-1.5 text-xs text-[#101828] focus:border-[#4F46E5] focus:outline-none"
              >
                {incidents.map((inc) => (
                  <option key={inc.id} value={inc.id}>
                    #{inc.id} {inc.title}
                  </option>
                ))}
              </select>
            )}

            {onStartSimulation && (
              <button
                type="button"
                onClick={onStartSimulation}
                disabled={swarmRunning || incidents.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-[#4338CA] disabled:opacity-50"
              >
                {swarmRunning ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {swarmRunning ? 'Running Swarm...' : 'Run Swarm'}
              </button>
            )}
          </div>
        </div>

        {swarmError && (
          <div className="mb-4">
            <ApiErrorBanner message={swarmError} />
          </div>
        )}

        {/* Pipeline Stepper */}
        <div className="relative">
          <div className="pointer-events-none absolute top-7 right-10 left-10 hidden h-px bg-[#EAECF0] xl:block" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {AGENT_DEFINITIONS.map((def, index) => {
              const Icon = AGENT_ICONS[def.id] || Bot;
              const exec = agentExecutionsByName.get(def.name);
              const stepStatus = swarmRunning ? 'Running' : exec?.status || 'Idle';
              const isSelected = selectedAgentId === def.id;

              return (
                <div key={def.id} className="relative flex items-center">
                  <button
                    type="button"
                    onClick={() => setSelectedAgentId(def.id)}
                    className={`relative z-10 flex w-full flex-col justify-between rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-[#4F46E5] bg-[#EEF2FF]/60 shadow-2xs'
                        : 'border-[#EAECF0] bg-white hover:border-[#D0D5DD] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                          isSelected
                            ? 'border-[#C7D7FE] bg-white text-[#4F46E5]'
                            : 'border-[#EAECF0] bg-[#F9FAFB] text-[#344054]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <StatusBadge
                        label={stepStatus}
                        tone={STATUS_TONE[stepStatus] || 'neutral'}
                      />
                    </div>
                    <div className="mt-2.5">
                      <p className="text-xs font-semibold text-[#101828]">{def.shortTitle}</p>
                      <p className="mt-0.5 text-[11px] text-[#667085]">{def.outputLabel}</p>
                    </div>
                  </button>
                  {index < AGENT_DEFINITIONS.length - 1 && (
                    <div className="hidden shrink-0 px-1 text-[#98A2B3] xl:flex">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </PanelCard>

      {/* Six Specialized Agent Execution Cards */}
      <PanelCard>
        <div className="pb-4">
          <SectionHeader
            icon={Cpu}
            title="AI Agent Control Centre"
            subtitle="Live execution status, input/output summaries, timing, and failure details from SQLite"
          />
        </div>

        {filteredDefinitions.length === 0 ? (
          <EmptyState
            title="No agents match your search"
            description="Clear the search filter to inspect all six specialised agents."
            onReset={onResetSearch}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredDefinitions.map((def) => {
              const Icon = AGENT_ICONS[def.id] || Bot;
              const iconStyle = ICON_BG[def.accent] || ICON_BG.indigo;
              const exec = agentExecutionsByName.get(def.name);
              const status = swarmRunning ? 'Running' : exec?.status || 'Idle';
              const inputSummary = summarizeAgentInput(exec?.input_summary);
              const outputSummary = summarizeAgentOutput(def.name, exec?.output);
              const isSelected = selectedAgentId === def.id;

              return (
                <div
                  key={def.id}
                  onClick={() => setSelectedAgentId(def.id)}
                  className={`cursor-pointer rounded-xl border p-4 transition ${
                    isSelected
                      ? 'border-[#4F46E5] bg-[#F9FAFB] ring-1 ring-[#4F46E5]/15'
                      : 'border-[#EAECF0] bg-white hover:border-[#D0D5DD] hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${iconStyle}`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-[11px] font-medium text-[#667085]">
                          Agent {def.step}
                        </p>
                        <h3 className="text-sm font-semibold text-[#101828]">{def.name}</h3>
                      </div>
                    </div>

                    <StatusBadge
                      label={status}
                      tone={STATUS_TONE[status] || 'neutral'}
                      dot
                    />
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-[#667085]">
                    {def.responsibility}
                  </p>

                  {exec?.error_message && status === 'Failed' && (
                    <div className="mt-3 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-2.5 text-xs text-[#B42318]">
                      <span className="font-semibold">Failure: </span>
                      {exec.error_message}
                    </div>
                  )}

                  {exec?.error_message && status !== 'Failed' && (
                    <div className="mt-3 rounded-lg border border-[#FEDF89] bg-[#FFFAEB] p-2.5 text-xs text-[#B54708]">
                      {exec.error_message}
                    </div>
                  )}

                  <div className="mt-3 space-y-1.5 rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-2.5 text-xs">
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#667085]">
                        Input:{' '}
                      </span>
                      <span className="text-[#344054]">
                        {inputSummary || (swarmRunning ? 'Executing...' : 'Awaiting run')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#4F46E5]">
                        Output:{' '}
                      </span>
                      <span className="text-[#101828]">
                        {outputSummary ||
                          (status === 'Skipped'
                            ? 'Skipped due to upstream failure'
                            : swarmRunning
                            ? 'Processing...'
                            : 'No execution output yet')}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-[#EAECF0] pt-2.5 text-[11px] text-[#667085]">
                    <span>{exec ? `Log #${exec.log_id}` : 'Not executed yet'}</span>
                    <span className="flex items-center gap-1 font-mono text-[#344054]">
                      <Clock className="h-3 w-3 text-[#667085]" />
                      {exec ? `${exec.execution_time_ms}ms` : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>

      {/* Human Approval & Final Dispatch Proposal + Safety Validation */}
      {finalResult && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Dispatch Proposal & Human Authorization Panel */}
          <PanelCard className="lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <SectionHeader
                icon={PackageCheck}
                title="Human Approval & Dispatch Proposal"
                subtitle={
                  activeRun.reviewed_by
                    ? `${approvalStatus} by @${activeRun.reviewed_by} (${activeRun.reviewed_at || 'recorded'})`
                    : 'Review priorities, depot stock, vehicles, and safety audit before authorizing dispatch'
                }
              />

              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  label={approvalStatus}
                  tone={STATUS_TONE[approvalStatus] || 'warning'}
                  dot
                />

                {isAdmin && (
                  <>
                    <button
                      type="button"
                      disabled={!canApprove || actionLoading}
                      onClick={() => {
                        setActionError('');
                        setConfirmApproveOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#12B76A] px-3 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-[#039855] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve &amp; Execute
                    </button>

                    <button
                      type="button"
                      disabled={!canReject || actionLoading}
                      onClick={() => {
                        setActionError('');
                        setRejectModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3 py-1.5 text-xs font-medium text-[#B42318] transition hover:bg-[#FEE4E2] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </>
                )}
              </div>
            </div>

            {!isAdmin && approvalStatus === 'Pending Review' && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EAECF0] bg-[#F9FAFB] px-3.5 py-2.5 text-xs text-[#667085]">
                <span className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 text-[#4F46E5]" />
                  {authUser
                    ? `Signed in as @${authUser.username} (${authUser.role}). Administrator privileges are required to approve or reject proposals.`
                    : 'Sign in with an Administrator account to approve or reject dispatch proposals.'}
                </span>
                {!authUser && onOpenLogin && (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
                  >
                    Admin Sign In
                  </button>
                )}
              </div>
            )}

            {activeRun.review_notes && (
              <div className="mb-4 rounded-lg border border-[#EAECF0] bg-[#F9FAFB] px-3.5 py-2 text-xs text-[#344054]">
                <strong className="text-[#101828]">Review Notes (@{activeRun.reviewed_by}): </strong>
                {activeRun.review_notes}
              </div>
            )}

            {actionError && (
              <div className="mb-4">
                <ApiErrorBanner message={actionError} />
              </div>
            )}

            {!dispatchProposal || (dispatchProposal.proposed_dispatches || []).length === 0 ? (
              <EmptyState
                title="No dispatch lines proposed"
                description="Review agent failure or shortage details to see why no proposal lines were generated."
              />
            ) : (
              <div className="space-y-4">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                        <th className="pb-2">#</th>
                        <th className="pb-2">Priority &amp; Region</th>
                        <th className="pb-2">Depot</th>
                        <th className="pb-2">Resource</th>
                        <th className="pb-2 text-right">Qty</th>
                        <th className="pb-2">Vehicle</th>
                        <th className="pb-2 text-right">Route</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAECF0]">
                      {dispatchProposal.proposed_dispatches.map((line) => (
                        <tr key={line.proposal_index} className="hover:bg-[#F9FAFB]">
                          <td className="py-2.5 font-mono text-[#667085]">
                            {line.proposal_index}
                          </td>
                          <td className="py-2.5">
                            <span className="font-semibold text-[#4F46E5]">
                              P{line.priority_rank}
                            </span>{' '}
                            <span className="text-[#101828]">{line.region_name}</span>
                          </td>
                          <td className="py-2.5 text-[#344054]">{line.depot_name}</td>
                          <td className="py-2.5 font-medium text-[#101828]">
                            {line.resource_type}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-[#101828]">
                            {line.quantity.toLocaleString()} {line.unit}{' '}
                            <span className="text-[#667085]">({line.estimated_weight_kg}kg)</span>
                          </td>
                          <td className="py-2.5 font-mono text-[#344054]">
                            {line.vehicle_name}
                          </td>
                          <td className="py-2.5 text-right font-mono text-[#667085]">
                            {line.distance_km}km · {line.duration_minutes}m
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {(dispatchProposal.unfulfilled_needs || []).length > 0 && (
                  <div className="rounded-lg border border-[#FEDF89] bg-[#FFFAEB] p-3 text-xs text-[#B54708]">
                    <p className="font-semibold">Unfulfilled Supply Requirements:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {dispatchProposal.unfulfilled_needs.map((need, idx) => (
                        <li key={idx}>
                          <strong>{need.region_name}</strong> — {need.unassigned_qty.toLocaleString()}{' '}
                          {need.unit} of {need.resource_type} ({need.reason})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </PanelCard>

          {/* Safety Validation Results Panel */}
          <PanelCard className="lg:col-span-4">
            <div className="flex items-start justify-between gap-2 pb-4">
              <SectionHeader
                icon={ShieldAlert}
                accentClass={
                  safetyValidation?.validation_status === 'Approved'
                    ? 'text-[#12B76A]'
                    : 'text-[#F04438]'
                }
                title="Safety Validation"
                subtitle="Independent Agent 6 audit"
              />
              {safetyValidation && (
                <StatusBadge
                  label={safetyValidation.validation_status}
                  tone={safetyValidation.validation_status === 'Approved' ? 'green' : 'red'}
                  dot
                />
              )}
            </div>

            {!safetyValidation ? (
              <EmptyState
                title="Safety validation not reached"
                description="Swarm stopped before Agent 6 due to an upstream failure."
              />
            ) : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-2.5">
                    <span className="text-[11px] text-[#667085]">Checks Passed</span>
                    <p className="mt-1 flex items-center gap-1 text-base font-semibold text-[#027A48]">
                      <CheckCircle2 className="h-4 w-4 text-[#12B76A]" />
                      {safetyValidation.checks_passed}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-2.5">
                    <span className="text-[11px] text-[#667085]">Checks Failed</span>
                    <p className="mt-1 flex items-center gap-1 text-base font-semibold text-[#B42318]">
                      <AlertTriangle className="h-4 w-4 text-[#F04438]" />
                      {safetyValidation.checks_failed}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3">
                  <span className="text-[11px] font-medium text-[#667085]">
                    Authorization Gate:
                  </span>
                  <p className="mt-0.5 font-semibold text-[#101828]">
                    {approvalStatus === 'Approved'
                      ? 'Authorized & Executed to Dispatches'
                      : approvalStatus === 'Rejected'
                      ? 'Rejected by Administrator'
                      : safetyValidation.ready_for_human_approval
                      ? 'Ready for Administrator Approval'
                      : 'Blocked — Cannot Approve Until Failures Resolved'}
                  </p>
                </div>

                {(safetyValidation.failures || []).length > 0 && (
                  <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-3 text-[#B42318]">
                    <p className="font-semibold">Validation Failures:</p>
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      {safetyValidation.failures.map((f, idx) => (
                        <li key={idx}>
                          [{f.code}] {f.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(safetyValidation.warnings || []).length > 0 && (
                  <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3 text-[11px] text-[#667085]">
                    <p className="font-semibold text-[#344054]">Operational Notes:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {safetyValidation.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </PanelCard>
        </div>
      )}

      {/* Swarm Run History */}
      {swarmRuns.length > 0 && (
        <PanelCard>
          <div className="pb-3">
            <SectionHeader
              icon={History}
              title="Swarm Run & Approval History"
              subtitle="Select any run to inspect agent traces, safety validation, and approval status"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                  <th className="pb-2">Run ID</th>
                  <th className="pb-2">Incident</th>
                  <th className="pb-2">Swarm Status</th>
                  <th className="pb-2">Approval</th>
                  <th className="pb-2 text-right">Duration</th>
                  <th className="pb-2 text-right">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {swarmRuns.map((run) => {
                  const isCurrent = activeRun?.id === run.id;
                  const runApproval = run.approval_status || 'Pending Review';
                  return (
                    <tr
                      key={run.id}
                      onClick={() => onSelectRun?.(run)}
                      className={`cursor-pointer transition ${
                        isCurrent ? 'bg-[#EEF2FF]/60' : 'hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <td className="py-2.5 font-mono font-medium text-[#4F46E5]">{run.id}</td>
                      <td className="py-2.5 text-[#101828]">
                        #{run.incident_id} {run.incident_title}
                      </td>
                      <td className="py-2.5">
                        <StatusBadge
                          label={run.status}
                          tone={STATUS_TONE[run.status] || 'neutral'}
                          dot
                        />
                      </td>
                      <td className="py-2.5">
                        <StatusBadge
                          label={runApproval}
                          tone={STATUS_TONE[runApproval] || 'neutral'}
                        />
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#344054]">
                        {run.total_execution_time_ms}ms
                      </td>
                      <td className="py-2.5 text-right text-[#667085]">{run.started_at}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {/* Confirmation Dialog Before Approval */}
      <AnimatePresence>
        {confirmApproveOpen && activeRun && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-4"
          >
            <motion.div
              initial={{ scale: 0.97, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.97, opacity: 0 }}
              className="w-full max-w-md rounded-xl border border-[#EAECF0] bg-white p-5 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[#EAECF0] pb-3">
                <h3 className="text-sm font-semibold text-[#101828]">
                  Confirm Dispatch Authorization
                </h3>
                <button
                  type="button"
                  onClick={() => setConfirmApproveOpen(false)}
                  className="text-[#667085] hover:text-[#101828]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 space-y-3 text-xs text-[#344054]">
                <p>
                  You are authorizing execution for swarm run{' '}
                  <strong className="font-mono text-[#101828]">{activeRun.id}</strong> as{' '}
                  <strong className="text-[#4F46E5]">@{authUser?.username}</strong>.
                </p>

                <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3 space-y-1">
                  <p>
                    &bull; <strong>{dispatchProposal?.proposed_dispatches?.length || 0}</strong>{' '}
                    dispatch records will be created in <strong>Approved</strong> status.
                  </p>
                  <p>&bull; Warehouse inventory will be atomically deducted in SQLite.</p>
                  <p>&bull; Assigned vehicles will be reserved in <strong>Standby</strong> awaiting departure.</p>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-[#344054]">
                    Authorization Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={approvalNotes}
                    onChange={(e) => setApprovalNotes(e.target.value)}
                    placeholder="e.g. Cleared road corridors with regional control."
                    className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>

                {actionError && (
                  <p className="rounded border border-[#FECDCA] bg-[#FEF3F2] px-2.5 py-1.5 text-[#B42318]">
                    {actionError}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmApproveOpen(false)}
                    className="rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 font-medium text-[#344054] hover:bg-[#F9FAFB]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={handleConfirmApprove}
                    className="rounded-lg bg-[#12B76A] px-4 py-2 font-medium text-white transition hover:bg-[#039855] disabled:opacity-50"
                  >
                    {actionLoading ? 'Executing...' : 'Confirm & Execute'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Rejection Reason Modal */}
      <AnimatePresence>
        {rejectModalOpen && activeRun && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-4"
          >
            <motion.div
              initial={{ scale: 0.97, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.97, opacity: 0 }}
              className="w-full max-w-md rounded-xl border border-[#EAECF0] bg-white p-5 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[#EAECF0] pb-3">
                <h3 className="text-sm font-semibold text-[#101828]">
                  Reject Dispatch Proposal
                </h3>
                <button
                  type="button"
                  onClick={() => setRejectModalOpen(false)}
                  className="text-[#667085] hover:text-[#101828]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmReject} className="mt-3 space-y-3 text-xs">
                <p className="text-[#667085]">
                  Provide a documented reason for rejecting run{' '}
                  <strong className="font-mono text-[#101828]">{activeRun.id}</strong>. No
                  inventory or vehicles will be modified.
                </p>

                <div>
                  <label className="mb-1 block font-medium text-[#344054]">
                    Rejection Reason (Required)
                  </label>
                  <textarea
                    required
                    minLength={3}
                    rows={3}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="e.g. Awaiting flood clearance verification on NH-9 bridge."
                    className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>

                {actionError && (
                  <p className="rounded border border-[#FECDCA] bg-[#FEF3F2] px-2.5 py-1.5 text-[#B42318]">
                    {actionError}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setRejectModalOpen(false)}
                    className="rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 font-medium text-[#344054] hover:bg-[#F9FAFB]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="rounded-lg bg-[#F04438] px-4 py-2 font-medium text-white transition hover:bg-[#D92D20] disabled:opacity-50"
                  >
                    {actionLoading ? 'Rejecting...' : 'Confirm Rejection'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
