# AGENTS.md

Workshop project (ROSPIN Space Talks): a satellite-data app that is built, tested and deployed to Azure Container Apps by GitHub Actions. The Infra repository (`*-rospin-infra`) creates the Azure resources. Keep it simple: no database, no auth, no extra services unless asked.

## What the app does
Shows a precomputed DN15/Bicaz landslide-hazard map from the RealizeX3 research outputs: 38 slope units with model scores H_A–H_D and 708 road segments with preliminary geomorphology hazard scores. These are not final composite road-risk scores or operational forecasts; validated exposure and LII data are still required.

## Layout
- `backend/` FastAPI on port 8000. `app/main.py` routes, `app/risk_map.json` packaged GeoJSON snapshot, `app/risk_map.py` data loader, `tests/` pytest. The prior NDVI API remains available.
- `frontend/` React + Vite + Leaflet risk dashboard, served by Nginx on port 8080. Backend URL is read at runtime from `/config.js` (env var `API_BASE_URL`), never compiled in.
- `docker-compose.yml` local stack: frontend http://localhost:3000, backend http://localhost:8000/docs.
- `.github/workflows/` `backend.yml` and `frontend.yml`: test -> OIDC login -> docker build -> push to ACR -> update container app -> verify version.

Regenerate the GeoJSON snapshot with `scripts/export_risk_map.py` from an environment
that has GeoPandas, pandas and a Parquet engine installed. The app runtime only
serves the generated JSON and does not install geospatial libraries.

## Verify before finishing
- `cd backend && pip install -r requirements-dev.txt && python -m pytest`
- `cd frontend && npm ci && npm run build`
- `docker compose up --build` and open http://localhost:3000

## Rules
- Keep `GET /health` (backend, returns `version`) and `GET /healthz` (frontend, Nginx). Azure probes and CI use them.
- Never put secrets or Azure IDs in code, workflows or commits. Azure access uses GitHub OIDC variables, no passwords.
- Do not commit `.env` files. Images run as non-root.
- The legacy NDVI API still has sample data; adding a region requires updating `backend/app/regions.py` and regenerating `backend/app/sample_ndvi.json`.
- Commits follow Conventional Commits: `type(scope): summary` (feat, fix, docs, refactor, test, ci, chore).
- Never run `terraform apply/destroy` or Azure commands without explicit user approval.

## Agent skills (optional, recommended)
Claude Code offers the plugins in `.claude/settings.json` when you trust the folder. Other agents (Codex, Copilot, Cursor, Gemini CLI): see `docs/ai-setup.md` in the Infra repository.
