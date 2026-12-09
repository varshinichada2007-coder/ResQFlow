import axios from 'axios';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

const TOKEN_STORAGE_KEY = 'resqflow_auth_token';

export function getStoredAuthToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAuthToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function clearStoredAuthToken() {
  setStoredAuthToken('');
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const isLoginRequest = error?.config?.url?.includes('/auth/login');
    if (status === 401 && !isLoginRequest && getStoredAuthToken()) {
      clearStoredAuthToken();
      window.dispatchEvent(new CustomEvent('resqflow:auth-expired'));
    }
    return Promise.reject(error);
  }
);

export async function loginUser(credentials) {
  const { data } = await apiClient.post('/auth/login', credentials);
  return data.data;
}

export async function fetchCurrentUser() {
  const { data } = await apiClient.get('/auth/me');
  return data.data;
}

export async function fetchHealthStatus() {
  const { data } = await apiClient.get('/health');
  return data;
}

export async function fetchIncidents() {
  const { data } = await apiClient.get('/incidents');
  return data.data || [];
}

export async function createIncident(payload) {
  const { data } = await apiClient.post('/incidents', payload);
  return data.data;
}

export async function fetchRegions() {
  const { data } = await apiClient.get('/regions');
  return data.data || [];
}

export async function fetchDepots() {
  const { data } = await apiClient.get('/depots');
  return data.data || [];
}

export async function fetchResources() {
  const { data } = await apiClient.get('/resources');
  return data.data || [];
}

export async function fetchVehicles() {
  const { data } = await apiClient.get('/vehicles');
  return data.data || [];
}

export async function fetchRoutes() {
  const { data } = await apiClient.get('/routes');
  return data.data || [];
}

export async function fetchDispatches() {
  const { data } = await apiClient.get('/dispatches');
  return data.data || [];
}

export async function fetchAgentLogs(params = {}) {
  const { data } = await apiClient.get('/agents/logs', { params });
  return data.data || [];
}

export async function fetchGeminiHealth() {
  const { data } = await apiClient.get('/services/gemini/health');
  return data.data;
}

export async function analyzeDisasterWithAi(payload) {
  const { data } = await apiClient.post('/services/gemini/analyze-disaster', payload);
  return data;
}

export async function fetchOsrmHealth() {
  const { data } = await apiClient.get('/services/osrm/health');
  return data.data;
}

export async function calculateOsrmRoute(payload) {
  const { data } = await apiClient.post('/services/osrm/route', payload);
  return data.data;
}

export async function calculateOsrmMatrix(payload) {
  const { data } = await apiClient.post('/services/osrm/matrix', payload);
  return data.data;
}

export async function runSwarmSimulation(incidentId) {
  const { data } = await apiClient.post(
    '/swarm/run',
    { incident_id: incidentId },
    { timeout: 60000 }
  );
  return data.data;
}

export async function fetchSwarmRuns(limit = 20) {
  const { data } = await apiClient.get('/swarm/runs', { params: { limit } });
  return data.data || [];
}

export async function fetchSwarmStatus(runId) {
  const { data } = await apiClient.get(`/swarm/status/${encodeURIComponent(runId)}`);
  return data.data;
}

export async function fetchSwarmLogs(runId) {
  const { data } = await apiClient.get(`/swarm/logs/${encodeURIComponent(runId)}`);
  return data.data || [];
}

export async function fetchSwarmResults(runId) {
  const { data } = await apiClient.get(`/swarm/results/${encodeURIComponent(runId)}`);
  return data.data;
}

export async function approveSwarmProposal(runId, payload) {
  const { data } = await apiClient.post(
    `/swarm/${encodeURIComponent(runId)}/approve`,
    payload
  );
  return data.data;
}

export async function rejectSwarmProposal(runId, payload) {
  const { data } = await apiClient.post(
    `/swarm/${encodeURIComponent(runId)}/reject`,
    payload
  );
  return data.data;
}

export async function departDispatch(dispatchId, payload = {}) {
  const { data } = await apiClient.post(`/dispatches/${dispatchId}/depart`, payload);
  return data.data;
}

export async function simulateDispatchStep(dispatchId, payload = { step_pct: 25 }) {
  const { data } = await apiClient.post(`/dispatches/${dispatchId}/simulate-step`, payload);
  return data.data;
}

export async function updateDispatchStatus(dispatchId, payload) {
  const { data } = await apiClient.patch(`/dispatches/${dispatchId}/status`, payload);
  return data.data;
}

export async function fetchInventoryTransactions(limit = 50) {
  const { data } = await apiClient.get('/inventory/transactions', { params: { limit } });
  return data.data || [];
}

export async function fetchAuditLogs(params = { limit: 50 }) {
  const { data } = await apiClient.get('/audit-logs', { params });
  return data.data || [];
}

export async function resetDemoScenario() {
  const { data } = await apiClient.post('/demo/reset');
  return data.data;
}

export async function fetchDashboardSnapshot() {
  const [
    incidents,
    regions,
    depots,
    resources,
    vehicles,
    routes,
    dispatches,
    agentLogs,
    swarmRuns,
    inventoryTransactions,
    auditLogs,
  ] = await Promise.all([
    fetchIncidents(),
    fetchRegions(),
    fetchDepots(),
    fetchResources(),
    fetchVehicles(),
    fetchRoutes(),
    fetchDispatches(),
    fetchAgentLogs({ limit: 50 }),
    fetchSwarmRuns(20),
    fetchInventoryTransactions(50),
    fetchAuditLogs({ limit: 50 }),
  ]);

  return {
    incidents,
    regions,
    depots,
    resources,
    vehicles,
    routes,
    dispatches,
    agentLogs,
    swarmRuns,
    inventoryTransactions,
    auditLogs,
  };
}
