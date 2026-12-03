import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { HazardModel, RiskMapData, RoadProperties, SlopeProperties } from './types'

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

function slopePopup(properties: SlopeProperties): HTMLElement {
  return popup(properties.label, [
    ['Slope ID', properties.slope_id],
    ...(['H_A', 'H_B', 'H_C', 'H_D'] as const).map((key) => [
      `${key} · ${MODEL_NAMES[key]}`,
      `${(properties[key] * 100).toFixed(1)} / 100`,
    ] as [string, string]),
    ['EGMS points', properties.egms_points.toLocaleString()],
    ['Mean velocity', properties.mean_velocity_mm_yr === null ? 'unavailable' : `${properties.mean_velocity_mm_yr.toFixed(2)} mm/year`],
  ])
}

export function RiskMap({
  data,
  model,
  focusSlopeId,
}: {
  data: RiskMapData
  model: HazardModel
  focusSlopeId?: string
}) {
  const element = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const slopes = useRef<L.GeoJSON<SlopeProperties> | null>(null)
  const hotspots = useRef<L.LayerGroup | null>(null)
  const hotspotMarkers = useRef<Map<string, L.CircleMarker>>(new Map())

  useEffect(() => {
    if (!element.current || map.current) return

    const instance = L.map(element.current, { scrollWheelZoom: false })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(instance)

    const roadCasing = L.geoJSON<RoadProperties>(data.roads, {
      style: { color: '#15212b', weight: 5, opacity: 0.9, lineCap: 'round' },
    })
    const roadRisk = L.geoJSON<RoadProperties>(data.roads, {
      style: (feature) => {
        const score = feature?.properties.hazard_max_100 ?? 0
        return { color: scoreColor(score / 100), weight: 2.8, opacity: 1, lineCap: 'round' }
      },
      onEachFeature: (feature, layer) => {
        if (layer instanceof L.Path) {
          const properties = feature.properties
          layer.bindPopup(popup(`Road segment ${properties.segment_id}`, [
            ['Peak adjacent-slope hazard', `${properties.hazard_max_100.toFixed(1)} / 100`],
            ['Mean adjacent-slope hazard', `${properties.hazard_mean_100.toFixed(1)} / 100`],
            ['Length', `${Math.round(properties.length_m)} m`],
            ['Adjacent slope units', String(properties.adjacent_slopes)],
          ]))
        }
      },
    })
    const roads = L.layerGroup([roadCasing, roadRisk])

    const bySlopeId = new Map<string, L.CircleMarker>()
    const hotspotLayer = L.layerGroup()
    for (const feature of data.slopes.features) {
      const properties = feature.properties
      const marker = L.circleMarker([properties.centroid_lat, properties.centroid_lon], {
        radius: 6,
        color: '#111b23',
        weight: 1.5,
        fillColor: scoreColor(properties.H_B),
        fillOpacity: 0.92,
      }).bindPopup(slopePopup(properties))
      bySlopeId.set(properties.slope_id, marker)
      marker.addTo(hotspotLayer)
    }

    const slopeLayer = L.geoJSON<SlopeProperties>(data.slopes, {
      style: (feature) => ({
        color: '#edf2ee',
        weight: 0.35,
        opacity: 0.55,
        fillColor: scoreColor(feature?.properties[model] ?? 0),
        fillOpacity: 0.1,
      }),
      onEachFeature: (feature, layer) => {
        if (layer instanceof L.Path) {
          layer.bindPopup(slopePopup(feature.properties))
        }
      },
    })

    roads.addTo(instance)
    hotspotLayer.addTo(instance)
    L.control.layers(undefined, {
      'Road-segment hazard': roads,
      'Slope score markers': hotspotLayer,
      'Detailed slope polygons': slopeLayer,
    }, { collapsed: false }).addTo(instance)
    const bounds = roadRisk.getBounds().extend(slopeLayer.getBounds())
    for (const marker of bySlopeId.values()) {
      bounds.extend(marker.getLatLng())
    }
    if (bounds.isValid()) instance.fitBounds(bounds, { padding: [24, 24] })

    map.current = instance
    slopes.current = slopeLayer
    hotspots.current = hotspotLayer
    hotspotMarkers.current = bySlopeId
    return () => {
      instance.remove()
      map.current = null
      slopes.current = null
      hotspots.current = null
      hotspotMarkers.current.clear()
    }
  }, [data])

  useEffect(() => {
    slopes.current?.setStyle((feature) => ({
      color: '#edf2ee',
      weight: 0.35,
      opacity: 0.55,
      fillColor: scoreColor(feature?.properties[model] ?? 0),
      fillOpacity: 0.1,
    }))
    for (const feature of data.slopes.features) {
      const marker = hotspotMarkers.current.get(feature.properties.slope_id)
      marker?.setStyle({ fillColor: scoreColor(feature.properties[model]) })
    }
  }, [data, model])

  useEffect(() => {
    if (!focusSlopeId || !map.current) return
    const marker = hotspotMarkers.current.get(focusSlopeId)
    if (marker) {
      if (hotspots.current && !map.current.hasLayer(hotspots.current)) {
        hotspots.current.addTo(map.current)
      }
      map.current.flyTo(marker.getLatLng(), Math.max(map.current.getZoom(), 12))
      marker.openPopup()
    }
  }, [data, focusSlopeId, model])

  return <div ref={element} className="map" role="application" aria-label="Interactive landslide hazard map" />
}
