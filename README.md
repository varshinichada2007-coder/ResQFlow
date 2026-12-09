# ResQFlow AI

**Autonomous Emergency Response & Supply Chain Logistics Swarm**

ResQFlow AI is an enterprise-grade, human-in-the-loop disaster intelligence and relief logistics platform. It coordinates six specialized AI and deterministic agents—backed by Google Gemini, OSRM road-network routing, and transactional SQLite inventory management—to transform disaster reports into safety-validated dispatch proposals awaiting administrator authorization.

---

## Problem Statement & Proposed Solution

### Problem
During rapid-onset emergencies (such as monsoon flash floods), relief coordinators face fragmented information: unstructured incident reports, scattered warehouse stock, competing regional priorities, uncertain road travel times, and the risk of over-allocating vehicles or depleting critical supplies without auditability.

### Proposed Solution
ResQFlow AI separates **AI-assisted planning** from **human-authorized execution**:
1. A **6-Agent Swarm Orchestrator** analyzes incidents (Gemini AI), audits real SQLite depot stock, ranks regions deterministically, computes real road routes via OSRM, assigns available fleet capacity, and validates every rule independently.
2. Output is generated strictly as a **Dispatch Proposal** (`proposal_only: true`, zero stock deducted).
3. An authenticated **Administrator** reviews the proposal and safety validation report, approves or rejects it, and manages the live dispatch lifecycle (`Approved → In Transit → Delivered / Cancelled`) with atomic SQLite transactions and full audit logging.

---

## System Architecture

```mermaid
flowchart LR
    UI["React + Vite SaaS Dashboard"] -->|"REST + Bearer Auth"| API["Express.js API Gateway"]
    API -->|"Auth & RBAC"| AUTH["authService (scrypt + HMAC)"]
    API -->|"Run Swarm"| ORCH["Central Swarm Orchestrator"]
    ORCH --> A1["1. Disaster Monitoring Agent"]
    ORCH --> A2["2. Resource Management Agent"]
    ORCH --> A3["3. Priority Decision Agent"]
    ORCH --> A4["4. Route Optimisation Agent"]
    ORCH --> A5["5. Logistics Coordination Agent"]
    ORCH --> A6["6. Safety & Validation Agent"]
    A1 -->|"Structured JSON + Zod"| GEM["Google Gemini API"]
    A4 -->|"GeoJSON Routes & Matrix"| OSRM["OSRM Routing Engine"]
    API -->|"BEGIN IMMEDIATE Tx"| EXEC["Dispatch Execution & Lifecycle"]
    ORCH --> DB[("SQLite (WAL + FK=ON)")]
    EXEC --> DB
```

---

## Six Specialized AI Agents

| # | Agent | Engine / Method | Responsibility |
|---|---|---|---|
| **01** | **Disaster Monitoring Agent** | `@google/genai` + Zod | Reads incident & regional data and prompts Gemini for structured disaster type, severity, urgency, supply estimates, and confidence (`is_ai_estimate: true`). Never overwrites verified records. |
| **02** | **Resource Management Agent** | SQLite Queries | Audits operational depots and available stock, recommends depot allocations without exceeding inventory, and flags shortages. |
| **03** | **Priority Decision Agent** | Deterministic Scoring | Ranks affected regions using weighted urgency (`40%`), normalized population (`25%`), vulnerability (`20%`), and verified severity (`15%`) with transparent explanations. |
| **04** | **Route Optimisation Agent** | OSRM Route API + SQLite | Calculates depot-to-region road distances, durations, and GeoJSON `LineString` geometry, upserting routes without duplicating `(depot_id, region_id)` pairs. |
| **05** | **Logistics Coordination Agent** | Deterministic Solver | Combines priority ranks, depot stock, OSRM routes, and strictly `Available` vehicle `capacity_kg` into a non-binding dispatch proposal + `unfulfilled_needs`. |
| **06** | **Safety & Validation Agent** | Independent Auditor | Verifies incident-region links, positive integers, cumulative stock, vehicle availability/capacity, duplicate conflicts, and valid non-blocked routes before marking `ready_for_human_approval`. |

---

## Technology Stack

- **Frontend:** React 19, Vite 6, JavaScript (JSX), Tailwind CSS v4, Lucide React, Framer Motion, React Leaflet + OpenStreetMap, Recharts, Axios
- **Backend:** Node.js (v24), Express 5, Zod, Helmet, Morgan, CORS, dotenv
- **Database:** SQLite (`better-sqlite3` with `WAL` mode, `PRAGMA foreign_keys = ON`, `BEGIN IMMEDIATE` transactions, and `node:sqlite` fallback)
- **External Services:** Google Gemini API (`@google/genai`, configurable model e.g. `gemini-3.5-flash-lite`), OSRM Routing API (`https://router.project-osrm.org`)

---

## Database Architecture

Core tables in [schema.sql](backend/src/db/schema.sql):
- `incidents` & `affected_regions` (FK `incident_id`, JSON `required_supplies`)
- `depots` & `resources` (FK `depot_id`, `UNIQUE(depot_id, resource_type)`, `CHECK (quantity_available >= 0)`)
- `vehicles` (`capacity_kg > 0`, `status`, `telemetry_mode`)
- `routes` (GeoJSON `LineString` `route_geometry`, `distance_km`, `duration_minutes`, `route_status`)
- `swarm_runs` & `agent_logs` (run tracking, `approval_status`, `reviewed_by`, execution timing & traces)
- `dispatches` (`Approved → In Transit → Delivered / Cancelled`, partial unique index preventing duplicate active allocations)
- `inventory_transactions` (immutable stock deduction/reversal ledger)
- `audit_logs` (administrator approvals, rejections, departures, deliveries, cancellations, demo resets)
- `users` (`scryptSync` salted password hashes and RBAC roles `admin | operator | viewer`)

