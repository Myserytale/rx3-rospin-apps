#!/usr/bin/env python3
"""Export the RealizeX3 GIS outputs as the app's compact GeoJSON snapshot."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
from shapely.geometry import mapping


MODEL_COLUMNS = ("H_A", "H_B", "H_C", "H_D")


def number_or_none(value: Any) -> float | None:
    return None if pd.isna(value) else float(value)


def export(research_project: Path, output: Path) -> None:
    shared = research_project / "data" / "shared"
    outputs = research_project / "outputs"
    hazards = pd.read_parquet(shared / "slope_hazards.parquet")
    slopes = gpd.read_file(
        outputs / "dn15_geomorphology_hazard_3844.gpkg",
        layer="candidate_slopes",
    )
    roads = gpd.read_file(
        outputs / "dn15_geomorphology_hazard_3844.gpkg",
        layer="dn15_road_segments",
    )

    required = {
        "slope_id",
        "slope_label",
        "n_egms_points",
        "mean_vel_mm_yr",
        "centroid_lon",
        "centroid_lat",
        *MODEL_COLUMNS,
    }
    missing = required.difference(hazards.columns)
    if missing:
        raise ValueError(f"slope_hazards.parquet is missing columns: {', '.join(sorted(missing))}")

    slopes["slope_id"] = slopes["slope_id"].astype(str)
    hazards["slope_id"] = hazards["slope_id"].astype(str)
    slope_data = slopes.merge(
        hazards[
            [
                "slope_id",
                "slope_label",
                "n_egms_points",
                "mean_vel_mm_yr",
                "centroid_lon",
                "centroid_lat",
                *MODEL_COLUMNS,
            ]
        ],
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
            "mean_velocity_mm_yr": number_or_none(row.mean_vel_mm_yr),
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
        score = float(row.hazard_max_100)
        properties = {
            "segment_id": int(row.edge_id),
            "length_m": float(row.length_m),
            "adjacent_slopes": int(row.versanti_adiacenti),
            "hazard_max_100": score,
            "hazard_mean_100": float(row.hazard_mean_100),
        }
        road_features.append(
            {"type": "Feature", "geometry": mapping(row.geometry), "properties": properties}
        )

    payload = {
        "metadata": {
            "study_area": "DN15 and Bicaz Lake, Romania",
            "status": "preliminary_hazard_snapshot",
            "note": (
                "Slope model scores and geomorphology road scores are preliminary hazard "
                "indicators, not final composite road risk or an operational forecast. "
                "Final road rankings require validated slope-to-road exposure and LII data."
            ),
            "sources": (
                "RealizeX3 research outputs; modified Copernicus Sentinel-2 data; "
                "OpenStreetMap road network."
            ),
        },
        "slopes": {"type": "FeatureCollection", "features": slope_features},
        "roads": {"type": "FeatureCollection", "features": road_features},
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n")
    print(f"Wrote {len(slope_features)} slope units and {len(road_features)} road segments to {output}")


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
