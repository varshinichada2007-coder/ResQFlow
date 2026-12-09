import { useState } from 'react';
import {
  ArrowRightLeft,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Navigation,
  PackageCheck,
  Play,
  Truck,
  Warehouse,
  XCircle,
} from 'lucide-react';
import {
  departDispatch,
  simulateDispatchStep,
  updateDispatchStatus,
} from '../../api/client.js';
import {
  ApiErrorBanner,
  EmptyState,
  PanelCard,
  SectionHeader,
  SkeletonCard,
  StatusBadge,
} from '../common/MotionPrimitives.jsx';

export function WarehouseInventoryPanel({ depots = [], loading = false, onResetSearch }) {
  if (loading) {
    return <SkeletonCard lines={5} />;
  }

  return (
    <PanelCard>
      <div className="pb-4">
        <SectionHeader
          icon={Warehouse}
          title="Warehouse Inventory"
          subtitle="Depot overview, operational status, and combined stock units"
        />
      </div>

      {depots.length === 0 ? (
        <EmptyState
          title="No warehouses match your filter"
          description="Clear your search filter to view all depots."
          onReset={onResetSearch}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                <th className="pb-2.5">Depot</th>
                <th className="pb-2.5">Address</th>
                <th className="pb-2.5 text-right">Line Items</th>
                <th className="pb-2.5 text-right">Total Units</th>
                <th className="pb-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {depots.map((depot) => (
                <tr key={depot.id} className="transition hover:bg-[#F9FAFB]">
                  <td className="py-3 font-medium text-[#101828]">{depot.depot_name}</td>
                  <td className="py-3 text-[#667085]">{depot.address}</td>
                  <td className="py-3 text-right font-mono tabular-nums text-[#344054]">
                    {(depot.resources || []).length}
                  </td>
                  <td className="py-3 text-right font-mono font-medium tabular-nums text-[#101828]">
                    {(depot.total_units || 0).toLocaleString()}
                  </td>
                  <td className="py-3 text-right">
                    <StatusBadge
                      label={depot.status}
                      tone={depot.status === 'Operational' ? 'green' : 'warning'}
                      dot
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PanelCard>
  );
}

export function ResourceAvailabilityPanel({
  resources = [],
  loading = false,
  onResetSearch,
}) {
  if (loading) {
    return <SkeletonCard lines={6} />;
  }

  const maxQty = Math.max(...resources.map((r) => r.quantity_available || 0), 1);

  return (
    <PanelCard>
      <div className="pb-4">
        <SectionHeader
          icon={Boxes}
          title="Resource Availability"
          subtitle="Granular stock quantities across all supply depots"
        />
      </div>

      {resources.length === 0 ? (
        <EmptyState
          title="No resources match your filter"
          description="Clear the search field to inspect all warehouse stock items."
          onReset={onResetSearch}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                <th className="pb-2.5">Resource</th>
                <th className="pb-2.5">Depot</th>
                <th className="pb-2.5 text-right">Available</th>
                <th className="pb-2.5 pl-4">Reserve Level</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {resources.map((res) => {
                const pct = Math.min(
                  100,
                  Math.max(
                    res.quantity_available === 0 ? 0 : 8,
                    Math.round(((res.quantity_available || 0) / maxQty) * 100)
                  )
                );
                const barColor =
                  res.quantity_available === 0
                    ? 'bg-[#F04438]'
                    : pct < 30
                    ? 'bg-[#F79009]'
                    : 'bg-[#4F46E5]';

                return (
                  <tr key={res.id} className="transition hover:bg-[#F9FAFB]">
                    <td className="py-2.5 font-medium text-[#101828]">{res.resource_type}</td>
                    <td className="py-2.5 text-[#667085]">{res.depot_name}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#101828]">
                      {res.quantity_available.toLocaleString()}{' '}
                      <span className="text-[#667085]">{res.unit}</span>
                    </td>
                    <td className="py-2.5 pl-4">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#EAECF0]">
                          <div
                            className={`h-full rounded-full ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-8 font-mono text-[11px] text-[#667085]">{pct}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </PanelCard>
  );
}

export function VehicleFleetPanel({ vehicles = [], loading = false, onResetSearch }) {
  if (loading) {
    return <SkeletonCard lines={5} />;
  }

  return (
    <PanelCard>
      <div className="pb-4">
        <SectionHeader
          icon={Truck}
          title="Vehicle Fleet"
          subtitle="Registered vehicles, payload capacities, availability, and telemetry source"
        />
      </div>

      {vehicles.length === 0 ? (
        <EmptyState
          title="No fleet units match your filter"
          description="Clear the search field to inspect all registered vehicles."
          onReset={onResetSearch}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[580px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                <th className="pb-2.5">Vehicle</th>
                <th className="pb-2.5">Type</th>
                <th className="pb-2.5 text-right">Capacity</th>
                <th className="pb-2.5 text-right">Position</th>
                <th className="pb-2.5 text-right">Telemetry</th>
                <th className="pb-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {vehicles.map((veh) => {
                const isSimulated = veh.telemetry_mode === 'SIMULATED_OSRM';
                return (
                  <tr key={veh.id} className="transition hover:bg-[#F9FAFB]">
                    <td className="py-2.5 font-mono font-medium text-[#101828]">
                      {veh.vehicle_name}
                    </td>
                    <td className="py-2.5 text-[#667085]">{veh.vehicle_type}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#344054]">
                      {veh.capacity_kg.toLocaleString()} kg
                    </td>
                    <td className="py-2.5 text-right font-mono text-[11px] text-[#667085]">
                      {veh.current_latitude.toFixed(3)}, {veh.current_longitude.toFixed(3)}
                    </td>
                    <td className="py-2.5 text-right">
                      <StatusBadge
                        label={isSimulated ? 'Simulated OSRM' : 'Depot Base'}
                        tone={isSimulated ? 'indigo' : 'neutral'}
                      />
                    </td>
                    <td className="py-2.5 text-right">
                      <StatusBadge
                        label={veh.status}
                        tone={
                          veh.status === 'Available'
                            ? 'green'
                            : veh.status === 'In Transit'
                            ? 'warning'
                            : veh.status === 'Standby'
                            ? 'indigo'
                            : 'neutral'
                        }
                        dot
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </PanelCard>
  );
}

const DISPATCH_STATUS_TONES = {
  Approved: 'indigo',
  'In Transit': 'warning',
  Delivered: 'green',
  Cancelled: 'neutral',
  Pending: 'neutral',
};

export function RecentDeliveriesPanel({
  dispatches = [],
  loading = false,
  isAdmin = false,
  onDispatchUpdated,
  onResetSearch,
}) {
  const [statusTab, setStatusTab] = useState('All');
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');

  if (loading) {
    return <SkeletonCard lines={5} />;
  }

  const counts = {
    All: dispatches.length,
    Approved: dispatches.filter((d) => d.status === 'Approved').length,
    'In Transit': dispatches.filter((d) => d.status === 'In Transit').length,
    Delivered: dispatches.filter((d) => d.status === 'Delivered').length,
    Cancelled: dispatches.filter((d) => d.status === 'Cancelled').length,
  };

  const filtered =
    statusTab === 'All' ? dispatches : dispatches.filter((d) => d.status === statusTab);

  async function runLifecycleAction(dispatchId, fn) {
    setBusyId(dispatchId);
    setActionError('');
    try {
      await fn();
      await onDispatchUpdated?.();
    } catch (err) {
      setActionError(
        err.response?.data?.error?.message || err.message || 'Dispatch action failed'
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <PanelCard>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <SectionHeader
          icon={PackageCheck}
          title="Delivery Assignments & Dispatch Lifecycle"
          subtitle="Track Approved → In Transit → Delivered / Cancelled dispatches and simulated OSRM progress"
        />

        <div className="flex flex-wrap gap-1">
          {['All', 'Approved', 'In Transit', 'Delivered', 'Cancelled'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusTab(tab)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                statusTab === tab
                  ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#3538CD]'
                  : 'border-[#EAECF0] bg-white text-[#667085] hover:bg-[#F9FAFB] hover:text-[#101828]'
              }`}
            >
              {tab} ({counts[tab]})
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="mb-3">
          <ApiErrorBanner message={actionError} />
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title={
            dispatches.length === 0
              ? 'No active or completed dispatches yet'
              : `No dispatches in '${statusTab}' status`
          }
          description={
            dispatches.length === 0
              ? 'Run the 6-agent Swarm and approve a validated proposal as an Administrator to execute dispatches.'
              : 'Select another lifecycle tab or clear your search filter.'
          }
          onReset={statusTab !== 'All' ? () => setStatusTab('All') : onResetSearch}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                <th className="pb-2.5">Dispatch</th>
                <th className="pb-2.5">Cargo</th>
                <th className="pb-2.5">Depot → Region</th>
                <th className="pb-2.5">Vehicle</th>
                <th className="pb-2.5">Route &amp; Progress</th>
                <th className="pb-2.5">Status</th>
                {isAdmin && <th className="pb-2.5 text-right">Admin Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {filtered.map((del) => {
                const isBusy = busyId === del.id;
                const progress = del.route_progress_pct ?? 0;
                return (
                  <tr key={del.id} className="transition hover:bg-[#F9FAFB]">
                    <td className="py-3">
                      <p className="font-mono font-medium text-[#4F46E5]">DSP-{del.id}</p>
                      {del.approved_by && (
                        <p className="text-[10px] text-[#667085]">by @{del.approved_by}</p>
                      )}
                    </td>
                    <td className="py-3">
                      <p className="font-medium text-[#101828]">{del.resource_type}</p>
                      <p className="font-mono text-[11px] text-[#667085]">
                        Qty: {del.quantity.toLocaleString()}
                      </p>
                    </td>
                    <td className="py-3 text-[#344054]">
                      <p className="font-medium">{del.depot_name}</p>
                      <p className="text-[11px] text-[#667085]">→ {del.region_name}</p>
                    </td>
                    <td className="py-3 font-mono text-[#344054]">{del.vehicle_name}</td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#EAECF0]">
                          <div
                            className={`h-full rounded-full ${
                              del.status === 'Delivered'
                                ? 'bg-[#12B76A]'
                                : del.status === 'Cancelled'
                                ? 'bg-[#98A2B3]'
                                : 'bg-[#4F46E5]'
                            }`}
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-[#344054]">
                          {progress}%
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-[#667085]">
                        {del.distance_km ? `${del.distance_km}km · ${del.duration_minutes}m` : 'Route'}{' '}
                        {del.status === 'In Transit' && '· Simulated'}
                      </p>
                    </td>
                    <td className="py-3">
                      <StatusBadge
                        label={del.status}
                        tone={DISPATCH_STATUS_TONES[del.status] || 'neutral'}
                        dot
                      />
                    </td>
                    {isAdmin && (
                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {del.status === 'Approved' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runLifecycleAction(del.id, () => departDispatch(del.id))
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-[#4F46E5] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#4338CA] disabled:opacity-50"
                            >
                              <Play className="h-3 w-3" />
                              Start Departure
                            </button>
                          )}

                          {del.status === 'In Transit' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy || progress >= 100}
                                title="Simulate +25% vehicle movement along OSRM route"
                                onClick={() =>
                                  runLifecycleAction(del.id, () =>
                                    simulateDispatchStep(del.id, { step_pct: 25 })
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-[#C7D7FE] bg-[#EEF2FF] px-2 py-1 text-[11px] font-medium text-[#3538CD] transition hover:bg-[#E0E7FF] disabled:opacity-45"
                              >
                                <Navigation className="h-3 w-3" />
                                Sim +25%
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  runLifecycleAction(del.id, () =>
                                    updateDispatchStatus(del.id, { status: 'Delivered' })
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-[#12B76A] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#039855] disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Mark Delivered
                              </button>
                            </>
                          )}

                          {(del.status === 'Approved' || del.status === 'In Transit') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runLifecycleAction(del.id, () =>
                                  updateDispatchStatus(del.id, {
                                    status: 'Cancelled',
                                    notes: 'Cancelled by administrator',
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-2 py-1 text-[11px] font-medium text-[#B42318] transition hover:bg-[#FEE4E2] disabled:opacity-50"
                            >
                              <XCircle className="h-3 w-3" />
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </PanelCard>
  );
}

export function InventoryTransactionsPanel({ transactions = [] }) {
  return (
    <PanelCard>
      <div className="pb-4">
        <SectionHeader
          icon={ArrowRightLeft}
          title="Inventory Transaction Ledger"
          subtitle="Immutable SQLite record of stock deductions and cancellation reversals"
        />
      </div>

      {transactions.length === 0 ? (
        <EmptyState
          title="No inventory transactions yet"
          description="Stock deductions are recorded here only after an administrator approves and executes a dispatch."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                <th className="pb-2.5">Tx ID</th>
                <th className="pb-2.5">Depot &amp; Resource</th>
                <th className="pb-2.5 text-right">Delta</th>
                <th className="pb-2.5 text-right">Before → After</th>
                <th className="pb-2.5">Actor</th>
                <th className="pb-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {transactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-[#F9FAFB]">
                  <td className="py-2.5 font-mono text-[#667085]">TX-{tx.id}</td>
                  <td className="py-2.5">
                    <span className="font-medium text-[#101828]">{tx.resource_type}</span>
                    <span className="text-[#667085]"> · {tx.depot_name}</span>
                  </td>
                  <td className="py-2.5 text-right font-mono font-semibold">
                    <span
                      className={
                        tx.change_amount < 0 ? 'text-[#B42318]' : 'text-[#027A48]'
                      }
                    >
                      {tx.change_amount > 0 ? `+${tx.change_amount}` : tx.change_amount}
                    </span>
                  </td>
                  <td className="py-2.5 text-right font-mono text-[#344054]">
                    {tx.balance_before.toLocaleString()} → {tx.balance_after.toLocaleString()}
                  </td>
                  <td className="py-2.5 font-medium text-[#4F46E5]">@{tx.performed_by}</td>
                  <td className="py-2.5 text-[#667085]">{tx.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PanelCard>
  );
}

export function AuditLogsPanel({ auditLogs = [] }) {
  return (
    <PanelCard>
      <div className="pb-4">
        <SectionHeader
          icon={ClipboardList}
          title="Administrator Audit Trail"
          subtitle="Server-verified history of approvals, rejections, departures, and status changes"
        />
      </div>

      {auditLogs.length === 0 ? (
        <EmptyState
          title="No audit events recorded yet"
          description="Administrator approvals, rejections, and dispatch lifecycle actions are logged here."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAECF0] text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                <th className="pb-2.5">Action</th>
                <th className="pb-2.5">Entity</th>
                <th className="pb-2.5">Transition</th>
                <th className="pb-2.5">Actor</th>
                <th className="pb-2.5 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#F9FAFB]">
                  <td className="py-2.5 font-medium text-[#101828]">{log.action}</td>
                  <td className="py-2.5 font-mono text-[#667085]">
                    {log.entity_type}:{log.entity_id}
                  </td>
                  <td className="py-2.5 text-[#344054]">
                    {log.previous_state || log.new_state
                      ? `${log.previous_state || '—'} → ${log.new_state || '—'}`
                      : 'Telemetry update'}
                  </td>
                  <td className="py-2.5 font-medium text-[#4F46E5]">@{log.actor}</td>
                  <td className="py-2.5 text-right text-[#667085]">{log.created_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PanelCard>
  );
}

export default function ResourceLogisticsPanels({
  depots = [],
  resources = [],
  vehicles = [],
  dispatches = [],
  inventoryTransactions = [],
  loading = false,
  isAdmin = false,
  onDispatchUpdated,
  onResetSearch,
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <WarehouseInventoryPanel
          depots={depots}
          loading={loading}
          onResetSearch={onResetSearch}
        />
        <ResourceAvailabilityPanel
          resources={resources}
          loading={loading}
          onResetSearch={onResetSearch}
        />
      </div>

      <VehicleFleetPanel vehicles={vehicles} loading={loading} onResetSearch={onResetSearch} />

      <RecentDeliveriesPanel
        dispatches={dispatches}
        loading={loading}
        isAdmin={isAdmin}
        onDispatchUpdated={onDispatchUpdated}
        onResetSearch={onResetSearch}
      />

      {inventoryTransactions.length > 0 && (
        <InventoryTransactionsPanel transactions={inventoryTransactions} />
      )}
    </div>
  );
}
