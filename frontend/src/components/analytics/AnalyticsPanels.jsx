import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Flame, Package, Truck } from 'lucide-react';
import { EmptyState, PanelCard, SectionHeader } from '../common/MotionPrimitives.jsx';

function LightTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-lg border border-[#EAECF0] bg-white px-3 py-2 text-xs shadow-md shadow-[#101828]/10">
      <p className="mb-1 font-semibold text-[#101828]">{label}</p>
      {payload.map((entry) => (
        <p key={entry.name} className="flex items-center gap-2 text-[#667085]">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: entry.color || entry.fill }}
          />
          <span>{entry.name}:</span>
          <span className="font-mono font-semibold text-[#101828]">
            {Number(entry.value).toLocaleString()}
          </span>
        </p>
      ))}
    </div>
  );
}

const SEVERITY_COLORS = {
  Critical: '#F04438',
  High: '#F79009',
  Moderate: '#4F46E5',
  Low: '#12B76A',
};

const VEHICLE_STATUS_COLORS = {
  Available: '#12B76A',
  'In Transit': '#F79009',
  Standby: '#4F46E5',
  Maintenance: '#98A2B3',
};

export default function AnalyticsPanels({
  regions = [],
  resources = [],
  vehicles = [],
  dispatches = [],
}) {
  const regionSeverityData = useMemo(() => {
    const buckets = {
      Critical: { severity: 'Critical', population: 0, regions: 0, fill: SEVERITY_COLORS.Critical },
      High: { severity: 'High', population: 0, regions: 0, fill: SEVERITY_COLORS.High },
      Moderate: { severity: 'Moderate', population: 0, regions: 0, fill: SEVERITY_COLORS.Moderate },
      Low: { severity: 'Low', population: 0, regions: 0, fill: SEVERITY_COLORS.Low },
    };

    for (const reg of regions) {
      const sev =
        reg.urgency_score >= 90
          ? 'Critical'
          : reg.urgency_score >= 75
          ? 'High'
          : reg.urgency_score >= 50
          ? 'Moderate'
          : 'Low';
      buckets[sev].population += reg.affected_population || 0;
      buckets[sev].regions += 1;
    }

    return Object.values(buckets).filter((b) => b.regions > 0);
  }, [regions]);

  const resourceDistributionData = useMemo(() => {
    const byType = new Map();
    for (const res of resources) {
      const existing = byType.get(res.resource_type) || {
        resource: res.resource_type,
        available: 0,
        allocated: 0,
      };
      existing.available += res.quantity_available || 0;
      byType.set(res.resource_type, existing);
    }

    for (const disp of dispatches) {
      if (disp.status !== 'Cancelled') {
        const existing = byType.get(disp.resource_type) || {
          resource: disp.resource_type,
          available: 0,
          allocated: 0,
        };
        existing.allocated += disp.quantity || 0;
        byType.set(disp.resource_type, existing);
      }
    }

    return Array.from(byType.values());
  }, [resources, dispatches]);

  const deliveryPerformanceData = useMemo(() => {
    if (dispatches.length > 0) {
      const statusCounts = { Pending: 0, Approved: 0, 'In Transit': 0, Delivered: 0 };
      for (const d of dispatches) {
        if (statusCounts[d.status] !== undefined) statusCounts[d.status] += 1;
      }
      return Object.entries(statusCounts).map(([label, count]) => ({
        name: label,
        value: count,
        fill: label === 'Delivered' ? '#12B76A' : '#4F46E5',
      }));
    }

    return vehicles.map((v) => ({
      name: v.vehicle_name,
      value: v.capacity_kg,
      fill: VEHICLE_STATUS_COLORS[v.status] || '#4F46E5',
    }));
  }, [dispatches, vehicles]);

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {/* 1. Disaster Severity Distribution */}
      <PanelCard>
        <div className="pb-4">
          <SectionHeader
            icon={Flame}
            accentClass="text-[#F04438]"
            title="Disaster Severity Distribution"
            subtitle="Affected population grouped by urgency tier"
          />
        </div>
        {regionSeverityData.length === 0 ? (
          <EmptyState title="No region metrics available" />
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={regionSeverityData}
                margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EAECF0" vertical={false} />
                <XAxis
                  dataKey="severity"
                  tick={{ fill: '#667085', fontSize: 11 }}
                  axisLine={{ stroke: '#EAECF0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#667085', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<LightTooltip />} cursor={{ fill: '#F9FAFB' }} />
                <Bar dataKey="population" name="Affected Population" radius={[6, 6, 0, 0]}>
                  {regionSeverityData.map((entry) => (
                    <Cell key={entry.severity} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelCard>

      {/* 2. Resource Distribution */}
      <PanelCard>
        <div className="pb-4">
          <SectionHeader
            icon={Package}
            accentClass="text-[#4F46E5]"
            title="Resource Distribution"
            subtitle="Available depot reserves vs allocated stock"
          />
        </div>
        {resourceDistributionData.length === 0 ? (
          <EmptyState title="No resource inventory data" />
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={resourceDistributionData}
                margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EAECF0" vertical={false} />
                <XAxis
                  dataKey="resource"
                  tick={{ fill: '#667085', fontSize: 10 }}
                  axisLine={{ stroke: '#EAECF0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#667085', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<LightTooltip />} cursor={{ fill: '#F9FAFB' }} />
                <Legend wrapperStyle={{ fontSize: '11px', color: '#667085' }} />
                <Bar dataKey="available" name="Available" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="allocated" name="Allocated" fill="#12B76A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelCard>

      {/* 3. Delivery & Fleet Performance */}
      <PanelCard>
        <div className="pb-4">
          <SectionHeader
            icon={Truck}
            accentClass="text-[#12B76A]"
            title="Delivery & Fleet Performance"
            subtitle={
              dispatches.length > 0
                ? 'Active & completed dispatches by status'
                : 'Fleet payload readiness (kg) · Dispatches start Phase 4'
            }
          />
        </div>
        {deliveryPerformanceData.length === 0 ? (
          <EmptyState title="No fleet or dispatch metrics" />
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={deliveryPerformanceData}
                margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EAECF0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#667085', fontSize: 10 }}
                  axisLine={{ stroke: '#EAECF0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#667085', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<LightTooltip />} cursor={{ fill: '#F9FAFB' }} />
                <Bar
                  dataKey="value"
                  name={dispatches.length > 0 ? 'Dispatches' : 'Capacity (kg)'}
                  radius={[6, 6, 0, 0]}
                >
                  {deliveryPerformanceData.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelCard>
    </div>
  );
}
