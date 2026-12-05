# DN15 Landslide & Lifeline Risk Explorer

A Dockerized dashboard for the Bicaz Lifeline research project. It combines
38 hillslope units, model scores **H_A–H_D**, a 708-segment geomorphology baseline,
LII-weighted network links, 2020–2025 EGMS/ERA5-Land details, and 73 georeferenced
historical road impacts.

The map supports model-specific and model-difference views, topographic and
satellite basemaps, InSAR coverage filters, searchable slope rankings, a slope
time-series drawer, historical impact overlays, and CSV export. LII-ranked links
are highlighted separately from the static geomorphology baseline so the two
different kinds of road score are not conflated.

This is a research snapshot, not an operational warning system. The checked-in
LII table may be a preview; it ranks only network edges present in that snapshot.
Historical metrics are exploratory and are not an independent holdout validation.
Hospital travel-time examples are shown only for edges with a precomputed route
case; the dashboard does not infer a nearest-hospital delay from network-wide means.
See the [RealizeX3 project](https://github.com/melisacedica/RealizeX3) for
methodology and study limitations.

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

`backend/app/risk_map.json` is generated from the RealizeX3 research repository.
The exporter reads the shared hazard table and GeoPackage, the current LII ranking
table (preferring a shared/final table over the interim preview), historical
validation products, and source EGMS/ERA5-Land data for the five featured slope
time series.

Run it with the RealizeX3 virtual environment, which contains the research
dependencies:

```bash
/path/to/RealizeX3/.venv/bin/python scripts/export_risk_map.py \
  --research-project /path/to/RealizeX3
```

The app serves this precomputed snapshot; it does not need geospatial Python
packages at runtime. Basemap tiles require an internet connection. Data attribution:
RealizeX3 research outputs, EGMS Sentinel-1, ERA5-Land, Cimpoeșu et al. (2025),
OpenStreetMap road network; map tiles are attributed in the map controls.

## Deploy to Azure

Use the [ROSPIN infrastructure walkthrough](https://github.com/agi1clj/ROSPIN_Workshop_Infra/blob/main/docs/walkthrough.md).
The existing Apps/Infra workflow builds and deploys this app; no new Azure services
are required. Follow the walkthrough's cleanup step after testing to avoid ongoing
registry costs.

## Verify changes

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest
cd ../frontend && npm ci && npm run build
```

`GET /health` and frontend `GET /healthz` remain available for Azure probes and CI.
