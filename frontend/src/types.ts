import type { FeatureCollection, Geometry } from 'geojson'

export interface NdviPoint {
  date: string
  ndvi: number
  cloud_cover: number
}

export interface NdviSeries {
  region: Region
  source: 'sample' | 'live'
  points: NdviPoint[]
  summary: { latest: number; mean: number; change: number; status: 'bare' | 'stressed' | 'moderate' | 'healthy' }
}

export interface Region {
  id: string
  name: string
  land_cover: string
  bbox: [number, number, number, number]
}

export type Source = NdviSeries['source']

export type HazardModel = 'H_A' | 'H_B' | 'H_C' | 'H_D'

export interface SlopeProperties {
  slope_id: string
  label: string
  egms_points: number
  mean_velocity_mm_yr: number | null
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

export interface RiskMapData {
  metadata: {
    study_area: string
    status: string
    note: string
    sources: string
  }
  slopes: FeatureCollection<Geometry, SlopeProperties>
  roads: FeatureCollection<Geometry, RoadProperties>
}
