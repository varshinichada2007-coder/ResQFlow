import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, MapPin, PlusCircle, Radio, Sparkles, Users, X } from 'lucide-react';
import { analyzeDisasterWithAi, createIncident } from '../../api/client.js';
import {
  ApiErrorBanner,
  EmptyState,
  PanelCard,
  SectionHeader,
  SkeletonCard,
  StatusBadge,
} from '../common/MotionPrimitives.jsx';

function deriveRegionSeverity(region) {
  if (region.incident_severity) return region.incident_severity;
  if ((region.urgency_score || 0) >= 90) return 'Critical';
  if ((region.urgency_score || 0) >= 75) return 'High';
  return 'Moderate';
}

export default function DisasterMonitoringView({
  incidents = [],
  regions = [],
  loading = false,
  onFocusOnMap,
  onIncidentCreated,
  onResetSearch,
}) {
  const [severityFilter, setSeverityFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [analyzingRegionId, setAnalyzingRegionId] = useState(null);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [analysisError, setAnalysisError] = useState('');

  async function handleAnalyzeRegion(region) {
    setAnalyzingRegionId(region.id);
    setAnalysisError('');
    setAnalysisResult(null);

    const parentIncident = incidents.find((i) => i.id === region.incident_id);

    try {
      const response = await analyzeDisasterWithAi({
        title: parentIncident?.title || region.incident_title || region.region_name,
        description:
          parentIncident?.description ||
          `${region.disaster_type || 'Disaster'} impacting ${region.region_name} (${region.affected_population} affected).`,
        disaster_type: region.disaster_type || parentIncident?.disaster_type || 'Flood',
        affected_population: region.affected_population || 0,
        location: {
          region_name: region.region_name,
          latitude: region.latitude,
          longitude: region.longitude,
        },
        incident_info: `Current urgency score ${region.urgency_score}/100, vulnerability ${region.vulnerability_score}/100, status ${region.status}`,
      });

      setAnalysisResult({
        regionName: region.region_name,
        ...response.data,
        meta: response.meta,
      });
    } catch (err) {
      setAnalysisError(
        err.response?.data?.error?.message ||
          err.message ||
          'Gemini disaster analysis failed'
      );
    } finally {
      setAnalyzingRegionId(null);
    }
  }

  const [form, setForm] = useState({
    title: '',
    disaster_type: 'Flood',
    severity: 'High',
    description: '',
    region_name: '',
    latitude: '28.6410',
    longitude: '77.2280',
    affected_population: '450',
    urgency_score: '80',
    supply_type: 'Drinking water',
    supply_qty: '1000',
    supply_unit: 'liters',
  });

  const filteredRegions =
    severityFilter === 'All'
      ? regions
      : regions.filter((r) => deriveRegionSeverity(r) === severityFilter);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError('');

    try {
      const payload = {
        title: form.title,
        disaster_type: form.disaster_type,
        severity: form.severity,
        description: form.description,
        status: 'Active',
        regions: form.region_name.trim()
          ? [
              {
                region_name: form.region_name.trim(),
                latitude: Number(form.latitude),
                longitude: Number(form.longitude),
                affected_population: Number(form.affected_population),
                urgency_score: Number(form.urgency_score),
                vulnerability_score: 70,
                required_supplies: [
                  {
                    resource_type: form.supply_type,
                    quantity: Number(form.supply_qty),
                    unit: form.supply_unit,
                  },
                ],
                status: 'Awaiting Supply',
              },
            ]
          : [],
      };

      await createIncident(payload);
      setModalOpen(false);
      setForm({
        title: '',
        disaster_type: 'Flood',
        severity: 'High',
        description: '',
        region_name: '',
        latitude: '28.6410',
        longitude: '77.2280',
        affected_population: '450',
        urgency_score: '80',
        supply_type: 'Drinking water',
        supply_qty: '1000',
        supply_unit: 'liters',
      });
      await onIncidentCreated?.();
    } catch (err) {
      setSubmitError(
        err.response?.data?.error?.message || err.message || 'Failed to log incident'
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} lines={4} />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PanelCard>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <SectionHeader
            icon={Radio}
            accentClass="text-[#F04438]"
            title="Disaster Monitoring & Affected Regions"
            subtitle={`${incidents.length} incident(s) and ${regions.length} affected region(s) stored in SQLite`}
          />

          <div className="flex flex-wrap items-center gap-2">
            {['All', 'Critical', 'High', 'Moderate'].map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setSeverityFilter(level)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  severityFilter === level
                    ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#3538CD]'
                    : 'border-[#EAECF0] bg-white text-[#667085] hover:bg-[#F9FAFB] hover:text-[#101828]'
                }`}
              >
                {level}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-[#4338CA]"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Log Incident
            </button>
          </div>
        </div>

        {filteredRegions.length === 0 ? (
          <EmptyState
            title="No affected regions match your filters"
            description="Reset the severity filter or search bar, or log a new incident."
            onReset={() => {
              setSeverityFilter('All');
              onResetSearch?.();
            }}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredRegions.map((region) => {
              const sev = deriveRegionSeverity(region);
              return (
                <div
                  key={region.id}
                  className="flex flex-col justify-between rounded-xl border border-[#EAECF0] bg-[#F9FAFB] p-4 transition hover:border-[#D0D5DD] hover:bg-white"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#4F46E5]">
                            REG-{region.id}
                          </span>
                          <span className="text-xs text-[#667085]">
                            &middot; {region.disaster_type || 'Incident'}
                          </span>
                        </div>
                        <h3 className="mt-1 text-sm font-semibold text-[#101828]">
                          {region.region_name}
                        </h3>
                        <p className="text-xs text-[#667085]">{region.incident_title}</p>
                      </div>
                      <StatusBadge label={sev} tone={sev} dot />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(region.required_supplies || []).map((item, idx) => {
                        const label =
                          typeof item === 'string'
                            ? item
                            : `${item.resource_type}: ${item.quantity.toLocaleString()} ${item.unit}`;
                        return (
                          <span
                            key={`${label}-${idx}`}
                            className="rounded-md border border-[#EAECF0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#344054]"
                          >
                            {label}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EAECF0] pt-3">
                    <div className="flex items-center gap-4 text-xs text-[#667085]">
                      <span className="flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-[#F79009]" />
                        {(region.affected_population || 0).toLocaleString()}
                      </span>
                      <span>
                        Urgency:{' '}
                        <strong className="font-mono text-[#101828]">
                          {region.urgency_score}/100
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAnalyzeRegion(region)}
                        disabled={analyzingRegionId === region.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D7FE] bg-[#EEF2FF] px-3 py-1.5 text-xs font-medium text-[#3538CD] transition hover:bg-[#E0E7FF] disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {analyzingRegionId === region.id ? 'Analyzing...' : 'Analyze with AI'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onFocusOnMap(region)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition hover:bg-[#F9FAFB]"
                      >
                        <MapPin className="h-3.5 w-3.5 text-[#4F46E5]" />
                        Inspect on Map
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>

      {/* AI Disaster Analysis Preview (Gemini) */}
      {(analysisError || analysisResult) && (
        <PanelCard>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <SectionHeader
              icon={Bot}
              title="AI Disaster Analysis Preview"
              subtitle={
                analysisResult
                  ? `Structured Gemini assessment for ${analysisResult.regionName}`
                  : 'Gemini API response status'
              }
            />
            <StatusBadge
              label="AI-Generated Estimate · Decision Support Only"
              tone="indigo"
            />
          </div>

          {analysisError ? (
            <ApiErrorBanner message={analysisError} />
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3">
                  <p className="text-[11px] text-[#667085]">Identified Type</p>
                  <p className="mt-1 text-sm font-semibold text-[#101828]">
                    {analysisResult.identified_disaster_type}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3">
                  <p className="text-[11px] text-[#667085]">Suggested Severity</p>
                  <div className="mt-1">
                    <StatusBadge
                      label={analysisResult.suggested_severity}
                      tone={analysisResult.suggested_severity}
                      dot
                    />
                  </div>
                </div>
                <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3">
                  <p className="text-[11px] text-[#667085]">Est. Urgency / Priority</p>
                  <p className="mt-1 text-sm font-semibold text-[#101828]">
                    {analysisResult.estimated_urgency}/100 &middot;{' '}
                    {analysisResult.priority_level}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3">
                  <p className="text-[11px] text-[#667085]">AI Confidence</p>
                  <p className="mt-1 text-sm font-semibold text-[#101828]">
                    {Math.round((analysisResult.confidence_indicator?.score || 0) * 100)}% (
                    {analysisResult.confidence_indicator?.label})
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3 text-xs text-[#344054]">
                <p className="mb-1 font-semibold text-[#101828]">Analysis Explanation</p>
                <p>{analysisResult.explanation}</p>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#101828]">
                  Recommended Supplies (AI Estimate)
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(analysisResult.required_supplies || []).map((sup, i) => (
                    <div
                      key={`${sup.resource_type}-${i}`}
                      className="rounded-lg border border-[#EAECF0] bg-white px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[#101828]">
                        {sup.resource_type}: {sup.estimated_quantity.toLocaleString()} {sup.unit}
                      </span>
                      <p className="mt-0.5 text-[11px] text-[#667085]">{sup.rationale}</p>
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-[#667085]">
                {analysisResult.confidence_indicator?.disclaimer}
                {analysisResult.meta?.model
                  ? ` · Model: ${analysisResult.meta.model} (${analysisResult.meta.execution_time_ms}ms)`
                  : ''}
              </p>
            </div>
          )}
        </PanelCard>
      )}

      {/* Log Incident Modal */}
      <AnimatePresence>
        {modalOpen && (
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
              className="w-full max-w-lg rounded-xl border border-[#EAECF0] bg-white p-5 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[#EAECF0] pb-3">
                <h3 className="text-sm font-semibold text-[#101828]">
                  Log New Disaster Incident
                </h3>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="text-[#667085] hover:text-[#101828]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
                {submitError && (
                  <p className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2 text-[#B42318]">
                    {submitError}
                  </p>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-[#344054]">
                      Incident Title
                    </label>
                    <input
                      required
                      minLength={3}
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      placeholder="e.g. Hindon Embankment Breach"
                      className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-[#344054]">
                      Disaster Type
                    </label>
                    <input
                      required
                      value={form.disaster_type}
                      onChange={(e) => setForm({ ...form, disaster_type: e.target.value })}
                      className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-[#344054]">Severity</label>
                    <select
                      value={form.severity}
                      onChange={(e) => setForm({ ...form, severity: e.target.value })}
                      className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                    >
                      <option value="Critical">Critical</option>
                      <option value="High">High</option>
                      <option value="Moderate">Moderate</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-[#344054]">
                      Affected Region Name
                    </label>
                    <input
                      required
                      value={form.region_name}
                      onChange={(e) => setForm({ ...form, region_name: e.target.value })}
                      placeholder="e.g. Sector 18 Relief Zone"
                      className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-[#344054]">Description</label>
                  <textarea
                    required
                    minLength={5}
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Operational situation summary..."
                    className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-medium text-[#344054]">Latitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      required
                      value={form.latitude}
                      onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                      className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-[#344054]">Longitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      required
                      value={form.longitude}
                      onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                      className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-[#344054]">
                      Affected Pop.
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={form.affected_population}
                      onChange={(e) =>
                        setForm({ ...form, affected_population: e.target.value })
                      }
                      className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828]"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 font-medium text-[#344054] hover:bg-[#F9FAFB]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-[#4F46E5] px-4 py-2 font-medium text-white transition hover:bg-[#4338CA] disabled:opacity-50"
                  >
                    {submitting ? 'Saving...' : 'Save Incident'}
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
