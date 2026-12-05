import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type {
  HazardModel,
  HistoricalImpactProperties,
  LifelineRoadProperties,
  MapMode,
  RiskMapData,
  RoadProperties,
  SlopeProperties,
} from './types'

const MODEL_NAMES: Record<HazardModel, string> = {
  H_A: 'Terrain susceptibility',
  H_B: 'InSAR velocity',
  H_C: 'Velocity change',
  H_D: 'Rainfall relationship',
}

function scoreColor(score: number): string {
  if (score >= 0.7) return '#d94f4f'
  if (score >= 0.5) return '#e58a42'
  if (score >= 0.3) return '#e2bd59'
  return '#559879'
}

function differenceColor(value: number, maxAbs: number): string {
  const scaled = maxAbs === 0 ? 0 : Math.min(Math.abs(value) / maxAbs, 1)
  if (scaled < 0.08) return '#d8dfe3'
  if (value > 0) return scaled >= 0.55 ? '#d94f4f' : '#e98c83'
  return scaled >= 0.55 ? '#3275a8' : '#79a9c5'
}

function selectedScore(properties: SlopeProperties, mode: MapMode): number {
  if (mode === 'C_MINUS_A') return properties.H_C - properties.H_A
  if (mode === 'D_MINUS_C') return properties.H_D - properties.H_C
  return properties[mode]
}

function selectedRoadRisk(properties: LifelineRoadProperties, mode: MapMode): number {
  if (mode === 'C_MINUS_A') return properties.risk_C - properties.risk_A
  if (mode === 'D_MINUS_C') return properties.risk_D - properties.risk_C
  return properties[`risk_${mode.slice(-1) as 'A' | 'B' | 'C' | 'D'}`]
}

function popup(title: string, rows: Array<[string, string]>): HTMLElement {
  const content = document.createElement('div')
  const heading = document.createElement('strong')
  heading.textContent = title
  content.append(heading)
  for (const [label, value] of rows) {
    const row = document.createElement('div')
    row.textContent = `${label}: ${value}`
    content.append(row)
  }
  return content
}

function displayNumber(value: number | null, digits = 2): string {
  return value === null ? 'unavailable' : value.toFixed(digits)
}

function coverageLabel(properties: SlopeProperties): string {
  if (properties.insar_coverage === 'prior_fallback') return 'Canopy-occluded · static H_A prior'
  if (properties.insar_coverage === 'egms_l2b_densified') return 'EGMS L2B · ~20 m densified'
  return 'EGMS L3 · 2D observed'
}

function slopePopup(properties: SlopeProperties): HTMLElement {
  return popup(properties.label, [
    ['Slope ID', properties.slope_id],
    ['Data coverage', coverageLabel(properties)],
    ['EGMS L3 points', properties.l3_points.toLocaleString()],
    ['EGMS L2B points', properties.l2b_points.toLocaleString()],
    ...(['H_A', 'H_B', 'H_C', 'H_D'] as const).map((key) => [
      `${key} · ${MODEL_NAMES[key]}`,
      `${(properties[key] * 100).toFixed(1)} / 100`,
    ] as [string, string]),
    ['Mean velocity', properties.mean_velocity_mm_yr === null ? 'unavailable' : `${properties.mean_velocity_mm_yr.toFixed(2)} mm/year`],
    ['Changepoint', properties.changepoint_date ?? 'not detected'],
    ['Velocity change', properties.delta_velocity_mm_yr === null ? 'unavailable' : `${properties.delta_velocity_mm_yr.toFixed(2)} mm/year`],
    ['Peak WTC', displayNumber(properties.peak_wtc, 3)],
    ['Dominant rainfall lag', properties.dominant_lag_days === null ? 'unavailable' : `${properties.dominant_lag_days.toFixed(1)} days`],
  ])
}

