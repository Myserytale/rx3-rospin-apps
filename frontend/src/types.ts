import type { FeatureCollection, Geometry } from 'geojson'

export type HazardModel = 'H_A' | 'H_B' | 'H_C' | 'H_D'
export type MapMode = HazardModel | 'C_MINUS_A' | 'D_MINUS_C'

export interface SlopeProperties {
  slope_id: string
  label: string
  egms_points: number
  l3_points: number
  l2b_points: number
  insar_coverage: 'prior_fallback' | 'egms_l3_2d' | 'egms_l2b_densified'
  l2b_best_track: string | null
  mean_velocity_mm_yr: number | null
  changepoint_date: string | null
  delta_velocity_mm_yr: number | null
  peak_wtc: number | null
  dominant_lag_days: number | null
  centroid_lon: number
  centroid_lat: number
  H_A: number
  H_B: number
  H_C: number
  H_D: number
}

export interface RoadProperties {
  segment_id: number
  length_m: number
  adjacent_slopes: number
  hazard_max_100: number
  hazard_mean_100: number
}

export interface LifelineRoadProperties {
  edge_id: string
  edge_ids: string[]
  direction_count: number
  length_m: number
  lii: number
  isolated_pop: number | null
  mean_delay_min: number | null
  risk_A: number
  risk_B: number
  risk_C: number
  risk_D: number
  rank_A: number | null
  rank_B: number | null
  rank_C: number | null
  rank_D: number | null
  hospital_route_example: {
    origin_id: string | null
    population: number | null
    baseline_facility: string | null
    baseline_minutes: number | null
    closure_facility: string | null
    closure_minutes: number | null
    added_minutes: number | null
  } | null
}

export interface HistoricalImpactProperties {
  point_id: string
  location_name: string
  km_dn15: number | null
  slope_id: string | null
  median_abs_velocity_mm_yr: number | null
  p90_abs_velocity_mm_yr: number | null
  creep_ge_3mm_yr: boolean
  creep_ge_5mm_yr: boolean
  rehab_2019_sector: boolean
}

export interface SlopeSeriesPoint {
  date: string
  displacement_mm: number
  rain_cum_30d_mm: number
}

export interface SlopeDetail {
  displacement_product: 'L3_2D' | 'L2B_LOS'
  points: SlopeSeriesPoint[]
  changepoint_date: string | null
  delta_velocity_mm_yr: number | null
  peak_wtc: number | null
  dominant_lag_days: number | null
}

export interface RiskMapData {
  metadata: {
    study_area: string
    status: string
    road_risk_status: 'preview' | 'ranked'
    road_risk_source: string
    road_risk_formula: string
    note: string
    sources: string
    historical_impact_count: number
    historical_validation_scope: string
    historical_validation_models: Array<{
      model: HazardModel
      roc_auc: number | null
      top6_impact_capture_pct: number | null
    }>
    ranked_lifeline_edge_count: number
    slope_detail_ids: string[]
  }
  slopes: FeatureCollection<Geometry, SlopeProperties>
  roads: FeatureCollection<Geometry, RoadProperties>
  lifeline_roads: FeatureCollection<Geometry, LifelineRoadProperties>
  historical_impacts: FeatureCollection<Geometry, HistoricalImpactProperties>
  slope_details: Record<string, SlopeDetail>
}
