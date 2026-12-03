# DN15 Landslide Risk Explorer

A Dockerized map dashboard for the Bicaz Lifeline research project. It displays the
study's 38 slope units with model scores **H_A–H_D**, plus 708 DN15 road segments
with preliminary geomorphology hazard scores.

For an uncluttered overview, the map emphasizes colored road lines and slope-score
markers; detailed source polygons are available as an optional map layer.

The map is a research snapshot, not an operational warning system or final road-risk
ranking. Final composite road risk requires validated slope-to-road exposure and
Lifeline Isolation Index (LII) results. See the [RealizeX3 project](https://github.com/melisacedica/RealizeX3)
for methodology, model definitions and study limitations.

## Run locally

From this directory, with Docker running:

```bash
docker compose up --build
```

- Dashboard: <http://localhost:3000>
- API: <http://localhost:8000/docs>
- Risk-map data: <http://localhost:8000/api/risk-map>

Stop with `Ctrl+C`, then run `docker compose down`.

## Data snapshot

`backend/app/risk_map.json` is generated from the RealizeX3 research repository's
`data/shared/slope_hazards.parquet` and
`outputs/dn15_geomorphology_hazard_3844.gpkg`. To refresh it, use an environment
with GeoPandas, pandas and a Parquet engine installed:

```bash
python scripts/export_risk_map.py --research-project /path/to/RealizeX3
```

The app serves this precomputed snapshot; it does not need geospatial Python
packages at runtime. Map tiles require an internet connection. Data attribution:
RealizeX3 research outputs, modified Copernicus Sentinel-2 data, OpenStreetMap road
network; map tiles © OpenStreetMap contributors.

## Deploy to Azure

Use the [ROSPIN infrastructure walkthrough](https://github.com/agi1clj/ROSPIN_Workshop_Infra/blob/main/docs/walkthrough.md).
The existing workshop Apps/Infra workflow builds and deploys this app; no new
Azure services are required. Follow the walkthrough's cleanup step after testing to
avoid ongoing registry costs.

## Verify changes

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest
cd ../frontend && npm ci && npm run build
```

`GET /health` and frontend `GET /healthz` remain available for Azure probes and CI.
