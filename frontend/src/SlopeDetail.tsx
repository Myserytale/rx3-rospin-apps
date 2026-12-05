import type { SlopeDetail as SlopeDetailData, SlopeProperties } from './types'

function formatValue(value: number | null, suffix = '', digits = 2): string {
  return value === null ? 'unavailable' : `${value.toFixed(digits)}${suffix}`
}

function chartCoordinates(detail: SlopeDetailData) {
  const { points } = detail
  const width = 720
  const height = 250
  const left = 46
  const right = 46
  const top = 18
  const bottom = 34
  const plotWidth = width - left - right
  const plotHeight = height - top - bottom
  const displacement = points.map((point) => point.displacement_mm)
  const rainfall = points.map((point) => point.rain_cum_30d_mm)
  const minDisplacement = Math.min(...displacement)
  const maxDisplacement = Math.max(...displacement)
  const maxRainfall = Math.max(...rainfall, 1)
  const x = (index: number) => left + (index / Math.max(points.length - 1, 1)) * plotWidth
  const yDisplacement = (value: number) =>
    top + (1 - (value - minDisplacement) / Math.max(maxDisplacement - minDisplacement, 1)) * plotHeight
  const yRainfall = (value: number) => top + (1 - value / maxRainfall) * plotHeight
  const line = (values: number[], y: (value: number) => number) =>
    values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ')
  const firstYear = points[0]?.date.slice(0, 4)
  const lastYear = points[points.length - 1]?.date.slice(0, 4)
  const changepointIndex = detail.changepoint_date
    ? points.findIndex((point) => point.date >= detail.changepoint_date!)
    : -1

  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    plotWidth,
    plotHeight,
    displacementLine: line(displacement, yDisplacement),
    rainfallLine: line(rainfall, yRainfall),
    minDisplacement,
    maxDisplacement,
    maxRainfall,
    firstYear,
    lastYear,
    changepointX: changepointIndex >= 0 ? x(changepointIndex) : null,
  }
}

export function SlopeDetail({
  slope,
  detail,
  onClose,
}: {
  slope: SlopeProperties
  detail?: SlopeDetailData
  onClose: () => void
}) {
  const chart = detail && detail.points.length > 0 ? chartCoordinates(detail) : undefined
  const changepointX = chart?.changepointX
  const changepointDate = detail?.changepoint_date ?? slope.changepoint_date
  const deltaVelocity = detail?.delta_velocity_mm_yr ?? slope.delta_velocity_mm_yr
  const peakWtc = detail?.peak_wtc ?? slope.peak_wtc
  const dominantLag = detail?.dominant_lag_days ?? slope.dominant_lag_days
  const isLosSeries = detail?.displacement_product === 'L2B_LOS'

  return (
    <section className="detail-panel" aria-label={`Time series for ${slope.label}`}>
      <div className="panel-heading">
        <div>
          <p className="eyebrow">SLOPE DETAIL · {slope.slope_id}</p>
          <h2>{slope.label}</h2>
        </div>
        <button className="secondary-button" onClick={onClose}>Close</button>
      </div>
      <div className="detail-stats">
        <span>Changepoint <strong>{changepointDate ?? 'not detected'}</strong></span>
        <span>Δ velocity <strong>{formatValue(deltaVelocity, ' mm/year')}</strong></span>
        <span>Peak WTC <strong>{formatValue(peakWtc, '', 3)}</strong></span>
        <span>Rainfall lag <strong>{formatValue(dominantLag, ' days', 1)}</strong></span>
      </div>
      {chart ? (
        <>
          <svg
            className="timeseries-chart"
            viewBox={`0 0 ${chart.width} ${chart.height}`}
            role="img"
            aria-label={`2020 to 2025 ${isLosSeries ? 'relative LOS displacement' : 'relative 2D displacement'} and 30-day rainfall for ${slope.label}`}
          >
            <line
              x1={chart.left}
              y1={chart.top + chart.plotHeight}
              x2={chart.width - chart.right}
              y2={chart.top + chart.plotHeight}
              className="chart-axis"
            />
            <line
              x1={chart.left}
              y1={chart.top}
              x2={chart.left}
              y2={chart.top + chart.plotHeight}
              className="chart-axis"
            />
            {changepointX !== null && changepointX !== undefined && (
              <>
                <line
                  x1={changepointX}
                  y1={chart.top}
                  x2={changepointX}
                  y2={chart.top + chart.plotHeight}
                  className="chart-changepoint"
                />
                <text
                  x={changepointX > chart.width - 140 ? changepointX - 5 : changepointX + 5}
                  y={chart.top + 12}
                  textAnchor={changepointX > chart.width - 140 ? 'end' : 'start'}
                  className="chart-annotation"
                >
                  Changepoint
                </text>
              </>
            )}
            <polyline points={chart.displacementLine} className="chart-displacement" />
            <polyline points={chart.rainfallLine} className="chart-rainfall" />
            <text x={chart.left} y={chart.height - 8} className="chart-label">{chart.firstYear}</text>
            <text x={chart.width - chart.right} y={chart.height - 8} textAnchor="end" className="chart-label">
              {chart.lastYear}
            </text>
            <text x={chart.left} y={12} className="chart-label">
              {chart.minDisplacement.toFixed(1)} to {chart.maxDisplacement.toFixed(1)} mm
            </text>
            <text x={chart.width - chart.right} y={12} textAnchor="end" className="chart-label">
              0 to {chart.maxRainfall.toFixed(0)} mm / 30 d
            </text>
          </svg>
          <div className="chart-legend">
            <span><i className="displacement-key" />{isLosSeries ? 'Relative LOS displacement' : 'Relative 2D displacement'}</span>
            <span><i className="rainfall-key" />ERA5-Land cumulative rainfall (30 days)</span>
          </div>
          <p className="detail-footnote">
            {isLosSeries
              ? 'EGMS L2B relative LOS displacement is measured from the first acquisition; rainfall is backward-looking and aligned to the track dates.'
              : 'EGMS L3 along-motion displacement is relative to the first acquisition; rainfall is backward-looking and sampled at Sentinel-1 revisit dates.'}
          </p>
        </>
      ) : (
        <p className="muted">No pre-exported time series is available for this slope.</p>
      )}
    </section>
  )
}
