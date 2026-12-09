import { z } from 'zod';
import { env } from '../config/env.js';

const coordinateSchema = z.object({
  latitude: z.coerce.number().finite().min(-90).max(90),
  longitude: z.coerce.number().finite().min(-180).max(180),
});

const osrmRouteResponseSchema = z.object({
  code: z.string(),
  routes: z
    .array(
      z.object({
        distance: z.number().nonnegative(),
        duration: z.number().nonnegative(),
        geometry: z
          .object({
            type: z.literal('LineString'),
            coordinates: z.array(z.tuple([z.number(), z.number()])).min(2),
          })
          .optional(),
      })
    )
    .optional()
    .default([]),
});

const osrmTableResponseSchema = z.object({
  code: z.string(),
  distances: z.array(z.array(z.number().nullable())).optional(),
  durations: z.array(z.array(z.number().nullable())).optional(),
});

export const ROAD_SAFETY_DISCLAIMER =
  'Estimated road-network path via OSRM. Does not verify flood clearance, road closures, or bridge structural safety.';

/**
 * Normalizes { latitude, longitude } or { lat, lng } and validates bounds.
 */
export function normalizeCoordinate(point, label = 'coordinate') {
  if (!point || typeof point !== 'object') {
    const err = new Error(`Invalid ${label}: expected { latitude, longitude }`);
    err.statusCode = 400;
    throw err;
  }

  const normalized = {
    latitude: point.latitude ?? point.lat,
    longitude: point.longitude ?? point.lng,
  };

  const parsed = coordinateSchema.safeParse(normalized);
  if (!parsed.success) {
    const err = new Error(`Invalid ${label} coordinates`);
    err.statusCode = 400;
    err.details = parsed.error.flatten();
    throw err;
  }

  return parsed.data;
}

function toLeafletCoords(geoJsonLineString) {
  if (!geoJsonLineString?.coordinates) return [];
  return geoJsonLineString.coordinates.map(([lng, lat]) => [lat, lng]);
}

