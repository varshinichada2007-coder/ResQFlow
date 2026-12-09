import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Clock,
  Flame,
  Package,
  Truck,
  Users,
} from 'lucide-react';
import { SkeletonCard, StatusBadge } from '../common/MotionPrimitives.jsx';

const ICON_MAP = {
  'active-disasters': Flame,
  'affected-population': Users,
  'available-resources': Package,
  'active-vehicles': Truck,
  'pending-deliveries': Clock,
  'completed-operations': CheckCircle2,
};

const ICON_TONE = {
  red: 'bg-[#FEF3F2] text-[#F04438] border-[#FECDCA]',
  amber: 'bg-[#FFFAEB] text-[#F79009] border-[#FEDF89]',
  indigo: 'bg-[#EEF2FF] text-[#4F46E5] border-[#C7D7FE]',
  blue: 'bg-[#EFF8FF] text-[#1570EF] border-[#B2DDFF]',
  purple: 'bg-[#F4F3FF] text-[#6366F1] border-[#D9D6FE]',
  green: 'bg-[#ECFDF3] text-[#12B76A] border-[#A6F4C5]',
};

export function buildKpiMetricsFromSnapshot({
  incidents = [],
  regions = [],
  depots = [],
  resources = [],
  vehicles = [],
  dispatches = [],
}) {
  const activeIncidents = incidents.filter((i) => i.status === 'Active');
  const criticalIncidents = activeIncidents.filter((i) => i.severity === 'Critical');
  const totalAffected = regions.reduce((sum, r) => sum + (r.affected_population || 0), 0);
  const totalUnits = resources.reduce((sum, r) => sum + (r.quantity_available || 0), 0);
  const activeVehicles = vehicles.filter(
    (v) => v.status === 'Available' || v.status === 'In Transit'
  );
  const pendingDispatches = dispatches.filter((d) =>
    ['Pending', 'Approved', 'In Transit'].includes(d.status)
  );
  const completedDispatches = dispatches.filter((d) => d.status === 'Delivered');

  return [
    {
      id: 'active-disasters',
      label: 'Active Disasters',
      value: String(activeIncidents.length),
      trend: `${criticalIncidents.length} critical`,
      trendTone: criticalIncidents.length > 0 ? 'critical' : 'neutral',
      sublabel: `${incidents.length} total incidents`,
      accent: 'red',
    },
    {
      id: 'affected-population',
      label: 'Affected Population',
      value: totalAffected.toLocaleString(),
      trend: `${regions.length} regions`,
      trendTone: totalAffected > 0 ? 'warning' : 'neutral',
      sublabel: 'Tracked across active zones',
      accent: 'amber',
    },
    {
      id: 'available-resources',
      label: 'Available Resources',
      value: totalUnits.toLocaleString(),
      trend: `${depots.length} depots`,
      trendTone: totalUnits > 0 ? 'success' : 'warning',
      sublabel: `${resources.length} supply line items`,
      accent: 'indigo',
    },
    {
      id: 'active-vehicles',
      label: 'Active Vehicles',
      value: `${activeVehicles.length} / ${vehicles.length}`,
      trend: `${vehicles.filter((v) => v.status === 'Standby').length} standby`,
      trendTone: 'info',
      sublabel: 'Operational fleet capacity',
      accent: 'blue',
    },
    {
      id: 'pending-deliveries',
      label: 'Pending Deliveries',
      value: String(pendingDispatches.length),
      trend: pendingDispatches.length > 0 ? 'Active' : 'Phase 4',
      trendTone: pendingDispatches.length > 0 ? 'warning' : 'neutral',
      sublabel: 'Dispatch queue status',
      accent: 'purple',
    },
    {
      id: 'completed-operations',
      label: 'Completed Relief Ops',
      value: String(completedDispatches.length),
      trend: completedDispatches.length > 0 ? 'Delivered' : '0 logged',
      trendTone: completedDispatches.length > 0 ? 'success' : 'neutral',
      sublabel: 'Confirmed deliveries',
      accent: 'green',
    },
  ];
}

export default function KpiCards({ metrics = [], loading = false }) {
  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, idx) => (
          <SkeletonCard key={idx} lines={3} />
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {metrics.map((metric, idx) => {
        const Icon = ICON_MAP[metric.id] || Package;
        const iconStyle = ICON_TONE[metric.accent] || ICON_TONE.indigo;

        return (
          <motion.div
            key={metric.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: idx * 0.03 }}
            className="rounded-xl border border-[#EAECF0] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition hover:border-[#D0D5DD] hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-lg border ${iconStyle}`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <StatusBadge label={metric.trend} tone={metric.trendTone} />
            </div>

            <div className="mt-3">
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-[#101828]">
                {metric.value}
              </p>
              <p className="mt-0.5 text-xs font-medium text-[#344054]">{metric.label}</p>
              <p className="mt-0.5 text-[11px] text-[#667085]">{metric.sublabel}</p>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