---

## REST API Documentation

### Core, Auth & Operations
- `GET /api/health` — Server, SQLite, and foreign-key diagnostics
- `POST /api/auth/login` — Authenticate and receive HMAC-SHA256 Bearer token
- `GET /api/auth/me` — Verify Bearer token and return current user profile
- `GET /api/incidents`, `POST /api/incidents` — List or create incidents (with optional nested regions)
- `GET /api/regions`, `GET /api/depots`, `GET /api/resources`, `GET /api/vehicles`, `GET /api/routes`, `GET /api/dispatches`
- `GET /api/agents/logs`, `GET /api/inventory/transactions`, `GET /api/audit-logs`

### External Services
- `GET /api/services/gemini/health` — Gemini configuration & live connectivity check
- `POST /api/services/gemini/analyze-disaster` — Standalone Zod-validated AI disaster analysis preview
- `GET /api/services/osrm/health` — OSRM reachability check
- `POST /api/services/osrm/route`, `POST /api/services/osrm/matrix` — Calculate & persist OSRM routes or N×N matrices

### Swarm Orchestration & Human Approval
- `POST /api/swarm/run` — Execute all 6 agents for `{ incident_id }`
- `GET /api/swarm/runs`, `GET /api/swarm/status/:runId`, `GET /api/swarm/logs/:runId`, `GET /api/swarm/results/:runId`
- `POST /api/swarm/:runId/approve` *(Admin)* — Confirm & execute proposal atomically (`Approved` dispatches + stock deduction)
- `POST /api/swarm/:runId/reject` *(Admin)* — Reject proposal with required reason
- `POST /api/dispatches/:id/depart` *(Admin)* — Separate vehicle departure (`Approved → In Transit`)
- `POST /api/dispatches/:id/simulate-step` *(Admin)* — Advance **simulated** OSRM polyline movement (`SIMULATED_OSRM`)
- `PATCH /api/dispatches/:id/status` *(Admin)* — Transition to `Delivered` or `Cancelled` (with stock reversal & vehicle release)
- `POST /api/demo/reset` *(Admin, non-production only)* — Reset database to clean simulated flood baseline

---

## Installation & Running Locally

### 1. Backend Setup
```powershell
cd backend
npm install
Copy-Item .env.example .env
# Add your GEMINI_API_KEY in backend/.env
npm run seed
npm run dev
```
Backend runs on `http://localhost:5000`.

### 2. Frontend Setup
```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```
Frontend runs on `http://localhost:5173`.

### 3. Production Deployment Notes
1. Set `NODE_ENV=production` in `backend/.env`.
2. Set `AUTH_SECRET` to a random string of **at least 32 characters** (server startup rejects the dev fallback in production).
3. Set `ADMIN_BOOTSTRAP_USERNAME` and `ADMIN_BOOTSTRAP_PASSWORD` on first boot (default demo accounts are **automatically disabled** in production).
4. Set `CORS_ORIGIN` to your deployed frontend origin(s) (comma-separated).
5. Mount persistent storage for `DB_PATH` (e.g., `/var/data/resqflow.db`), run `npm start` in `backend/`, and serve `frontend/dist/` (`npm run build`).

---

## Reproducible Demo Workflow

1. **Reset Baseline (optional):** Run `npm run demo:reset` in `backend/` (or click **Reset Demo** as signed-in `admin`). This restores the simulated **Yamuna Monsoon Flash Flood** (`1` incident, `3` regions totaling `2,100` affected residents, `3` depots, `12` resource stocks, `4` vehicles).
2. **Sign In:** Click **Sign In** in the top header (`admin` / `ResQAdmin!2026` in dev mode, or `viewer` / `ResQViewer!2026` to verify read-only RBAC).
3. **Run Swarm:** Click **Start Simulation** to execute all 6 agents sequentially via Gemini + OSRM and generate a safety-validated dispatch proposal (without deducting stock).
4. **Human Approval:** Inspect priority scores, OSRM corridors, and Safety Validation (`30` checks passed), then click **Approve & Execute** (or **Reject** with a reason). Stock deducts atomically and dispatches enter `Approved` status.
5. **Dispatch Lifecycle & Simulated Tracking:** In **Relief Operations** (or Overview), click **Start Departure** (`Approved → In Transit`), click **Sim +25%** to advance simulated vehicle coordinates along the OSRM polyline on the Leaflet map, and click **Mark Delivered** (or **Cancel** to test stock restoration) to release vehicles back to `Available`.
6. **Audit & Ledger Review:** Inspect `Inventory Transaction Ledger`, `Administrator Audit Trail`, and `Activity & Audit Timeline`.

---

## Known Limitations

- **Simulated Vehicle Telemetry:** Real hardware GPS is not connected; in-transit vehicle positions are simulated by interpolating coordinates along OSRM GeoJSON polylines (`SIMULATED_OSRM`) and explicitly labeled as simulated.
- **Estimated Road Paths:** OSRM computes standard road-network paths and does not ingest live municipal road-closure or flood-depth sensors; operators must verify physical road passability before approving dispatches.
- **Single-Trip Dispatch Modeling:** The Logistics Coordination Agent assigns one cumulative capacity load per `Available` vehicle per swarm run; cargo exceeding total available fleet capacity is surfaced transparently in `unfulfilled_needs`.
- **Simulated Baseline Dataset:** All pre-seeded incidents, coordinates, depots, and accounts are simulated demonstration data.
