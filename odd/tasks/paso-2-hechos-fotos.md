Objective: update complaint wizard Step 2 and complaint data contract for approximate incident date, accused data, and animal description.
Branch: feat/web-complaint-wizard-4steps
Delivery: local implementation and focused verification
Test runner: apps/api `uv run pytest tests/test_complaints.py`; apps/web `pnpm check && pnpm build`

## Specs
S1. Complaint drafts expose optional accused address and animal description and always expose a default accused name of `Autor o autores`.
S2. Step 2 uses a date-only field and sends `YYYY-MM-DDT12:00:00Z`; no future date is accepted.
S3. Step 2 adds accused name, accused address, and affected animal description fields and persists all values in drafts.
S4. Step 2's right column shows only the selected maltrato/biocidio fiche; legal summary and live document summary are removed from Step 2.
S5. PDF and summary date views show only the incident date, not time.
S6. The animal description is optional and limited to 1000 characters.

## Tasks
T1 | S1-S5 | inline | done | backend model, migration, schemas, service, PDF and tests
T2 | S2-S4,S6 | inline | done | frontend types, date helpers, wizard state/UI and right column
T3 | S5 | inline | done | date-only views in citizen and admin complaint surfaces
T4 | S1-S6 | inline | done | backend 8/8 passed; frontend check/build passed

## Log
L1: "Implementa el siguiente plan:

# Plan de Implementación — Paso 2 (Hechos y Fotos) en `/denunciar`

Objective: update Step 2 with a unified right column, date-only incident date, accused identity/address fields and affected animal description."
L2: Added optional accused identity, notification address and animal description fields across SQLModel, Pydantic schemas, migration, PDF rendering and frontend draft state.
L3: Converted the complaint incident date flow to date-only input and UTC noon payloads, and updated citizen/admin incident-date displays.
L4: Verification observed: `uv run pytest tests/test_complaints.py` passed 8 tests; `pnpm check && pnpm build` passed with 0 diagnostics.
L5: Updated the evidence annex to be optional: 0-3 photographs are accepted by backend submission and the frontend no longer blocks Step 3 or final emission when there are zero photographs.