function lifelinePopup(properties: LifelineRoadProperties): HTMLElement {
  const hospitalRoute = properties.hospital_route_example
  const hospitalRouteText = hospitalRoute
    ? `${hospitalRoute.baseline_facility ?? 'No baseline facility'} ${displayNumber(hospitalRoute.baseline_minutes, 1)} min → ${hospitalRoute.closure_facility ?? 'unreachable'} ${displayNumber(hospitalRoute.closure_minutes, 1)} min${hospitalRoute.added_minutes === null ? '' : ` (+${hospitalRoute.added_minutes.toFixed(1)} min)`}; example origin ${hospitalRoute.origin_id ?? 'unknown'}`
    : 'No precomputed hospital-route example for this link'
  return popup('LII-ranked road link', [
    ['Edge ID', properties.edge_id],
    ['Ranked model scores', `A ${properties.risk_A.toFixed(3)} · B ${properties.risk_B.toFixed(3)} · C ${properties.risk_C.toFixed(3)} · D ${properties.risk_D.toFixed(3)}`],
    ['LII', properties.lii.toFixed(3)],
    ['Isolated population', properties.isolated_pop === null ? 'unavailable' : properties.isolated_pop.toLocaleString(undefined, { maximumFractionDigits: 1 })],
    ['Mean network detour delay', properties.mean_delay_min === null ? 'unavailable' : `${properties.mean_delay_min.toFixed(1)} min`],
    ['Example hospital route under closure', hospitalRouteText],
    ['Length', `${Math.round(properties.length_m)} m`],
    ['Direction(s) summarized', String(properties.direction_count)],
  ])
}

function impactPopup(properties: HistoricalImpactProperties): HTMLElement {
  return popup(properties.point_id, [
    ['Reported location', properties.location_name],
    ['DN15 km', displayNumber(properties.km_dn15)],
    ['Matched slope', properties.slope_id ?? 'unmatched'],
    ['L2B p90 creep', properties.p90_abs_velocity_mm_yr === null ? 'unavailable' : `${properties.p90_abs_velocity_mm_yr.toFixed(2)} mm/year`],
    ['Residual creep ≥3 mm/year', properties.creep_ge_3mm_yr ? 'yes' : 'no'],
    ['Post-2019 rehabilitation sector', properties.rehab_2019_sector ? 'yes' : 'no'],
  ])
}

function coverageMarker(feature: GeoJSON.Feature<GeoJSON.Geometry, SlopeProperties>, color: string) {
  const properties = feature.properties
  const latlng: L.LatLngExpression = [properties.centroid_lat, properties.centroid_lon]
  if (properties.insar_coverage === 'egms_l2b_densified') {
    const icon = L.divIcon({
      className: 'coverage-marker-shell',
      html: `<span class="coverage-marker coverage-marker-l2b" style="--marker-color:${color}"></span>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    })
    return L.marker(latlng, { icon }).bindPopup(slopePopup(properties))
  }

  const isFallback = properties.insar_coverage === 'prior_fallback'
  return L.circleMarker(latlng, {
    radius: 6,
    color: isFallback ? '#dce4e8' : '#111b23',
    weight: isFallback ? 2 : 1.5,
    dashArray: isFallback ? '3 3' : undefined,
    fillColor: color,
    fillOpacity: isFallback ? 0 : 0.92,
  }).bindPopup(slopePopup(properties))
}

function updateMarkerColor(marker: L.Marker | L.CircleMarker, color: string) {
  if (marker instanceof L.CircleMarker) {
    marker.setStyle({ fillColor: color })
    return
  }
  marker.setIcon(
    L.divIcon({
      className: 'coverage-marker-shell',
      html: `<span class="coverage-marker coverage-marker-l2b" style="--marker-color:${color}"></span>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    }),
  )
}

