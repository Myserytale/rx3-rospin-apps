from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_reports_version() -> None:
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["version"]


def test_root_points_to_risk_map() -> None:
    assert client.get("/").json()["risk_map"] == "/api/risk-map"


def test_risk_map_includes_models_coverage_and_lifeline_data() -> None:
    response = client.get("/api/risk-map")

    assert response.status_code == 200
    body = response.json()
    assert body["metadata"]["status"] in {"lifeline_ranking_preview", "lifeline_ranked"}
    assert body["slopes"]["type"] == "FeatureCollection"
    assert body["roads"]["type"] == "FeatureCollection"
    assert body["lifeline_roads"]["type"] == "FeatureCollection"
    assert body["historical_impacts"]["type"] == "FeatureCollection"
    assert len(body["slopes"]["features"]) == 38
    assert len(body["roads"]["features"]) == 708
    assert body["lifeline_roads"]["features"]
    assert len(body["historical_impacts"]["features"]) == 73
    assert {"2", "1", "16", "32", "10"}.issubset(body["slope_details"])
    assert len(body["slope_details"]["2"]["points"]) >= 300
    assert body["slope_details"]["2"]["displacement_product"] == "L3_2D"
    assert body["slope_details"]["10"]["displacement_product"] == "L2B_LOS"
    assert body["slope_details"]["10"]["points"][0]["date"] == "2020-12-03"
    assert any(
        feature["properties"]["hospital_route_example"] is not None
        for feature in body["lifeline_roads"]["features"]
    )
    validation = {item["model"]: item for item in body["metadata"]["historical_validation_models"]}
    assert validation["H_C"]["roc_auc"] > validation["H_A"]["roc_auc"]
    assert all(
        0 <= feature["properties"][model] <= 1
        for feature in body["slopes"]["features"]
        for model in ("H_A", "H_B", "H_C", "H_D")
    )
    assert all(
        feature["properties"]["insar_coverage"]
        in {"prior_fallback", "egms_l3_2d", "egms_l2b_densified"}
        for feature in body["slopes"]["features"]
    )
    assert all(
        0 <= feature["properties"][f"risk_{model}"]
        for feature in body["lifeline_roads"]["features"]
        for model in "ABCD"
    )
    assert all(
        -180 <= feature["properties"]["centroid_lon"] <= 180
        and -90 <= feature["properties"]["centroid_lat"] <= 90
        for feature in body["slopes"]["features"]
    )
    assert all(
        0 <= feature["properties"]["hazard_max_100"] <= 100
        for feature in body["roads"]["features"]
    )


def test_unrelated_region_routes_are_removed() -> None:
    assert client.get("/api/regions").status_code == 404
    assert client.get("/api/regions/cluj-farmland/ndvi").status_code == 404
    paths = client.get("/openapi.json").json()["paths"]
    assert not any(path.startswith("/api/regions") for path in paths)
