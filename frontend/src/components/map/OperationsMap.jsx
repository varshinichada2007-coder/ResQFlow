import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from 'react-leaflet';
import {
  AlertOctagon,
  Compass,
  Layers,
  MapPin,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  Route,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { calculateOsrmRoute } from '../../api/client.js';
import { PanelCard, SectionHeader, StatusBadge } from '../common/MotionPrimitives.jsx';

const DEFAULT_CENTER = [28.595, 77.245];
const DEFAULT_ZOOM = 11;

function createSubtleMarkerIcon({ color, shape = 'circle' }) {
  const radius = shape === 'square' ? '4px' : '9999px';
  return L.divIcon({
    className: 'resq-saas-marker',
    html: `<div style="width:14px;height:14px;border-radius:${radius};background:${color};border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(16,24,40,0.35);"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    popupAnchor: [0, -8],
  });
}

function MapController({ focusCoords }) {
  const map = useMap();

  useEffect(() => {
    if (focusCoords && focusCoords.length === 2) {
      map.flyTo(focusCoords, 12, { duration: 0.6 });
    }
  }, [focusCoords, map]);

  return null;
}

function CustomZoomControls({ onReset }) {
  const map = useMap();

  return (
    <div className="leaflet-top leaflet-right !top-3 !right-3 z-[400] flex flex-col overflow-hidden rounded-lg border border-[#EAECF0] bg-white shadow-sm">
      <button
        type="button"
        onClick={() => map.zoomIn()}
        title="Zoom in"
        className="flex h-8 w-8 items-center justify-center border-b border-[#EAECF0] text-[#344054] transition hover:bg-[#F9FAFB] hover:text-[#101828]"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => map.zoomOut()}
        title="Zoom out"
        className="flex h-8 w-8 items-center justify-center border-b border-[#EAECF0] text-[#344054] transition hover:bg-[#F9FAFB] hover:text-[#101828]"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          map.flyTo(DEFAULT_CENTER, DEFAULT_ZOOM, { duration: 0.5 });
          onReset?.();
        }}
        title="Reset view"
        className="flex h-8 w-8 items-center justify-center text-[#4F46E5] transition hover:bg-[#EEF2FF]"
      >
        <Compass className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function getSeverityFromRegion(region) {
  if (region?.incident_severity) return region.incident_severity;
  if ((region?.urgency_score || 0) >= 90) return 'Critical';
  if ((region?.urgency_score || 0) >= 75) return 'High';
  return 'Moderate';
}

function extractLeafletPath(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  }
  if (Array.isArray(geometry)) {
    return geometry;
  }
  return [];
}

export default function OperationsMap({
  regions = [],
  depots = [],
  vehicles = [],
  dispatches = [],
  routes = [],
  selectedRegion,
  onSelectRegion,
  onRouteCalculated,
  expanded = false,
  loading = false,
}) {
  const [layers, setLayers] = useState({
    regions: true,
    depots: true,
    vehicles: true,
    dispatches: true,
    routes: true,
  });
  const [focusCoords, setFocusCoords] = useState(null);
  const [selectedDepotId, setSelectedDepotId] = useState('');
  const [routeCalcLoading, setRouteCalcLoading] = useState(false);
  const [routeCalcError, setRouteCalcError] = useState('');

  useEffect(() => {
    if (!selectedDepotId && depots.length > 0) {
      setSelectedDepotId(String(depots[0].id));
    }
  }, [depots, selectedDepotId]);

  const icons = useMemo(
    () => ({
      region: createSubtleMarkerIcon({ color: '#F04438', shape: 'circle' }),
      depot: createSubtleMarkerIcon({ color: '#4F46E5', shape: 'square' }),
      vehicle: createSubtleMarkerIcon({ color: '#12B76A', shape: 'circle' }),
      dispatch: createSubtleMarkerIcon({ color: '#F79009', shape: 'circle' }),
    }),
    []
  );

  const activeRegion = selectedRegion || regions[0] || null;
  const activeSeverity = getSeverityFromRegion(activeRegion);
  const regionRoutes = routes.filter((r) => r.region_id === activeRegion?.id);
  const assignedRoute =
    regionRoutes.find((r) => String(r.depot_id) === String(selectedDepotId)) ||
    regionRoutes[0] ||
    null;

  async function handleCalculateRoute() {
    if (!activeRegion || !selectedDepotId) return;
    setRouteCalcLoading(true);
    setRouteCalcError('');
    try {
      await calculateOsrmRoute({
        depot_id: Number(selectedDepotId),
        region_id: Number(activeRegion.id),
        save_to_db: true,
      });
      await onRouteCalculated?.();
    } catch (err) {
      setRouteCalcError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to calculate OSRM route'
      );
    } finally {
      setRouteCalcLoading(false);
    }
  }

  const regionById = useMemo(() => {
    const map = new Map();
    for (const r of regions) map.set(r.id, r);
    return map;
  }, [regions]);

  const activeDispatchesWithCoords = useMemo(
    () =>
      dispatches
        .filter((d) => ['Pending', 'Approved', 'In Transit'].includes(d.status))
        .map((d) => {
          const target = regionById.get(d.region_id);
          if (!target) return null;
          return {
            ...d,
            latitude: target.latitude + 0.004,
            longitude: target.longitude + 0.004,
          };
        })
        .filter(Boolean),
    [dispatches, regionById]
  );

  function toggleLayer(key) {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <PanelCard>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <SectionHeader
          icon={MapPin}
          title="Live Operations Map"
          subtitle="OpenStreetMap view of affected regions, supply depots, vehicle fleet, and delivery routes"
        />

        {/* Layer Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 hidden items-center gap-1 text-xs font-medium text-[#667085] sm:inline-flex">
            <Layers className="h-3.5 w-3.5" />
            Layers:
          </span>
          {[
            { key: 'regions', label: 'Regions', dot: 'bg-[#F04438]' },
            { key: 'depots', label: 'Depots', dot: 'bg-[#4F46E5]' },
            { key: 'vehicles', label: 'Vehicles', dot: 'bg-[#12B76A]' },
            { key: 'dispatches', label: 'Deliveries', dot: 'bg-[#F79009]' },
            { key: 'routes', label: 'Routes', dot: 'bg-[#6366F1]' },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleLayer(item.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                layers[item.key]
                  ? 'border-[#D0D5DD] bg-white text-[#101828] shadow-2xs'
                  : 'border-[#EAECF0] bg-[#F9FAFB] text-[#98A2B3] hover:text-[#667085]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${item.dot} ${
                  layers[item.key] ? 'opacity-100' : 'opacity-35'
                }`}
              />
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Map Canvas (isolated stacking context so Leaflet panes stay below headers & modals) */}
        <div
          className={`relative z-0 isolate overflow-hidden rounded-xl border border-[#EAECF0] lg:col-span-8 ${
            expanded ? 'h-[520px]' : 'h-[400px]'
          }`}
        >
          {loading ? (
            <div className="flex h-full w-full animate-pulse items-center justify-center bg-[#F9FAFB] text-xs text-[#667085]">
              Loading geospatial data...
            </div>
          ) : (
            <MapContainer
              center={DEFAULT_CENTER}
              zoom={DEFAULT_ZOOM}
              zoomControl={false}
              scrollWheelZoom={true}
              className="h-full w-full"
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <MapController focusCoords={focusCoords} />
              <CustomZoomControls onReset={() => setFocusCoords(null)} />

              {/* Delivery Routes */}
              {layers.routes &&
                routes.map((route) => {
                  const path = extractLeafletPath(route.route_geometry);
                  if (path.length < 2) return null;
                  const isActiveRoute = route.route_status === 'Active';
                  return (
                    <Polyline
                      key={route.id}
                      positions={path}
                      pathOptions={{
                        color:
                          route.route_status === 'Blocked'
                            ? '#F04438'
                            : isActiveRoute
                            ? '#12B76A'
                            : '#4F46E5',
                        weight:
                          isActiveRoute || activeRegion?.id === route.region_id ? 4.5 : 3,
                        opacity: isActiveRoute ? 0.92 : 0.72,
                        dashArray: route.route_status === 'Blocked' ? '6 5' : undefined,
                      }}
                    >
                      <Popup>
                        <div className="min-w-[180px] space-y-1 text-xs">
                          <p className="font-semibold text-[#101828]">
                            {route.depot_name} → {route.region_name}
                          </p>
                          <p className="text-[#344054]">Status: {route.route_status}</p>
                          <p className="text-[#667085]">
                            {route.distance_km} km &middot; {route.duration_minutes} mins
                          </p>
                        </div>
                      </Popup>
                    </Polyline>
                  );
                })}

              {/* Affected Regions */}
              {layers.regions &&
                regions.map((region) => {
                  const sev = getSeverityFromRegion(region);
                  return (
                    <Marker
                      key={`region-${region.id}`}
                      position={[region.latitude, region.longitude]}
                      icon={icons.region}
                      eventHandlers={{
                        click: () => {
                          onSelectRegion?.(region);
                          setFocusCoords([region.latitude, region.longitude]);
                        },
                      }}
                    >
                      <Popup>
                        <div className="min-w-[190px] space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#101828]">
                              {region.region_name}
                            </span>
                            <StatusBadge label={sev} tone={sev} />
                          </div>
                          <p className="text-[#667085]">{region.disaster_type || 'Incident'}</p>
                          <p className="text-[#344054]">
                            Affected: {(region.affected_population || 0).toLocaleString()} &middot;
                            Urgency {region.urgency_score}/100
                          </p>
                        </div>
                      </Popup>
                    </Marker>
                  );
                })}

              {/* Supply Depots */}
              {layers.depots &&
                depots.map((depot) => (
                  <Marker
                    key={`depot-${depot.id}`}
                    position={[depot.latitude, depot.longitude]}
                    icon={icons.depot}
                  >
                    <Popup>
                      <div className="min-w-[180px] space-y-1 text-xs">
                        <p className="font-semibold text-[#4F46E5]">{depot.depot_name}</p>
                        <p className="text-[#344054]">{depot.address}</p>
                        <p className="text-[#667085]">
                          {depot.status} &middot; {(depot.total_units || 0).toLocaleString()} units
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                ))}

              {/* Vehicles */}
              {layers.vehicles &&
                vehicles.map((veh) => (
                  <Marker
                    key={`veh-${veh.id}`}
                    position={[veh.current_latitude, veh.current_longitude]}
                    icon={icons.vehicle}
                  >
                    <Popup>
                      <div className="min-w-[180px] space-y-1 text-xs">
                        <p className="font-semibold text-[#027A48]">{veh.vehicle_name}</p>
                        <p className="text-[#344054]">{veh.vehicle_type}</p>
                        <p className="text-[#667085]">
                          {veh.status} &middot; {veh.capacity_kg.toLocaleString()} kg
                        </p>
                        <p className="text-[10px] font-medium text-[#4F46E5]">
                          {veh.telemetry_mode === 'SIMULATED_OSRM'
                            ? 'Simulated OSRM Position (No Live GPS)'
                            : 'Static Base Coordinates'}
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                ))}

              {/* Active Deliveries */}
              {layers.dispatches &&
                activeDispatchesWithCoords.map((disp) => (
                  <Marker
                    key={`disp-${disp.id}`}
                    position={[disp.latitude, disp.longitude]}
                    icon={icons.dispatch}
                  >
                    <Popup>
                      <div className="min-w-[190px] space-y-1 text-xs">
                        <p className="font-semibold text-[#B54708]">
                          DSP-{disp.id} &middot; {disp.vehicle_name}
                        </p>
                        <p className="text-[#101828]">
                          {disp.resource_type} ({disp.quantity})
                        </p>
                        <p className="text-[#667085]">
                          {disp.region_name} &middot; {disp.status} (
                          {disp.route_progress_pct ?? 0}%)
                        </p>
                        {disp.status === 'In Transit' && (
                          <p className="text-[10px] font-medium text-[#4F46E5]">
                            Simulated OSRM Progress
                          </p>
                        )}
                      </div>
                    </Popup>
                  </Marker>
                ))}
            </MapContainer>
          )}

          {/* Clean Light Legend */}
          <div className="pointer-events-auto absolute bottom-3 left-3 z-[400] rounded-lg border border-[#EAECF0] bg-white/95 px-3 py-2 text-[11px] shadow-sm">
            <p className="mb-1 font-semibold text-[#101828]">Legend</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[#344054]">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F04438]" />
                Affected Region
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[#4F46E5]" />
                Supply Depot
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#12B76A]" />
                Fleet Vehicle
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F79009]" />
                Active Delivery
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 rounded bg-[#4F46E5]" />
                Planned Route
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 rounded bg-[#12B76A]" />
                Active Route
              </span>
            </div>
          </div>
        </div>

        {/* Selected Region Details Card */}
        <div className="flex flex-col justify-between rounded-xl border border-[#EAECF0] bg-[#F9FAFB] p-4 lg:col-span-4">
          {activeRegion ? (
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2 border-b border-[#EAECF0] pb-3">
                <div>
                  <span className="text-[11px] font-medium text-[#4F46E5]">
                    Region #{activeRegion.id} &middot; {activeRegion.status}
                  </span>
                  <h3 className="mt-0.5 text-sm font-semibold text-[#101828]">
                    {activeRegion.region_name}
                  </h3>
                  <p className="text-xs text-[#667085]">
                    {activeRegion.incident_title || activeRegion.disaster_type}
                  </p>
                </div>
                <StatusBadge label={activeSeverity} tone={activeSeverity} dot />
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium text-[#667085]">
                  Select Region
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {regions.map((reg) => (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => {
                        onSelectRegion?.(reg);
                        setFocusCoords([reg.latitude, reg.longitude]);
                      }}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                        activeRegion.id === reg.id
                          ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#3538CD]'
                          : 'border-[#EAECF0] bg-white text-[#667085] hover:border-[#D0D5DD] hover:text-[#101828]'
                      }`}
                    >
                      REG-{reg.id}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-[#EAECF0] bg-white p-2.5">
                  <span className="flex items-center gap-1 text-[11px] text-[#667085]">
                    <Users className="h-3.5 w-3.5 text-[#F79009]" />
                    Affected Pop.
                  </span>
                  <p className="mt-1 text-sm font-semibold tabular-nums text-[#101828]">
                    {(activeRegion.affected_population || 0).toLocaleString()}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EAECF0] bg-white p-2.5">
                  <span className="flex items-center gap-1 text-[11px] text-[#667085]">
                    <AlertOctagon className="h-3.5 w-3.5 text-[#F04438]" />
                    Urgency / Vuln.
                  </span>
                  <p className="mt-1 text-sm font-semibold tabular-nums text-[#101828]">
                    {activeRegion.urgency_score} / {activeRegion.vulnerability_score}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium text-[#667085]">
                  Required Supplies
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(activeRegion.required_supplies || []).map((item, idx) => {
                    const label =
                      typeof item === 'string'
                        ? item
                        : `${item.resource_type}: ${item.quantity.toLocaleString()} ${item.unit}`;
                    return (
                      <span
                        key={`${label}-${idx}`}
                        className="rounded-md border border-[#EAECF0] bg-white px-2 py-1 text-[11px] font-medium text-[#344054]"
                      >
                        {label}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5 rounded-lg border border-[#EAECF0] bg-white p-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1.5 font-medium text-[#344054]">
                    <Route className="h-3.5 w-3.5 text-[#4F46E5]" />
                    OSRM Route Calculation
                  </span>
                  <span className="font-mono text-[#667085]">
                    {assignedRoute
                      ? `${assignedRoute.distance_km} km · ${assignedRoute.duration_minutes}m`
                      : 'Not computed'}
                  </span>
                </div>

                {depots.length > 0 && (
                  <div className="flex gap-1.5">
                    <select
                      value={selectedDepotId}
                      onChange={(e) => setSelectedDepotId(e.target.value)}
                      className="min-w-0 flex-1 rounded-md border border-[#D0D5DD] bg-[#F9FAFB] px-2 py-1 text-[11px] text-[#101828] focus:border-[#4F46E5] focus:outline-none"
                    >
                      {depots.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.depot_name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleCalculateRoute}
                      disabled={routeCalcLoading || !selectedDepotId}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#4F46E5] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${routeCalcLoading ? 'animate-spin' : ''}`}
                      />
                      {routeCalcLoading ? 'Routing...' : 'Calculate'}
                    </button>
                  </div>
                )}

                {routeCalcError && (
                  <p className="rounded border border-[#FECDCA] bg-[#FEF3F2] px-2 py-1 text-[11px] text-[#B42318]">
                    {routeCalcError}
                  </p>
                )}

                {assignedRoute ? (
                  <div className="space-y-1 text-[11px]">
                    <p className="font-medium text-[#4F46E5]">
                      {assignedRoute.depot_name} → {assignedRoute.region_name}
                    </p>
                    <p className="text-[#344054]">
                      Distance: <strong>{assignedRoute.distance_km} km</strong> &middot; Est.
                      Duration: <strong>{assignedRoute.duration_minutes} mins</strong>
                    </p>
                    <p className="text-[10px] text-[#667085]">
                      Estimated OSRM road path; does not confirm flood clearance or road closures.
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#667085]">
                    Select a depot and calculate an estimated OSRM road route to this region.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-[#667085]">
              Select a region marker to inspect details.
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2 border-t border-[#EAECF0] pt-3">
            <button
              type="button"
              disabled={!activeRegion}
              onClick={() =>
                activeRegion && setFocusCoords([activeRegion.latitude, activeRegion.longitude])
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] shadow-2xs transition hover:bg-[#F9FAFB] disabled:opacity-40"
            >
              <Navigation className="h-3.5 w-3.5 text-[#4F46E5]" />
              Focus Region
            </button>
            <button
              type="button"
              disabled
              title="Autonomous dispatch execution activates in Phase 4"
              className="inline-flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-[#EAECF0] bg-[#F2F4F7] px-3 py-1.5 text-xs font-medium text-[#98A2B3]"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Dispatch (Phase 4)
            </button>
          </div>
        </div>
      </div>
    </PanelCard>
  );
}
