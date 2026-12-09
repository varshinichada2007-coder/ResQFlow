import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Play, RefreshCw, RotateCcw } from 'lucide-react';
import {
  clearStoredAuthToken,
  fetchCurrentUser,
  fetchDashboardSnapshot,
  fetchHealthStatus,
  getStoredAuthToken,
  resetDemoScenario,
  runSwarmSimulation,
} from './api/client.js';
import Sidebar, { NAV_ITEMS } from './components/layout/Sidebar.jsx';
import TopHeader from './components/layout/TopHeader.jsx';
import LoginModal from './components/auth/LoginModal.jsx';
import KpiCards, { buildKpiMetricsFromSnapshot } from './components/dashboard/KpiCards.jsx';
import OperationsMap from './components/map/OperationsMap.jsx';
import AgentControlCentre from './components/agents/AgentControlCentre.jsx';
import ActivityTimeline from './components/activity/ActivityTimeline.jsx';
import ResourceLogisticsPanels, {
  AuditLogsPanel,
  InventoryTransactionsPanel,
  RecentDeliveriesPanel,
  ResourceAvailabilityPanel,
  VehicleFleetPanel,
  WarehouseInventoryPanel,
} from './components/logistics/ResourceLogisticsPanels.jsx';
import AnalyticsPanels from './components/analytics/AnalyticsPanels.jsx';
import DisasterMonitoringView from './components/disasters/DisasterMonitoringView.jsx';
import SettingsView from './components/views/SettingsView.jsx';
import {
  ApiErrorBanner,
  SampleDataBanner,
} from './components/common/MotionPrimitives.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState(null);
  const [selectedRunId, setSelectedRunId] = useState(null);
  const [swarmRunning, setSwarmRunning] = useState(false);
  const [swarmError, setSwarmError] = useState('');
  const [demoResetting, setDemoResetting] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  const [authUser, setAuthUser] = useState(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState('');

  const [health, setHealth] = useState(null);
  const [snapshot, setSnapshot] = useState({
    incidents: [],
    regions: [],
    depots: [],
    resources: [],
    vehicles: [],
    routes: [],
    dispatches: [],
    agentLogs: [],
    swarmRuns: [],
    inventoryTransactions: [],
    auditLogs: [],
  });
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');

  // Verify existing stored token on startup and listen for 401 expiry
  useEffect(() => {
    const token = getStoredAuthToken();
    if (token) {
      fetchCurrentUser()
        .then((user) => setAuthUser(user))
        .catch(() => {
          clearStoredAuthToken();
          setAuthUser(null);
        });
    }

    function handleAuthExpired() {
      setAuthUser(null);
      setAuthNotice('Your session expired or became invalid. Please sign in again.');
    }

    window.addEventListener('resqflow:auth-expired', handleAuthExpired);
    return () => window.removeEventListener('resqflow:auth-expired', handleAuthExpired);
  }, []);

  const handleLogout = useCallback(() => {
    clearStoredAuthToken();
    setAuthUser(null);
    setAuthNotice('');
  }, []);

  const loadBackendData = useCallback(async () => {
    setLoading(true);
    setApiError('');
    try {
      const [healthData, dbSnapshot] = await Promise.all([
        fetchHealthStatus(),
        fetchDashboardSnapshot(),
      ]);
      setHealth(healthData);
      setSnapshot(dbSnapshot);
      setLastUpdated(new Date());
      setSelectedRegion((prev) => {
        if (prev && dbSnapshot.regions.some((r) => r.id === prev.id)) {
          return dbSnapshot.regions.find((r) => r.id === prev.id);
        }
        return dbSnapshot.regions[0] || null;
      });
      setSelectedIncidentId((prev) => {
        if (prev && dbSnapshot.incidents.some((i) => i.id === prev)) {
          return prev;
        }
        return dbSnapshot.incidents[0]?.id || null;
      });
      setSelectedRunId((prev) => {
        if (prev && dbSnapshot.swarmRuns.some((r) => r.id === prev)) {
          return prev;
        }
        return dbSnapshot.swarmRuns[0]?.id || null;
      });
    } catch (err) {
      setHealth(null);
      setApiError(err.message || 'Unable to reach ResQFlow backend API');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackendData();
  }, [loadBackendData]);

  const handleStartSimulation = useCallback(async () => {
    const targetId = selectedIncidentId || snapshot.incidents[0]?.id;
    if (!targetId) return;

    setSwarmRunning(true);
    setSwarmError('');
    try {
      const result = await runSwarmSimulation(targetId);
      setSelectedRunId(result.run_id);
      await loadBackendData();
    } catch (err) {
      const serverErr =
        err.response?.data?.data?.error_message || err.response?.data?.error?.message;
      setSwarmError(serverErr || err.message || 'Swarm execution failed');
      await loadBackendData();
    } finally {
      setSwarmRunning(false);
    }
  }, [selectedIncidentId, snapshot.incidents, loadBackendData]);

  const handleResetDemo = useCallback(async () => {
    setDemoResetting(true);
    setSwarmError('');
    try {
      await resetDemoScenario();
      setSelectedRunId(null);
      await loadBackendData();
    } catch (err) {
      setSwarmError(
        err.response?.data?.error?.message || err.message || 'Demo reset failed'
      );
    } finally {
      setDemoResetting(false);
    }
  }, [loadBackendData]);

  const isAdmin = authUser?.role === 'admin';
  const query = searchQuery.trim().toLowerCase();

  const filteredRegions = useMemo(() => {
    if (!query) return snapshot.regions;
    return snapshot.regions.filter(
      (r) =>
        r.region_name.toLowerCase().includes(query) ||
        String(r.id).includes(query) ||
        (r.disaster_type || '').toLowerCase().includes(query) ||
        (r.incident_severity || '').toLowerCase().includes(query)
    );
  }, [query, snapshot.regions]);

  const filteredDepots = useMemo(() => {
    if (!query) return snapshot.depots;
    return snapshot.depots.filter(
      (d) =>
        d.depot_name.toLowerCase().includes(query) ||
        d.address.toLowerCase().includes(query) ||
        (d.resources || []).some((res) => res.resource_type.toLowerCase().includes(query))
    );
  }, [query, snapshot.depots]);

  const filteredResources = useMemo(() => {
    if (!query) return snapshot.resources;
    return snapshot.resources.filter(
      (r) =>
        r.resource_type.toLowerCase().includes(query) ||
        (r.depot_name || '').toLowerCase().includes(query)
    );
  }, [query, snapshot.resources]);

  const filteredVehicles = useMemo(() => {
    if (!query) return snapshot.vehicles;
    return snapshot.vehicles.filter(
      (v) =>
        v.vehicle_name.toLowerCase().includes(query) ||
        v.vehicle_type.toLowerCase().includes(query) ||
        v.status.toLowerCase().includes(query)
    );
  }, [query, snapshot.vehicles]);

  const filteredDispatches = useMemo(() => {
    if (!query) return snapshot.dispatches;
    return snapshot.dispatches.filter(
      (d) =>
        String(d.id).includes(query) ||
        d.resource_type.toLowerCase().includes(query) ||
        (d.vehicle_name || '').toLowerCase().includes(query) ||
        (d.region_name || '').toLowerCase().includes(query) ||
        (d.status || '').toLowerCase().includes(query)
    );
  }, [query, snapshot.dispatches]);

  const activeRun = useMemo(
    () =>
      snapshot.swarmRuns.find((r) => r.id === selectedRunId) ||
      snapshot.swarmRuns[0] ||
      null,
    [snapshot.swarmRuns, selectedRunId]
  );

  const kpiMetrics = useMemo(() => buildKpiMetricsFromSnapshot(snapshot), [snapshot]);

  const criticalAlerts = useMemo(
    () =>
      snapshot.regions
        .filter((r) => (r.urgency_score || 0) >= 75 || r.incident_severity === 'Critical')
        .map((r) => ({
          ...r,
          name: r.region_name,
          severity: r.incident_severity || (r.urgency_score >= 90 ? 'Critical' : 'High'),
          updatedAt: r.status,
          summary: `${(r.affected_population || 0).toLocaleString()} affected · Urgency ${r.urgency_score}/100`,
        })),
    [snapshot.regions]
  );

  const navItemsWithCounts = useMemo(
    () =>
      NAV_ITEMS.map((item) => {
        if (item.id === 'disasters') {
          return { ...item, badge: String(snapshot.regions.length) };
        }
        if (item.id === 'operations' && snapshot.dispatches.length > 0) {
          return { ...item, badge: String(snapshot.dispatches.length) };
        }
        return item;
      }),
    [snapshot.regions.length, snapshot.dispatches.length]
  );

  const activeNavItem =
    navItemsWithCounts.find((item) => item.id === activeTab) || navItemsWithCounts[0];

  function handleInspectRegionOnMap(region) {
    setSelectedRegion(region);
    setActiveTab('map');
  }

  function handleClearSearch() {
    setSearchQuery('');
  }

  const lastUpdatedText = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Syncing...';

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-[#101828]">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        health={health}
        navItems={navItemsWithCounts}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-h-screen flex-col lg:pl-64">
        <TopHeader
          pageTitle={activeNavItem.label}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          health={health}
          healthLoading={loading}
          healthError={apiError}
          onRefreshHealth={loadBackendData}
          alerts={criticalAlerts}
          onSelectRegionFromAlert={handleInspectRegionOnMap}
          onNavigateSettings={() => setActiveTab('settings')}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          authUser={authUser}
          onOpenLogin={() => {
            setAuthNotice('');
            setLoginModalOpen(true);
          }}
          onLogout={handleLogout}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-6 sm:px-6">
          {apiError && (
            <ApiErrorBanner
              message={`Backend API error (${apiError}). Ensure Express is running on port 5000.`}
              onRetry={loadBackendData}
            />
          )}

          {authNotice && (
            <ApiErrorBanner
              message={authNotice}
              onRetry={() => {
                setAuthNotice('');
                setLoginModalOpen(true);
              }}
            />
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="space-y-5"
            >
              {activeTab === 'overview' && (
                <>
                  {/* Overview Welcome Header */}
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
                        Emergency Operations Overview
                      </h2>
                      <p className="mt-0.5 text-sm text-[#667085]">
                        Live SQLite operational metrics, human approval workflows, and active dispatch telemetry.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-xs text-[#667085]">
                        Last updated:{' '}
                        <strong className="font-medium text-[#344054]">{lastUpdatedText}</strong>
                      </span>

                      <button
                        type="button"
                        onClick={loadBackendData}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] shadow-2xs transition hover:bg-[#F9FAFB] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>

                      {isAdmin && health?.environment !== 'production' && (
                        <button
                          type="button"
                          onClick={handleResetDemo}
                          disabled={demoResetting || swarmRunning}
                          title="Reset operational database to clean simulated flood baseline"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] shadow-2xs transition hover:bg-[#F9FAFB] disabled:opacity-50"
                        >
                          <RotateCcw
                            className={`h-3.5 w-3.5 ${demoResetting ? 'animate-spin' : ''}`}
                          />
                          {demoResetting ? 'Resetting...' : 'Reset Demo'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleStartSimulation}
                        disabled={swarmRunning || loading || snapshot.incidents.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-[#4338CA] disabled:opacity-50"
                      >
                        {swarmRunning ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        {swarmRunning ? 'Running Swarm...' : 'Start Simulation'}
                      </button>
                    </div>
                  </div>

                  <SampleDataBanner text="All 6 AI agents, SQLite inventory, OSRM routes, human approval, and dispatch execution run live. In-transit movement uses clearly labeled simulated OSRM interpolation." />

                  <KpiCards metrics={kpiMetrics} loading={loading} />

                  <OperationsMap
                    regions={filteredRegions}
                    depots={filteredDepots}
                    vehicles={filteredVehicles}
                    dispatches={filteredDispatches}
                    routes={snapshot.routes}
                    selectedRegion={selectedRegion}
                    onSelectRegion={setSelectedRegion}
                    onRouteCalculated={loadBackendData}
                    loading={loading}
                  />

                  <div className="grid gap-5 xl:grid-cols-12">
                    <div className="xl:col-span-8">
                      <AgentControlCentre
                        incidents={snapshot.incidents}
                        selectedIncidentId={selectedIncidentId}
                        onSelectIncidentId={setSelectedIncidentId}
                        swarmRuns={snapshot.swarmRuns}
                        activeRun={activeRun}
                        onSelectRun={(run) => setSelectedRunId(run.id)}
                        swarmRunning={swarmRunning}
                        swarmError={swarmError}
                        onStartSimulation={handleStartSimulation}
                        onProposalActionComplete={loadBackendData}
                        authUser={authUser}
                        onOpenLogin={() => setLoginModalOpen(true)}
                        searchQuery={searchQuery}
                        onResetSearch={handleClearSearch}
                      />
                    </div>
                    <div className="xl:col-span-4">
                      <ActivityTimeline
                        logs={snapshot.agentLogs}
                        auditLogs={snapshot.auditLogs}
                      />
                    </div>
                  </div>

                  <ResourceLogisticsPanels
                    depots={filteredDepots}
                    resources={filteredResources}
                    vehicles={filteredVehicles}
                    dispatches={filteredDispatches}
                    inventoryTransactions={snapshot.inventoryTransactions}
                    loading={loading}
                    isAdmin={isAdmin}
                    onDispatchUpdated={loadBackendData}
                    onResetSearch={handleClearSearch}
                  />

                  <AnalyticsPanels
                    regions={snapshot.regions}
                    resources={snapshot.resources}
                    vehicles={snapshot.vehicles}
                    dispatches={snapshot.dispatches}
                  />
                </>
              )}

              {activeTab === 'disasters' && (
                <DisasterMonitoringView
                  incidents={snapshot.incidents}
                  regions={filteredRegions}
                  loading={loading}
                  onFocusOnMap={handleInspectRegionOnMap}
                  onIncidentCreated={loadBackendData}
                  onResetSearch={handleClearSearch}
                />
              )}

              {activeTab === 'map' && (
                <OperationsMap
                  regions={filteredRegions}
                  depots={filteredDepots}
                  vehicles={filteredVehicles}
                  dispatches={filteredDispatches}
                  routes={snapshot.routes}
                  selectedRegion={selectedRegion}
                  onSelectRegion={setSelectedRegion}
                  onRouteCalculated={loadBackendData}
                  loading={loading}
                  expanded
                />
              )}

              {activeTab === 'agents' && (
                <div className="space-y-5">
                  <AgentControlCentre
                    incidents={snapshot.incidents}
                    selectedIncidentId={selectedIncidentId}
                    onSelectIncidentId={setSelectedIncidentId}
                    swarmRuns={snapshot.swarmRuns}
                    activeRun={activeRun}
                    onSelectRun={(run) => setSelectedRunId(run.id)}
                    swarmRunning={swarmRunning}
                    swarmError={swarmError}
                    onStartSimulation={handleStartSimulation}
                    onProposalActionComplete={loadBackendData}
                    authUser={authUser}
                    onOpenLogin={() => setLoginModalOpen(true)}
                    searchQuery={searchQuery}
                    onResetSearch={handleClearSearch}
                  />
                  <ActivityTimeline
                    logs={snapshot.agentLogs}
                    auditLogs={snapshot.auditLogs}
                  />
                </div>
              )}

              {activeTab === 'resources' && (
                <div className="space-y-5">
                  <WarehouseInventoryPanel
                    depots={filteredDepots}
                    loading={loading}
                    onResetSearch={handleClearSearch}
                  />
                  <ResourceAvailabilityPanel
                    resources={filteredResources}
                    loading={loading}
                    onResetSearch={handleClearSearch}
                  />
                  <InventoryTransactionsPanel transactions={snapshot.inventoryTransactions} />
                </div>
              )}

              {activeTab === 'fleet' && (
                <VehicleFleetPanel
                  vehicles={filteredVehicles}
                  loading={loading}
                  onResetSearch={handleClearSearch}
                />
              )}

              {activeTab === 'operations' && (
                <div className="space-y-5">
                  <RecentDeliveriesPanel
                    dispatches={filteredDispatches}
                    loading={loading}
                    isAdmin={isAdmin}
                    onDispatchUpdated={loadBackendData}
                    onResetSearch={handleClearSearch}
                  />
                  <AuditLogsPanel auditLogs={snapshot.auditLogs} />
                  <ActivityTimeline
                    logs={snapshot.agentLogs}
                    auditLogs={snapshot.auditLogs}
                  />
                </div>
              )}

              {activeTab === 'analytics' && (
                <AnalyticsPanels
                  regions={snapshot.regions}
                  resources={snapshot.resources}
                  vehicles={snapshot.vehicles}
                  dispatches={snapshot.dispatches}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  health={health}
                  healthLoading={loading}
                  healthError={apiError}
                  onRefreshHealth={loadBackendData}
                  snapshotCounts={{
                    incidents: snapshot.incidents.length,
                    regions: snapshot.regions.length,
                    depots: snapshot.depots.length,
                    resources: snapshot.resources.length,
                    vehicles: snapshot.vehicles.length,
                    routes: snapshot.routes.length,
                    dispatches: snapshot.dispatches.length,
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        <footer className="border-t border-[#EAECF0] bg-white px-4 py-3 text-[11px] text-[#667085] sm:px-6">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <span>
              ResQFlow AI &middot; Autonomous Emergency Response &amp; Supply Chain Logistics Platform
            </span>
            <span>
              Simulated Flood Baseline &middot; Simulated OSRM Vehicle Telemetry &middot; Human Approval Required
            </span>
          </div>
        </footer>
      </div>

      <LoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onLoginSuccess={(user) => {
          setAuthUser(user);
          setAuthNotice('');
        }}
      />
    </div>
  );
}
