import { useCallback, useEffect, useMemo, useState } from 'react'
import { getBackendVersion, getRiskMap } from './api'
import { RiskMap } from './components'
import { SlopeDetail } from './SlopeDetail'
import type { HazardModel, MapMode, RiskMapData, SlopeProperties } from './types'
import './App.css'

const MODES: Array<{ id: MapMode; label: string; detail: string }> = [
  { id: 'H_A', label: 'A · Terrain', detail: 'Geomorphology susceptibility' },
  { id: 'H_B', label: 'B · InSAR', detail: 'Mean ground velocity' },
  { id: 'H_C', label: 'C · Change', detail: 'Velocity change and seasonality' },
  { id: 'H_D', label: 'D · Rainfall', detail: 'Rainfall and displacement relation' },
  { id: 'C_MINUS_A', label: 'C − A', detail: 'Dynamics vs static terrain' },
  { id: 'D_MINUS_C', label: 'D − C', detail: 'Rainfall coupling vs trend breaks' },
]

const MODEL_NAMES: Record<HazardModel, string> = {
  H_A: 'Terrain',
  H_B: 'InSAR',
  H_C: 'Change',
  H_D: 'Rainfall',
}

function score(properties: SlopeProperties, mode: MapMode): number {
  if (mode === 'C_MINUS_A') return properties.H_C - properties.H_A
  if (mode === 'D_MINUS_C') return properties.H_D - properties.H_C
  return properties[mode]
}

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value)
  return `"${text.replaceAll('"', '""')}"`
}

