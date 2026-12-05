#!/usr/bin/env python3
"""Export the RealizeX GIS outputs as the app's compact GeoJSON snapshot."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
from shapely.geometry import Point, mapping


MODEL_COLUMNS = ("H_A", "H_B", "H_C", "H_D")
DETAIL_SLOPE_IDS = ("2", "1", "16", "32", "10")


def number_or_none(value: Any) -> float | None:
    return None if pd.isna(value) else float(value)


def _find_lii_rankings(research_project: Path) -> Path:
    candidates = (
        research_project / "data" / "shared" / "lii_rankings.parquet",
        research_project / "data" / "processed" / "p3_network" / "lii_rankings.parquet",
        research_project / "data" / "processed" / "p3_network" / "dn15_full" / "lii_rankings.parquet",
        research_project
        / "data"
        / "interim"
        / "p1_insar_hydro"
        / "rank_preview"
        / "lii_rankings_preview.parquet",
    )
    for candidate in candidates:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        "No LII ranking table found. Expected a shared/final lii_rankings.parquet "
        "or data/interim/p1_insar_hydro/rank_preview/lii_rankings_preview.parquet."
    )


def _export_slope_series(research_project: Path, slope_units: gpd.GeoDataFrame) -> dict[str, Any]:
    source_path = research_project / "src"
    if str(source_path) not in sys.path:
        sys.path.insert(0, str(source_path))

    from bicaz_lifeline.config import load_config
    from bicaz_lifeline.insar_hydro.egms import (
        EGMSQualityConfig,
        combine_l3_vertical_east_west,
        load_egms_by_product,
        quality_filter_egms,
    )
    from bicaz_lifeline.insar_hydro.era5 import (
        load_era5_station_series,
        select_nearest_station_hydro,
    )
    from bicaz_lifeline.insar_hydro.models import (
        aggregate_by_slope_unit,
        aggregate_l2b_multitrack_by_slope_unit,
        compute_slope_units_bbox_wgs84,
        load_slope_units,
    )

    config = load_config(research_project / "configs" / "study_area.yaml")
    temporal = config["temporal"]
    qa = config["insar_hydro"]["qa"]
    quality = EGMSQualityConfig(
        min_coherence=float(qa["min_coherence"]),
        min_valid_epochs=int(qa["min_valid_epochs"]),
        max_rmse_mm=float(qa["max_rmse_mm"]),
        start_date=str(temporal["start_date"]),
        end_date=str(temporal["end_date"]),
    )
    source_slopes = load_slope_units(slope_units)
    aoi = tuple(float(value) for value in config["spatial"]["aoi_bbox_wgs84"])
    slope_bbox = compute_slope_units_bbox_wgs84(source_slopes, pad_deg=0.01)
    bbox = (
        min(aoi[0], slope_bbox[0]),
        min(aoi[1], slope_bbox[1]),
        max(aoi[2], slope_bbox[2]),
        max(aoi[3], slope_bbox[3]),
    )

    raw_by_product = load_egms_by_product(
        research_project / "data" / "raw" / "egms",
        bbox_wgs84=bbox,
        products=["L3_VERTICAL", "L3_EAST_WEST"],
    )
    combined = combine_l3_vertical_east_west(
        quality_filter_egms(raw_by_product["L3_VERTICAL"], qa=quality),
        quality_filter_egms(raw_by_product["L3_EAST_WEST"], qa=quality),
    )
    slope_meta, displacement = aggregate_by_slope_unit(combined, slope_units=source_slopes)
    station_path = (
        research_project
        / "data"
        / "raw"
        / "era5"
        / f"bicaz_era5_land_stations_{temporal['start_date'][:4]}_{temporal['end_date'][:4]}.csv"
    )
    stations = load_era5_station_series(station_path)
    if not stations:
        raise ValueError(f"No ERA5-Land station series found at {station_path}")
    rainfall = select_nearest_station_hydro(
        slope_meta,
        stations,
        pd.DatetimeIndex(displacement.index),
        windows_days=(30,),
    )

    hazards = pd.read_parquet(research_project / "data" / "shared" / "slope_hazards.parquet")
    hazards["slope_id"] = hazards["slope_id"].astype(str)
    hazards_by_id = hazards.set_index("slope_id")
    l2b_track_frames: dict[str, pd.DataFrame] = {}
    result: dict[str, Any] = {}
    for slope_id in DETAIL_SLOPE_IDS:
        if slope_id not in hazards_by_id.index:
            continue
        hazard = hazards_by_id.loc[slope_id]
        uses_l2b = str(hazard["insar_coverage"]) == "egms_l2b_densified"
        if not uses_l2b and (slope_id not in displacement.columns or slope_id not in rainfall):
            continue
        if uses_l2b:
            track = str(hazard["l2b_best_track"]).zfill(3)
            track_path = (
                research_project
                / "data"
                / "interim"
                / "p1_insar_hydro"
                / f"l2b_track_{track}.parquet"
            )
            if not track_path.exists():
                raise FileNotFoundError(
                    f"Slope {slope_id} uses EGMS L2B track {track}, but its cached time series "
                    f"is missing: {track_path}"
                )
            if track not in l2b_track_frames:
                l2b_track_frames[track] = pd.read_parquet(track_path)
            l2b_meta, l2b_displacement, _ = aggregate_l2b_multitrack_by_slope_unit(
                {track: l2b_track_frames[track]},
                slope_units=source_slopes,
            )
            if slope_id not in l2b_displacement:
                raise ValueError(
                    f"Slope {slope_id} has no time series in its selected EGMS L2B track {track}"
                )
            l2b_rainfall = select_nearest_station_hydro(
                l2b_meta,
                stations,
                pd.DatetimeIndex(l2b_displacement.index),
                windows_days=(30,),
            )
            if slope_id not in l2b_rainfall:
                raise ValueError(f"No aligned ERA5-Land rainfall series for slope {slope_id}")
            selected_displacement = l2b_displacement[slope_id]
            selected_rainfall = l2b_rainfall[slope_id]["rain_cum_30d"]
            displacement_product = "L2B_LOS"
        else:
            selected_displacement = displacement[slope_id]
            selected_rainfall = rainfall[slope_id]["rain_cum_30d"]
            displacement_product = "L3_2D"

        series = pd.DataFrame(
            {
                "displacement_mm": selected_displacement,
                "rain_cum_30d_mm": selected_rainfall,
            }
        ).dropna()
        result[slope_id] = {
            "displacement_product": displacement_product,
            "points": [
                {
                    "date": date.strftime("%Y-%m-%d"),
                    "displacement_mm": round(float(row.displacement_mm), 3),
                    "rain_cum_30d_mm": round(float(row.rain_cum_30d_mm), 2),
                }
                for date, row in series.iterrows()
            ],
            "changepoint_date": (
                None
                if pd.isna(hazard.get("changepoint_date"))
                else str(hazard["changepoint_date"])
            ),
            "delta_velocity_mm_yr": number_or_none(hazard.get("delta_vel_mm_yr")),
            "peak_wtc": number_or_none(hazard.get("max_wtc_coherence")),
            "dominant_lag_days": number_or_none(hazard.get("dominant_lag_days")),
        }
    return result


def _export_lifeline_edges(research_project: Path) -> tuple[list[dict[str, Any]], str, str]:
    ranking_path = _find_lii_rankings(research_project)
    rankings = pd.read_parquet(ranking_path)
    required = {"edge_id", "lii", *(f"risk_{model[-1]}" for model in MODEL_COLUMNS)}
    missing = required.difference(rankings.columns)
    if missing:
        raise ValueError(f"LII rankings are missing columns: {', '.join(sorted(missing))}")

    edges_path = research_project / "data" / "shared" / "road_edges.gpkg"
    roads = gpd.read_file(edges_path, layer="road_edges")
    if roads.crs is None:
        raise ValueError(f"Road edges layer in {edges_path} has no CRS")
    roads = roads.to_crs("EPSG:4326")
    roads["edge_id"] = roads["edge_id"].astype(str)
    rankings["edge_id"] = rankings["edge_id"].astype(str)
    merged = roads.merge(rankings, on="edge_id", how="inner", validate="one_to_one")
    if merged.empty:
        raise ValueError("No LII-ranked edges matched data/shared/road_edges.gpkg")

    hospital_cases: dict[str, dict[str, Any]] = {}
    cases_dir = research_project / "data" / "processed" / "p3_network" / "dn15_full" / "cases"
    if cases_dir.exists():
        for case_path in sorted(cases_dir.glob("case_*.json")):
            case = json.loads(case_path.read_text(encoding="utf-8"))
            route = case.get("example_route", {})
            baseline = route.get("baseline", {})
            closure = route.get("closure", {})
            baseline_minutes = number_or_none(baseline.get("minutes"))
            closure_minutes = number_or_none(closure.get("minutes"))
            example = {
                "origin_id": route.get("origin_id"),
                "population": number_or_none(route.get("population")),
                "baseline_facility": baseline.get("facility"),
                "baseline_minutes": baseline_minutes,
                "closure_facility": closure.get("facility"),
                "closure_minutes": closure_minutes,
                "added_minutes": (
                    round(closure_minutes - baseline_minutes, 2)
                    if baseline_minutes is not None and closure_minutes is not None
                    else None
                ),
            }
            for edge_id in case.get("closed_edge_ids", []):
                previous = hospital_cases.get(str(edge_id))
                if previous is None or (
                    example["added_minutes"] or 0
                ) > (previous["added_minutes"] or 0):
                    hospital_cases[str(edge_id)] = example

    grouped: list[dict[str, Any]] = []
    merged["_pair"] = [
        tuple(sorted((str(row.u), str(row.v))) + [str(row.key)])
        for row in merged.itertuples(index=False)
    ]
    for _, directions in merged.groupby("_pair", sort=False):
        first = directions.iloc[0]
        properties: dict[str, Any] = {
            "edge_id": str(first["edge_id"]),
            "edge_ids": sorted(directions["edge_id"].astype(str).unique().tolist()),
            "direction_count": int(len(directions)),
            "length_m": float(first["length_m"]),
            "lii": float(directions["lii"].max()),
            "isolated_pop": (
                number_or_none(directions["isolated_pop"].max())
                if "isolated_pop" in directions
                else None
            ),
            "mean_delay_min": (
                number_or_none(directions["mean_delay_min"].max())
                if "mean_delay_min" in directions
                else None
            ),
        }
        for model in MODEL_COLUMNS:
            suffix = model[-1]
            risk_col = f"risk_{suffix}"
            rank_col = f"rank_{suffix}"
            properties[risk_col] = float(directions[risk_col].max())
            properties[rank_col] = (
                int(directions[rank_col].min()) if rank_col in directions else None
            )
        properties["hospital_route_example"] = next(
            (hospital_cases[edge_id] for edge_id in properties["edge_ids"] if edge_id in hospital_cases),
            None,
        )
        grouped.append(
            {
                "type": "Feature",
                "geometry": mapping(first.geometry),
                "properties": properties,
            }
        )

    manifest_path = ranking_path.with_suffix(".manifest.json")
    formula = "LII × max(H_model × exposure_weight × uncertainty_weight)"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        formula = str(manifest.get("risk_formula", formula))
    try:
        source = ranking_path.relative_to(research_project).as_posix()
    except ValueError:
        source = str(ranking_path)
    status = "preview" if "preview" in ranking_path.name.lower() else "ranked"
    return grouped, status, f"{source} · {formula}"


def export(research_project: Path, output: Path) -> None:
    shared = research_project / "data" / "shared"
    outputs = research_project / "outputs"
    hazards = pd.read_parquet(shared / "slope_hazards.parquet")
    slopes = gpd.read_file(outputs / "dn15_geomorphology_hazard_3844.gpkg", layer="candidate_slopes")
    roads = gpd.read_file(
        outputs / "dn15_geomorphology_hazard_3844.gpkg",
        layer="dn15_road_segments",
    )

    required = {
        "slope_id",
        "slope_label",
        "n_egms_points",
        "insar_coverage",
        "n_l3_points",
        "n_l2b_points",
        "mean_vel_mm_yr",
        "max_wtc_coherence",
        "dominant_lag_days",
        "centroid_lon",
        "centroid_lat",
        *MODEL_COLUMNS,
    }
    missing = required.difference(hazards.columns)
    if missing:
        raise ValueError(f"slope_hazards.parquet is missing columns: {', '.join(sorted(missing))}")

    slopes["slope_id"] = slopes["slope_id"].astype(str)
    hazards["slope_id"] = hazards["slope_id"].astype(str)
    slope_columns = [
        "slope_id",
        "slope_label",
        "n_egms_points",
        "insar_coverage",
        "n_l3_points",
        "n_l2b_points",
        "l2b_best_track",
        "mean_vel_mm_yr",
        "changepoint_date",
        "delta_vel_mm_yr",
        "max_wtc_coherence",
        "dominant_lag_days",
        "centroid_lon",
        "centroid_lat",
        *MODEL_COLUMNS,
    ]
    slope_data = slopes.merge(
        hazards[slope_columns],
        on="slope_id",
        how="left",
        validate="one_to_one",
    )
    if slope_data[list(MODEL_COLUMNS)].isna().any().any():
        raise ValueError("Some candidate slopes are missing one or more H_A–H_D model scores")

    if slopes.crs is None or roads.crs is None:
        raise ValueError("Both GeoPackage layers must declare a CRS")
    slope_data = slope_data.set_crs(slopes.crs).to_crs("EPSG:4326")
    roads = roads.to_crs("EPSG:4326")
    slope_data.geometry = slope_data.geometry.simplify(12, preserve_topology=True)
    roads.geometry = roads.geometry.simplify(8, preserve_topology=True)

    slope_features = []
    for row in slope_data.itertuples(index=False):
        properties = {
            "slope_id": str(row.slope_id),
            "label": str(row.slope_label),
            "egms_points": int(row.n_egms_points),
            "l3_points": int(row.n_l3_points),
            "l2b_points": int(row.n_l2b_points),
            "insar_coverage": str(row.insar_coverage),
            "l2b_best_track": None if pd.isna(row.l2b_best_track) else str(row.l2b_best_track),
            "mean_velocity_mm_yr": number_or_none(row.mean_vel_mm_yr),
            "changepoint_date": (
                None if pd.isna(row.changepoint_date) else str(row.changepoint_date)
            ),
            "delta_velocity_mm_yr": number_or_none(row.delta_vel_mm_yr),
            "peak_wtc": number_or_none(row.max_wtc_coherence),
            "dominant_lag_days": number_or_none(row.dominant_lag_days),
            "centroid_lon": float(row.centroid_lon),
            "centroid_lat": float(row.centroid_lat),
            **{model: float(getattr(row, model)) for model in MODEL_COLUMNS},
        }
        slope_features.append(
            {"type": "Feature", "geometry": mapping(row.geometry), "properties": properties}
        )

    required_roads = {
        "edge_id",
        "length_m",
        "versanti_adiacenti",
        "hazard_max_100",
        "hazard_mean_100",
    }
    missing = required_roads.difference(roads.columns)
    if missing:
        raise ValueError(f"dn15_road_segments is missing columns: {', '.join(sorted(missing))}")

    road_features = []
    for row in roads.itertuples(index=False):
        properties = {
            "segment_id": int(row.edge_id),
            "length_m": float(row.length_m),
            "adjacent_slopes": int(row.versanti_adiacenti),
            "hazard_max_100": float(row.hazard_max_100),
            "hazard_mean_100": float(row.hazard_mean_100),
        }
        road_features.append(
            {"type": "Feature", "geometry": mapping(row.geometry), "properties": properties}
        )

    impacts_path = (
        research_project
        / "data"
        / "processed"
        / "p1_insar_hydro"
        / "historical_rehab_l2b_points.csv"
    )
    impacts = pd.read_csv(impacts_path)
    impact_features = []
    for row in impacts.itertuples(index=False):
        properties = {
            "point_id": str(row.point_id),
            "location_name": str(row.location_name),
            "km_dn15": number_or_none(row.km_dn15),
            "slope_id": None if pd.isna(row.slope_id) else str(row.slope_id),
            "median_abs_velocity_mm_yr": number_or_none(row.median_abs_vel_mm_yr),
            "p90_abs_velocity_mm_yr": number_or_none(row.p90_abs_vel_mm_yr),
            "creep_ge_3mm_yr": bool(row.active_creep_3mm),
            "creep_ge_5mm_yr": bool(row.active_creep_5mm),
            "rehab_2019_sector": bool(row.rehab_2019_sector),
        }
        impact_features.append(
            {
                "type": "Feature",
                "geometry": mapping(Point(float(row.lon), float(row.lat))),
                "properties": properties,
            }
        )

    validation_path = (
        research_project
        / "data"
        / "processed"
        / "p1_insar_hydro"
        / "historical_validation_models.csv"
    )
    validation = pd.read_csv(validation_path)
    validation = validation.loc[validation["scope"] == "all_slopes"]
    validation_models = [
        {
            "model": str(row.model),
            "roc_auc": number_or_none(row.roc_auc),
            "top6_impact_capture_pct": number_or_none(row.top6_impact_capture_pct),
        }
        for row in validation.itertuples(index=False)
    ]
    if not validation_models:
        raise ValueError(f"No all-slope historical validation rows in {validation_path}")

    risk_edges, risk_status, risk_source = _export_lifeline_edges(research_project)
    detail_series = _export_slope_series(research_project, slopes)
    if not detail_series:
        raise ValueError("No selected-slope time series could be produced from the L3 data")

    payload = {
        "metadata": {
            "study_area": "DN15 and Bicaz Lake, Romania",
            "status": "lifeline_ranking_preview" if risk_status == "preview" else "lifeline_ranked",
            "road_risk_status": risk_status,
            "road_risk_source": risk_source,
            "road_risk_formula": risk_source.split(" · ", 1)[-1],
            "note": (
                "LII-weighted road-risk links are a preliminary ranking snapshot and cover only "
                "ranked network edges; the separate 708-segment geometry is static geomorphology "
                "hazard, not composite risk. Historical scores are exploratory and are not an "
                "independent operational validation."
            ),
            "sources": (
                "RealizeX3 research outputs; EGMS Sentinel-1; ERA5-Land; "
                "Cimpoeșu et al. (2025); OpenStreetMap road network."
            ),
            "historical_impact_count": len(impact_features),
            "historical_validation_scope": "all_slopes · exploratory",
            "historical_validation_models": validation_models,
            "ranked_lifeline_edge_count": len(risk_edges),
            "slope_detail_ids": list(detail_series),
        },
        "slopes": {"type": "FeatureCollection", "features": slope_features},
        "roads": {"type": "FeatureCollection", "features": road_features},
        "lifeline_roads": {"type": "FeatureCollection", "features": risk_edges},
        "historical_impacts": {"type": "FeatureCollection", "features": impact_features},
        "slope_details": detail_series,
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    )
    print(
        f"Wrote {len(slope_features)} slopes, {len(road_features)} geomorphology segments, "
        f"{len(risk_edges)} ranked network edges, and {len(impact_features)} historical impacts "
        f"to {output}"
    )


def main() -> None:
    app_root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--research-project",
        type=Path,
        required=True,
        help="Path to the RealizeX3 research repository",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=app_root / "backend" / "app" / "risk_map.json",
        help="Output GeoJSON snapshot path",
    )
    args = parser.parse_args()
    export(args.research_project.resolve(), args.output.resolve())


if __name__ == "__main__":
    main()
