import { useEffect, useMemo, useState } from 'react'
import { getBackendVersion, getRiskMap } from './api'
import { RiskMap } from './components'
import type { HazardModel, RiskMapData, SlopeProperties } from './types'
import './App.css'

const MODELS: Array<{ id: HazardModel; label: string; detail: string }> = [
  { id: 'H_A', label: 'A · Terrain', detail: 'Geomorphology susceptibility' },
  { id: 'H_B', label: 'B · InSAR', detail: 'Mean ground velocity' },
  { id: 'H_C', label: 'C · Change', detail: 'Velocity change and seasonality' },
  { id: 'H_D', label: 'D · Rainfall', detail: 'Rainfall and displacement relation' },
]

function score(feature: { properties: SlopeProperties }, model: HazardModel): number {
  return feature.properties[model]
}

function App() {
  const [data, setData] = useState<RiskMapData>()
  const [model, setModel] = useState<HazardModel>('H_B')
  const [focusSlopeId, setFocusSlopeId] = useState<string>()
  const [version, setVersion] = useState('')
  const [error, setError] = useState<string>()

  useEffect(() => {
    getRiskMap()
      .then(setData)
      .catch((cause: Error) => setError(cause.message))
    getBackendVersion().then(setVersion).catch(() => undefined)
  }, [])

  const rankedSlopes = useMemo(() => {
    if (!data) return []
    return [...data.slopes.features].sort((a, b) => score(b, model) - score(a, model))
  }, [data, model])

  const summary = useMemo(() => {
    if (!data) return undefined
    const highRiskSlopes = rankedSlopes.filter((feature) => score(feature, model) >= 0.7).length
    const meanScore = rankedSlopes.reduce((total, feature) => total + score(feature, model), 0) / rankedSlopes.length
    return {
      slopes: rankedSlopes.length,
      highRiskSlopes,
      roads: data.roads.features.length,
      egmsPoints: rankedSlopes.reduce((total, feature) => total + feature.properties.egms_points, 0),
      meanScore,
    }
  }, [data, model, rankedSlopes])

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">R</div>
          <div>
            <p className="eyebrow">ROSPIN · BICAZ LIFELINE</p>
            <h1>DN15 Landslide Risk Explorer</h1>
            <p className="subtitle">Ground movement, terrain and road exposure around Bicaz Lake, Romania</p>
          </div>
        </div>
        <span className="version">API {version ? version.slice(0, 7) : '…'}</span>
      </header>

      <section className="model-bar" aria-label="Hazard model">
        <div>
          <p className="eyebrow">MAP LAYER</p>
          <strong>Choose a hazard model</strong>
        </div>
        <div className="model-options">
          {MODELS.map((item) => (
            <button
              key={item.id}
              className={`model-option ${model === item.id ? 'active' : ''}`}
              onClick={() => setModel(item.id)}
              aria-pressed={model === item.id}
            >
              <span>{item.label}</span>
              <small>{item.detail}</small>
            </button>
          ))}
        </div>
      </section>

      {error && <p className="error" role="alert">Could not load risk map: {error}</p>}
      {!data && !error && <div className="loading">Loading the Bicaz study area…</div>}

      {data && summary && (
        <>
          <section className="summary" aria-label="Study area summary">
            <article className="metric"><span>Slope units</span><strong>{summary.slopes}</strong><small>with model scores</small></article>
            <article className="metric"><span>High hazard</span><strong>{summary.highRiskSlopes}</strong><small>units scoring ≥ 0.70</small></article>
            <article className="metric"><span>Road segments</span><strong>{summary.roads}</strong><small>geomorphology assessment</small></article>
            <article className="metric"><span>Mean {model}</span><strong>{(summary.meanScore * 100).toFixed(1)}</strong><small>out of 100</small></article>
            <article className="metric"><span>EGMS points</span><strong>{summary.egmsPoints.toLocaleString()}</strong><small>supporting observations</small></article>
          </section>

          <main className="content-grid">
            <section className="map-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">STUDY AREA</p>
                  <h2>{data.metadata.study_area}</h2>
                </div>
                <span className="map-status">PRELIMINARY</span>
              </div>
              <p className="map-help">
                Colored lines show road-segment hazard; circles mark slope-model locations.
                Use the map layers to reveal detailed source polygons.
              </p>
              <RiskMap data={data} model={model} focusSlopeId={focusSlopeId} />
              <div className="legend" aria-label="Map score legend">
                <span><i className="low" />Low · &lt;30</span>
                <span><i className="medium" />Moderate · 30–49</span>
                <span><i className="high" />Elevated · 50–69</span>
                <span><i className="very-high" />High · ≥70</span>
              </div>
            </section>

            <aside className="ranking-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">MODEL {model}</p>
                  <h2>Highest-scoring slopes</h2>
                </div>
              </div>
              <p className="muted">Select a slope to zoom to it on the map.</p>
              <ol className="ranking-list">
                {rankedSlopes.slice(0, 8).map((feature, index) => {
                  const properties = feature.properties
                  const value = score(feature, model)
                  return (
                    <li key={properties.slope_id}>
                      <button
                        className={`ranking-item ${focusSlopeId === properties.slope_id ? 'selected' : ''}`}
                        onClick={() => setFocusSlopeId(properties.slope_id)}
                      >
                        <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                        <span className="rank-info">
                          <strong>{properties.label}</strong>
                          <small>{properties.egms_points.toLocaleString()} EGMS points · {properties.slope_id}</small>
                        </span>
                        <span className="score" style={{ color: value >= 0.7 ? '#ef7770' : value >= 0.5 ? '#e8a05f' : '#e5c76a' }}>
                          {(value * 100).toFixed(0)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </aside>
          </main>

          <section className="notice">
            <strong>Interpret with care.</strong> {data.metadata.note}
          </section>
          <footer>
            {data.metadata.sources} · Map tiles © OpenStreetMap contributors · Snapshot from the RealizeX3 research project.
          </footer>
        </>
      )}
    </div>
  )
}

export default App