function downloadSlopes(data: RiskMapData, mode: MapMode) {
  const header = [
    'slope_id',
    'label',
    'insar_coverage',
    'egms_l3_points',
    'egms_l2b_points',
    'mean_velocity_mm_yr',
    'changepoint_date',
    'delta_velocity_mm_yr',
    'peak_wtc',
    'dominant_lag_days',
    'H_A',
    'H_B',
    'H_C',
    'H_D',
    'selected_mode',
    'selected_score',
  ]
  const rows = data.slopes.features.map(({ properties }) => [
    properties.slope_id,
    properties.label,
    properties.insar_coverage,
    properties.l3_points,
    properties.l2b_points,
    properties.mean_velocity_mm_yr,
    properties.changepoint_date,
    properties.delta_velocity_mm_yr,
    properties.peak_wtc,
    properties.dominant_lag_days,
    properties.H_A,
    properties.H_B,
    properties.H_C,
    properties.H_D,
    mode,
    score(properties, mode),
  ])
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `dn15-slopes-${mode.toLowerCase()}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function App() {
  const [data, setData] = useState<RiskMapData>()
  const [mode, setMode] = useState<MapMode>('H_B')
  const [focusSlopeId, setFocusSlopeId] = useState<string>()
  const [observedOnly, setObservedOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [version, setVersion] = useState('')
  const [error, setError] = useState<string>()
  const isDifference = mode === 'C_MINUS_A' || mode === 'D_MINUS_C'

  useEffect(() => {
    getRiskMap()
      .then(setData)
      .catch((cause: Error) => setError(cause.message))
    getBackendVersion().then(setVersion).catch(() => undefined)
  }, [])

  const selectSlope = useCallback((slopeId: string) => setFocusSlopeId(slopeId), [])

  const rankedSlopes = useMemo(() => {
    if (!data) return []
    return [...data.slopes.features].sort(
      (a, b) => score(b.properties, mode) - score(a.properties, mode),
    )
  }, [data, mode])

  const visibleSlopes = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    return rankedSlopes.filter(({ properties }) => {
      if (observedOnly && properties.insar_coverage === 'prior_fallback') return false
      return !normalizedQuery
        || properties.label.toLocaleLowerCase().includes(normalizedQuery)
        || properties.slope_id.includes(normalizedQuery)
    })
  }, [observedOnly, query, rankedSlopes])

  const summary = useMemo(() => {
    if (!data || rankedSlopes.length === 0) return undefined
    const values = rankedSlopes.map(({ properties }) => score(properties, mode))
    const shiftThreshold = isDifference ? 0.1 : 0.7
    const highCount = values.filter((value) => value >= shiftThreshold).length
    const mean = values.reduce((total, value) => total + value, 0) / values.length
    return {
      slopes: rankedSlopes.length,
      highCount,
      roads: data.roads.features.length,
      rankedEdges: data.lifeline_roads.features.length,
      mean,
      observed: rankedSlopes.filter(({ properties }) => properties.insar_coverage !== 'prior_fallback').length,
    }
  }, [data, isDifference, mode, rankedSlopes])

  const selectedSlope = data?.slopes.features.find(
    ({ properties }) => properties.slope_id === focusSlopeId,
  )
  const modeName = MODES.find((item) => item.id === mode)?.label ?? mode
  const shiftThreshold = isDifference ? 0.1 : 0.7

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
        <div className="mode-heading">
          <p className="eyebrow">MAP LAYER</p>
          <strong>Choose a model or compare two</strong>
        </div>
        <div className="model-options">
          {MODES.map((item) => (
            <button
              key={item.id}
              className={`model-option ${mode === item.id ? 'active' : ''} ${item.id.includes('MINUS') ? 'difference-option' : ''}`}
              onClick={() => setMode(item.id)}
              aria-pressed={mode === item.id}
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
            <article className="metric"><span>Slope units</span><strong>{summary.slopes}</strong><small>{summary.observed} with EGMS observations</small></article>
            <article className="metric">
              <span>{isDifference ? 'Positive model shifts' : 'High hazard'}</span>
              <strong>{summary.highCount}</strong>
              <small>{isDifference ? `units with Δ ≥ +${shiftThreshold.toFixed(2)}` : 'units scoring ≥ 0.70'}</small>
            </article>
            <article className="metric"><span>Geomorphology segments</span><strong>{summary.roads}</strong><small>static baseline layer</small></article>
            <article className="metric">
              <span>{isDifference ? modeName : `Mean ${mode}`}</span>
              <strong>{isDifference ? `${summary.mean >= 0 ? '+' : ''}${summary.mean.toFixed(2)}` : (summary.mean * 100).toFixed(1)}</strong>
              <small>{isDifference ? 'model-score difference' : 'out of 100'}</small>
            </article>
            <article className="metric"><span>LII-ranked links</span><strong>{summary.rankedEdges}</strong><small>{data.metadata.road_risk_status === 'preview' ? 'P3 preview coverage' : 'ranked network links'}</small></article>
          </section>

          <main className="content-grid">
            <section className="map-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">STUDY AREA</p>
                  <h2>{data.metadata.study_area}</h2>
                </div>
                <span className={`map-status ${data.metadata.road_risk_status === 'preview' ? 'preview-status' : ''}`}>
                  {data.metadata.road_risk_status === 'preview' ? 'LII PREVIEW' : 'RANKED'}
                </span>
              </div>
              <p className="map-help">
                {isDifference
                  ? `Diverging colors show ${mode.replace('_MINUS_', ' − ')} differences: blue is negative, red is positive.`
                  : `Slope units and LII-ranked road links use ${mode}; the separate 708-segment geomorphology layer remains static.`}
                {' '}Switch basemaps or layers from the map control; scroll to zoom.
              </p>
              <RiskMap
                data={data}
                mode={mode}
                focusSlopeId={focusSlopeId}
                observedOnly={observedOnly}
                onSlopeSelect={selectSlope}
              />
              <div className="legend" aria-label="Map legend">
                {isDifference ? (
                  <>
                    <span className="legend-title">Model difference</span>
                    <span><i className="difference-negative" />Lower in first model</span>
                    <span><i className="difference-neutral" />Similar</span>
                    <span><i className="difference-positive" />Higher in first model</span>
                  </>
                ) : (
                  <>
                    <span className="legend-title">Slope hazard score</span>
                    <span><i className="low" />Low · &lt;30</span>
                    <span><i className="medium" />Moderate · 30–49</span>
                    <span><i className="high" />Elevated · 50–69</span>
                    <span><i className="very-high" />High · ≥70</span>
                  </>
                )}
              </div>
              <p className="risk-legend-note">LII-weighted link colors show relative rank within the current model.</p>
              <div className="coverage-legend">
                <span><i className="coverage-dot observed-dot" />L3 2D observed</span>
                <span><i className="coverage-dot l2b-dot" />L2B ~20 m densified</span>
                <span><i className="coverage-dot fallback-dot" />Canopy-occluded prior</span>
                <span><i className="coverage-dot impact-dot" />Historical impact · red ≥3 mm/year</span>
              </div>
            </section>

            <aside className="ranking-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">MODEL {mode}</p>
                  <h2>All slope units</h2>
                </div>
                <button className="secondary-button" onClick={() => downloadSlopes(data, mode)}>
                  Download CSV
                </button>
              </div>
              <div className="slope-tools">
                <label className="search-label">
                  <span className="sr-only">Search slopes</span>
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search name or slope ID"
                  />
                </label>
                <button
                  className={`filter-chip ${observedOnly ? 'selected' : ''}`}
                  onClick={() => setObservedOnly((value) => !value)}
                  aria-pressed={observedOnly}
                >
                  {observedOnly ? `EGMS observed (${summary.observed})` : `All slopes (${summary.slopes})`}
                </button>
              </div>
              <p className="muted">{visibleSlopes.length} shown · sorted by {modeName}; select a row to inspect.</p>
              <div className="slope-table-wrap">
                <table className="slope-table">
                  <thead>
                    <tr><th>#</th><th>Slope unit</th><th>Coverage</th><th>{mode}</th></tr>
                  </thead>
                  <tbody>
                    {visibleSlopes.map(({ properties }, index) => {
                      const value = score(properties, mode)
                      const coverage = properties.insar_coverage === 'prior_fallback'
                        ? 'Prior'
                        : properties.insar_coverage === 'egms_l2b_densified' ? 'L2B' : 'L3'
                      return (
                        <tr key={properties.slope_id}>
                          <td className="table-rank">{String(index + 1).padStart(2, '0')}</td>
                          <td>
                            <button
                              className={`table-slope ${focusSlopeId === properties.slope_id ? 'selected' : ''}`}
                              onClick={() => selectSlope(properties.slope_id)}
                            >
                              <strong>{properties.label}</strong>
                              <small>ID {properties.slope_id} · L3 {properties.l3_points.toLocaleString()} / L2B {properties.l2b_points.toLocaleString()}</small>
                            </button>
                          </td>
                          <td><span className={`coverage-tag coverage-${coverage.toLowerCase()}`}>{coverage}</span></td>
                          <td className="table-score">{isDifference ? `${value >= 0 ? '+' : ''}${value.toFixed(2)}` : (value * 100).toFixed(0)}</td>
                        </tr>
                      )
                    })}
                    {visibleSlopes.length === 0 && (
                      <tr><td colSpan={4} className="empty-row">No slopes match the current search.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </aside>
          </main>

          {selectedSlope && (
            <SlopeDetail
              slope={selectedSlope.properties}
              detail={data.slope_details[focusSlopeId ?? '']}
              onClose={() => setFocusSlopeId(undefined)}
            />
          )}

          <section className="validation-panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">HISTORICAL CHECK · {data.metadata.historical_impact_count} IMPACTS</p>
                <h2>Model scores vs. Cimpoeșu et al. (2025) reported impacts</h2>
              </div>
              <span className="validation-caveat">Exploratory · not independent holdout validation</span>
            </div>
            <div className="validation-grid">
              {data.metadata.historical_validation_models.map((item) => (
                <article className={`validation-metric ${item.model === mode ? 'validation-active' : ''}`} key={item.model}>
                  <strong>{item.model} · {MODEL_NAMES[item.model]}</strong>
                  <span>AUC <b>{item.roc_auc?.toFixed(3) ?? '—'}</b></span>
                  <span>Top-6 impact capture <b>{item.top6_impact_capture_pct?.toFixed(1) ?? '—'}%</b></span>
                </article>
              ))}
            </div>
            <p className="validation-footnote">
              The historical points can be enabled from the map layer control and are colored by
              post-rehabilitation EGMS L2B creep (&lt;3 vs. ≥3 mm/year). Results use the {data.metadata.historical_validation_scope} scoring table.
            </p>
          </section>

          <section className="notice">
            <strong>Interpret with care.</strong> {data.metadata.note}
            <span className="source-note">Road-risk source: {data.metadata.road_risk_source}</span>
          </section>
          <footer>
            {data.metadata.sources} · Basemap credits are shown on-map · Snapshot from the RealizeX3 research project.
          </footer>
        </>
      )}
    </div>
  )
}

export default App
