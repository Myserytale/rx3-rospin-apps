# AGENTS.md

ROSPIN Space Talks project: a research dashboard built, tested and deployed to Azure Container Apps by GitHub Actions. The Infra repository (`*-rospin-infra`) creates the Azure resources. Keep it simple: no database, no auth, no extra services unless asked.

## What the app does
Shows a precomputed DN15/Bicaz landslide-hazard map from the RealizeX3 research outputs: 38 slope units, 708 static geomorphology segments, LII-ranked road links, EGMS/ERA5-Land slope details and 73 historical impact points. LII preview coverage and historical metrics are research aids, not operational forecasts or independent holdout validation.

## Layout
- `backend/` FastAPI on port 8000. `app/main.py` exposes health and risk-map routes, `app/risk_map.json` is the packaged data snapshot, `app/risk_map.py` loads it, and `tests/` contains pytest coverage.
- `frontend/` React + Vite + Leaflet risk dashboard, served by Nginx on port 8080. Backend URL is read at runtime from `/config.js` (env var `API_BASE_URL`), never compiled in.
- `docker-compose.yml` local stack: frontend http://localhost:3000, backend http://localhost:8000/docs.
- `.github/workflows/` `backend.yml` and `frontend.yml`: test -> OIDC login -> docker build -> push to ACR -> update container app -> verify version.

Regenerate the GeoJSON snapshot with `scripts/export_risk_map.py` from the RealizeX3
research environment. The export reads the source outputs and raw EGMS/ERA5-Land data;
the app runtime serves only the generated JSON and does not install geospatial libraries.

## Verify before finishing
- `cd backend && pip install -r requirements-dev.txt && python -m pytest`
- `cd frontend && npm ci && npm run build`
- `docker compose up --build` and open http://localhost:3000

## Rules
- Keep `GET /health` (backend, returns `version`) and `GET /healthz` (frontend, Nginx). Azure probes and CI use them.
- Never put secrets or Azure IDs in code, workflows or commits. Azure access uses GitHub OIDC variables, no passwords.
- Do not commit `.env` files. Images run as non-root.
- Keep missing lifeline or hospital metrics explicitly unavailable; do not infer them from unrelated network-wide averages.
- Commits follow Conventional Commits: `type(scope): summary` (feat, fix, docs, refactor, test, ci, chore).
- Never run `terraform apply/destroy` or Azure commands without explicit user approval.

## Agent skills (optional, recommended)
Claude Code offers the plugins in `.claude/settings.json` when you trust the folder. Other agents (Codex, Copilot, Cursor, Gemini CLI): see `docs/ai-setup.md` in the Infra repository.
