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
  const slopeLayers = useRef<Map<string, L.Layer>>(new Map())

  useEffect(() => {
    if (!element.current || map.current) return

    const instance = L.map(element.current, { scrollWheelZoom: false })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(instance)

    const roads = L.geoJSON<RoadProperties>(data.roads, {
      style: (feature) => {
        const score = feature?.properties.hazard_max_100 ?? 0
        return { color: scoreColor(score / 100), weight: score >= 80 ? 3 : 2, opacity: 0.9 }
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

    const bySlopeId = new Map<string, L.Layer>()
    const slopeLayer = L.geoJSON<SlopeProperties>(data.slopes, {
      style: (feature) => ({
        color: scoreColor(feature?.properties[model] ?? 0),
        weight: 1.5,
        fillOpacity: 0.3,
      }),
      onEachFeature: (feature, layer) => {
        bySlopeId.set(feature.properties.slope_id, layer)
        if (layer instanceof L.Path) {
          const properties = feature.properties
          layer.bindPopup(popup(properties.label, [
            ['Slope ID', properties.slope_id],
            ...(['H_A', 'H_B', 'H_C', 'H_D'] as const).map((key) => [
              `${key} · ${MODEL_NAMES[key]}`,
              `${(properties[key] * 100).toFixed(1)} / 100`,
            ] as [string, string]),
            ['EGMS points', properties.egms_points.toLocaleString()],
            ['Mean velocity', properties.mean_velocity_mm_yr === null ? 'unavailable' : `${properties.mean_velocity_mm_yr.toFixed(2)} mm/year`],
          ]))
        }
      },
    })

    roads.addTo(instance)
    slopeLayer.addTo(instance)
    L.control.layers(undefined, { 'Road hazard': roads, 'Slope model': slopeLayer }).addTo(instance)
    const bounds = L.featureGroup([roads, slopeLayer]).getBounds()
    if (bounds.isValid()) instance.fitBounds(bounds, { padding: [24, 24] })

    map.current = instance
    slopes.current = slopeLayer
    slopeLayers.current = bySlopeId
    return () => {
      instance.remove()
      map.current = null
      slopes.current = null
      slopeLayers.current.clear()
    }
  }, [data])

  useEffect(() => {
    slopes.current?.setStyle((feature) => ({
      color: scoreColor(feature?.properties[model] ?? 0),
      weight: 1.5,
      fillOpacity: 0.3,
    }))
  }, [data, model])

  useEffect(() => {
    if (!focusSlopeId || !map.current) return
    const layer = slopeLayers.current.get(focusSlopeId)
    if (layer instanceof L.Polygon) {
      map.current.fitBounds(layer.getBounds(), { padding: [48, 48], maxZoom: 13 })
      layer.openPopup()
    }
  }, [data, focusSlopeId])

  return <div ref={element} className="map" role="application" aria-label="Interactive landslide hazard map" />
}