async function fetchOsrmJson(pathWithQuery, options = {}) {
  const baseUrl = (options.baseUrl || env.OSRM_BASE_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs || env.OSRM_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl || fetch;
  const url = `${baseUrl}${pathWithQuery}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const startedAt = Date.now();
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      let bodyText = '';
      try {
        bodyText = await response.text();
      } catch {
        bodyText = '';
      }
      if (response.status === 400 && bodyText.includes('NoRoute')) {
        const err = new Error('No drivable route available between the specified coordinates');
        err.statusCode = 422;
        throw err;
      }
      const err = new Error(`OSRM upstream returned HTTP ${response.status}`);
      err.statusCode = response.status === 400 ? 400 : 502;
      throw err;
    }

    let json;
    try {
      json = await response.json();
    } catch {
      const err = new Error('OSRM returned invalid JSON payload');
      err.statusCode = 502;
      throw err;
    }

    return {
      json,
      latencyMs: Date.now() - startedAt,
      baseUrl,
    };
  } catch (error) {
    if (error.name === 'AbortError') {
      const err = new Error(`OSRM request timed out after ${timeoutMs}ms`);
      err.statusCode = 504;
      throw err;
    }
    if (error.statusCode) {
      throw error;
    }
    const err = new Error(`OSRM network error: ${error.message}`);
    err.statusCode = 503;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calculates a full drivable route with GeoJSON geometry via OSRM Route API.
 */
export async function getRoute(originInput, destinationInput, options = {}) {
  if (env.ROUTING_PROVIDER !== 'osrm' && !options.baseUrl) {
    const err = new Error(`Unsupported routing provider: ${env.ROUTING_PROVIDER}`);
    err.statusCode = 501;
    throw err;
  }

  const origin = normalizeCoordinate(originInput, 'origin');
  const destination = normalizeCoordinate(destinationInput, 'destination');

  const coordStr = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
  const path = `/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=false`;

  const { json, latencyMs, baseUrl } = await fetchOsrmJson(path, options);
  const parsed = osrmRouteResponseSchema.safeParse(json);

  if (!parsed.success) {
    const err = new Error('Malformed OSRM route response');
    err.statusCode = 502;
    err.details = parsed.error.flatten();
    throw err;
  }

  if (parsed.data.code !== 'Ok' || parsed.data.routes.length === 0) {
    const err = new Error(
      `No route available (OSRM code: ${parsed.data.code || 'Unknown'})`
    );
    err.statusCode = 422;
    throw err;
  }

  const primary = parsed.data.routes[0];
  const distanceKm = Number((primary.distance / 1000).toFixed(2));
  const durationMinutes = Number((primary.duration / 60).toFixed(1));
  const routeGeometry = primary.geometry || {
    type: 'LineString',
    coordinates: [
      [origin.longitude, origin.latitude],
      [destination.longitude, destination.latitude],
    ],
  };

  return {
    provider: env.ROUTING_PROVIDER,
    base_url: baseUrl,
    distance_km: distanceKm,
    duration_minutes: durationMinutes,
    route_geometry: routeGeometry,
    leaflet_coordinates: toLeafletCoords(routeGeometry),
    coordinates: {
      origin,
      destination,
    },
    routing_status: 'Planned',
    latency_ms: latencyMs,
    disclaimer: ROAD_SAFETY_DISCLAIMER,
  };
}

/**
 * Returns only distance (km), duration (minutes), coordinates, and routing status.
 */
export async function getDistanceAndDuration(originInput, destinationInput, options = {}) {
  const origin = normalizeCoordinate(originInput, 'origin');
  const destination = normalizeCoordinate(destinationInput, 'destination');

  const coordStr = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
  const path = `/route/v1/driving/${coordStr}?overview=false`;

  const { json, latencyMs } = await fetchOsrmJson(path, options);
  const parsed = osrmRouteResponseSchema.safeParse(json);

  if (!parsed.success) {
    const err = new Error('Malformed OSRM distance/duration response');
    err.statusCode = 502;
    throw err;
  }

  if (parsed.data.code !== 'Ok' || parsed.data.routes.length === 0) {
    const err = new Error(`No route available (OSRM code: ${parsed.data.code})`);
    err.statusCode = 422;
    throw err;
  }

  const primary = parsed.data.routes[0];
  return {
    provider: env.ROUTING_PROVIDER,
    distance_km: Number((primary.distance / 1000).toFixed(2)),
    duration_minutes: Number((primary.duration / 60).toFixed(1)),
    coordinates: { origin, destination },
    routing_status: 'Planned',
    latency_ms: latencyMs,
    disclaimer: ROAD_SAFETY_DISCLAIMER,
  };
}

/**
 * Returns GeoJSON LineString geometry and Leaflet-ready [lat, lng] coordinates.
 */
export async function getRouteGeometry(originInput, destinationInput, options = {}) {
  const route = await getRoute(originInput, destinationInput, options);
  return {
    provider: route.provider,
    route_geometry: route.route_geometry,
    leaflet_coordinates: route.leaflet_coordinates,
    coordinates: route.coordinates,
    routing_status: route.routing_status,
  };
}

/**
 * Computes an N x N distance (km) and duration (minutes) matrix via OSRM Table API.
 */
export async function getRouteMatrix(locationsInput, options = {}) {
  if (!Array.isArray(locationsInput) || locationsInput.length < 2) {
    const err = new Error('Route matrix requires at least 2 locations');
    err.statusCode = 400;
    throw err;
  }
  if (locationsInput.length > 25) {
    const err = new Error('Route matrix supports at most 25 locations per request');
    err.statusCode = 400;
    throw err;
  }

  const locations = locationsInput.map((loc, idx) =>
    normalizeCoordinate(loc, `location[${idx}]`)
  );
  const coordStr = locations.map((c) => `${c.longitude},${c.latitude}`).join(';');
  const path = `/table/v1/driving/${coordStr}?annotations=distance,duration`;

  const { json, latencyMs } = await fetchOsrmJson(path, options);
  const parsed = osrmTableResponseSchema.safeParse(json);

  if (!parsed.success) {
    const err = new Error('Malformed OSRM matrix response');
    err.statusCode = 502;
    throw err;
  }

  if (parsed.data.code !== 'Ok' || !parsed.data.distances || !parsed.data.durations) {
    const err = new Error(`OSRM matrix unavailable (code: ${parsed.data.code})`);
    err.statusCode = 422;
    throw err;
  }

  const distancesKm = parsed.data.distances.map((row) =>
    row.map((meters) => (meters === null ? null : Number((meters / 1000).toFixed(2))))
  );
  const durationsMinutes = parsed.data.durations.map((row) =>
    row.map((seconds) => (seconds === null ? null : Number((seconds / 60).toFixed(1))))
  );

  return {
    provider: env.ROUTING_PROVIDER,
    locations,
    distances_km: distancesKm,
    durations_minutes: durationsMinutes,
    routing_status: 'Computed',
    latency_ms: latencyMs,
    disclaimer: ROAD_SAFETY_DISCLAIMER,
  };
}

/**
 * Checks connectivity to the configured OSRM routing server.
 */
export async function checkOsrmHealth(options = {}) {
  const baseUrl = (options.baseUrl || env.OSRM_BASE_URL).replace(/\/+$/, '');
  const startedAt = Date.now();

  try {
    // Lightweight Central Depot -> Region A probe
    const probe = await getDistanceAndDuration(
      { latitude: 28.6167, longitude: 77.2425 },
      { latitude: 28.6519, longitude: 77.2412 },
      { ...options, timeoutMs: options.timeoutMs || 6000 }
    );

    return {
      configured: true,
      connected: true,
      provider: env.ROUTING_PROVIDER,
      baseUrl,
      status: 'healthy',
      latencyMs: probe.latency_ms,
      sampleProbe: {
        distanceKm: probe.distance_km,
        durationMinutes: probe.duration_minutes,
      },
      message: 'OSRM routing engine reachable',
    };
  } catch (error) {
    return {
      configured: Boolean(baseUrl),
      connected: false,
      provider: env.ROUTING_PROVIDER,
      baseUrl,
      status: 'unavailable',
      latencyMs: Date.now() - startedAt,
      message: error.message || 'OSRM service unreachable',
    };
  }
}