export function RiskMap({
  data,
  mode,
  focusSlopeId,
  observedOnly,
  onSlopeSelect,
}: {
  data: RiskMapData
  mode: MapMode
  focusSlopeId?: string
  observedOnly: boolean
  onSlopeSelect: (slopeId: string) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const lifelineRoads = useRef<L.GeoJSON<LifelineRoadProperties> | null>(null)
  const polygons = useRef<L.GeoJSON<SlopeProperties> | null>(null)
  const hotspots = useRef<L.LayerGroup | null>(null)
  const hotspotMarkers = useRef<Map<string, L.Marker | L.CircleMarker>>(new Map())
  const selectSlope = useRef(onSlopeSelect)
  selectSlope.current = onSlopeSelect

  useEffect(() => {
    if (!element.current || map.current) return

    const instance = L.map(element.current, { scrollWheelZoom: true })
    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    })
    const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: 'Map data: &copy; OpenStreetMap contributors, SRTM | Map style: &copy; OpenTopoMap',
      maxZoom: 17,
    })
    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
        maxZoom: 19,
      },
    )
    osm.addTo(instance)

    const staticRoadLayer = L.geoJSON<RoadProperties>(data.roads, {
      style: (feature) => ({
        color: scoreColor((feature?.properties.hazard_max_100 ?? 0) / 100),
        weight: 2,
        opacity: 0.65,
        lineCap: 'round',
      }),
      onEachFeature: (feature, layer) => {
        if (layer instanceof L.Path) {
          layer.bindPopup(popup(`Geomorphology segment ${feature.properties.segment_id}`, [
            ['Static peak adjacent-slope hazard', `${feature.properties.hazard_max_100.toFixed(1)} / 100`],
            ['Mean adjacent-slope hazard', `${feature.properties.hazard_mean_100.toFixed(1)} / 100`],
            ['Length', `${Math.round(feature.properties.length_m)} m`],
            ['Adjacent slope units', String(feature.properties.adjacent_slopes)],
          ]))
        }
      },
    })
    const roadRiskMax = Math.max(
      0,
      ...data.lifeline_roads.features.map((feature) =>
        Math.abs(selectedRoadRisk(feature.properties, mode)),
      ),
    )
    const roadRiskLayer = L.geoJSON<LifelineRoadProperties>(data.lifeline_roads, {
      style: (feature) => {
        const value = selectedRoadRisk(feature?.properties as LifelineRoadProperties, mode)
        const color = mode === 'C_MINUS_A' || mode === 'D_MINUS_C'
          ? differenceColor(value, roadRiskMax)
          : scoreColor(roadRiskMax > 0 ? value / roadRiskMax : 0)
        return { color, weight: 4, opacity: 0.95, lineCap: 'round' }
      },
      onEachFeature: (feature, layer) => {
        if (layer instanceof L.Path) layer.bindPopup(lifelinePopup(feature.properties))
      },
    })

    const bySlopeId = new Map<string, L.Marker | L.CircleMarker>()
    const hotspotLayer = L.layerGroup()
    for (const feature of data.slopes.features) {
      const marker = coverageMarker(feature, scoreColor(selectedScore(feature.properties, mode)))
      marker.on('click', () => selectSlope.current(feature.properties.slope_id))
      bySlopeId.set(feature.properties.slope_id, marker)
      marker.addTo(hotspotLayer)
    }

    const slopeLayer = L.geoJSON<SlopeProperties>(data.slopes, {
      style: (feature) => {
        const value = selectedScore(feature?.properties as SlopeProperties, mode)
        const color = mode === 'C_MINUS_A' || mode === 'D_MINUS_C'
          ? differenceColor(value, 1)
          : scoreColor(value)
        const fallback = feature?.properties.insar_coverage === 'prior_fallback'
        return {
          color: fallback ? '#dce4e8' : color,
          weight: fallback ? 1.1 : 0.6,
          opacity: fallback ? 0.8 : 0.6,
          dashArray: fallback ? '4 5' : undefined,
          fillColor: color,
          fillOpacity: fallback ? 0.025 : 0.1,
        }
      },
      onEachFeature: (feature, layer) => {
        if (layer instanceof L.Path) {
          layer.bindPopup(slopePopup(feature.properties))
          layer.on('click', () => selectSlope.current(feature.properties.slope_id))
        }
      },
    })
    const impactLayer = L.geoJSON<HistoricalImpactProperties>(data.historical_impacts, {
      pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
        radius: 4,
        color: '#451915',
        weight: 1,
        fillColor: feature.properties.creep_ge_3mm_yr ? '#e45349' : '#f1d06b',
        fillOpacity: 0.9,
      }),
      onEachFeature: (feature, layer) => layer.bindPopup(impactPopup(feature.properties)),
    })

    staticRoadLayer.addTo(instance)
    roadRiskLayer.addTo(instance)
    hotspotLayer.addTo(instance)
    L.control.layers(
      { 'OpenStreetMap': osm, 'Topographic': topo, 'Satellite': satellite },
      {
        'LII-weighted model risk': roadRiskLayer,
        'Static geomorphology hazard · 708 segments': staticRoadLayer,
        'Slope score markers': hotspotLayer,
        'Slope polygon outlines': slopeLayer,
        'Historical impacts · creep <3 / ≥3 mm/yr': impactLayer,
      },
      { collapsed: false },
    ).addTo(instance)

    const bounds = staticRoadLayer.getBounds().extend(slopeLayer.getBounds())
    for (const marker of bySlopeId.values()) bounds.extend(marker.getLatLng())
    if (bounds.isValid()) instance.fitBounds(bounds, { padding: [24, 24] })

    map.current = instance
    lifelineRoads.current = roadRiskLayer
    polygons.current = slopeLayer
    hotspots.current = hotspotLayer
    hotspotMarkers.current = bySlopeId
    return () => {
      instance.remove()
      map.current = null
      lifelineRoads.current = null
      polygons.current = null
      hotspots.current = null
      hotspotMarkers.current.clear()
    }
  }, [data])

  useEffect(() => {
    if (!data) return
    const isDifference = mode === 'C_MINUS_A' || mode === 'D_MINUS_C'
    const maxRoadRisk = Math.max(
      0,
      ...data.lifeline_roads.features.map((feature) =>
        Math.abs(selectedRoadRisk(feature.properties, mode)),
      ),
    )
    lifelineRoads.current?.setStyle((feature) => {
      const value = selectedRoadRisk(feature?.properties as LifelineRoadProperties, mode)
      return {
        color: isDifference
          ? differenceColor(value, maxRoadRisk)
          : scoreColor(maxRoadRisk > 0 ? value / maxRoadRisk : 0),
      }
    })
    polygons.current?.setStyle((feature) => {
      const value = feature?.properties ? selectedScore(feature.properties, mode) : 0
      const fallback = feature?.properties.insar_coverage === 'prior_fallback'
      const hidden = observedOnly && fallback
      return {
        color: fallback ? '#dce4e8' : isDifference ? differenceColor(value, 1) : scoreColor(value),
        fillColor: isDifference ? differenceColor(value, 1) : scoreColor(value),
        opacity: hidden ? 0 : fallback ? 0.8 : 0.6,
        fillOpacity: hidden ? 0 : fallback ? 0.025 : 0.1,
      }
    })
    for (const feature of data.slopes.features) {
      const marker = hotspotMarkers.current.get(feature.properties.slope_id)
      if (marker) updateMarkerColor(marker, isDifference
        ? differenceColor(selectedScore(feature.properties, mode), 1)
        : scoreColor(selectedScore(feature.properties, mode)))
    }
  }, [data, mode, observedOnly])

  useEffect(() => {
    if (!data || !hotspots.current || !map.current) return
    hotspots.current.clearLayers()
    for (const feature of data.slopes.features) {
      if (observedOnly && feature.properties.insar_coverage === 'prior_fallback') continue
      const marker = hotspotMarkers.current.get(feature.properties.slope_id)
      if (marker) marker.addTo(hotspots.current)
    }
  }, [data, observedOnly])

  useEffect(() => {
    if (!focusSlopeId || !map.current) return
    const marker = hotspotMarkers.current.get(focusSlopeId)
    if (!marker) return
    if (hotspots.current && !map.current.hasLayer(hotspots.current)) {
      hotspots.current.addTo(map.current)
    }
    map.current.flyTo(marker.getLatLng(), Math.max(map.current.getZoom(), 12))
    marker.openPopup()
  }, [data, focusSlopeId, mode])

  return <div ref={element} className="map" role="application" aria-label="Interactive landslide hazard map" />
}
