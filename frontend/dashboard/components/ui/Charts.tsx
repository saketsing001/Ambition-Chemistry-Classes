'use client'

import { useState } from 'react'

export interface PairedBarDatum {
  key: string
  label: string
  /** Primary metric value (0–100 when percentage). Null means unavailable / no eligible denominator. */
  primary: number | null
  /** Secondary metric value (0–100 when percentage). Null means unavailable / no eligible denominator. */
  secondary: number | null
  /** Optional detail lines for tooltips & accessible table alternative (e.g., "14 / 18 present"). */
  primaryDetail?: string
  secondaryDetail?: string
}

export interface PairedBarChartProps {
  title?: string
  subtitle?: string
  primaryLabel: string
  secondaryLabel: string
  data: PairedBarDatum[]
  unit?: string
  maxValue?: number
  emptyMessage?: string
  allowTableToggle?: boolean
}

function clampPercent(value: number, maxValue: number): number {
  if (!Number.isFinite(value) || maxValue <= 0) return 0
  return Math.max(0, Math.min(100, (value / maxValue) * 100))
}

function formatMetric(value: number | null, unit: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return `${Math.round(value)}${unit}`
}

export function PairedBarChart({
  title,
  subtitle,
  primaryLabel,
  secondaryLabel,
  data,
  unit = '%',
  maxValue = 100,
  emptyMessage = 'No trend data is available for this period yet.',
  allowTableToggle = true,
}: PairedBarChartProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [showTable, setShowTable] = useState(false)

  const hasAnyPoints = data.length > 0
  const hasUnavailable = data.some(
    (item) =>
      item.primary === null ||
      item.primary === undefined ||
      !Number.isFinite(item.primary) ||
      item.secondary === null ||
      item.secondary === undefined ||
      !Number.isFinite(item.secondary),
  )

  return (
    <div>
      <div className="amb-chart-header">
        <div>
          {title ? <h2 className="amb-card-title">{title}</h2> : null}
          <div className="amb-chart-legend" aria-hidden="true">
            <span className="amb-chart-legend-item">
              <span className="amb-chart-swatch" style={{ background: 'var(--brand-primary)' }} />
              <span>{primaryLabel}</span>
            </span>
            <span className="amb-chart-legend-item">
              <span className="amb-chart-swatch" style={{ background: 'var(--brand-periwinkle)' }} />
              <span>{secondaryLabel}</span>
            </span>
            {hasUnavailable ? (
              <span className="amb-chart-legend-item">
                <span className="amb-chart-swatch amb-chart-swatch--unavailable" />
                <span>No eligible data</span>
              </span>
            ) : null}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {subtitle ? (
            <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-secondary)' }}>
              {subtitle}
            </span>
          ) : null}
          {allowTableToggle && hasAnyPoints ? (
            <button
              type="button"
              className="amb-btn amb-btn--link amb-btn--sm"
              onClick={() => setShowTable((prev) => !prev)}
              aria-expanded={showTable}
            >
              {showTable ? 'Show chart' : 'View table'}
            </button>
          ) : null}
        </div>
      </div>

      {!hasAnyPoints ? (
        <div className="amb-state amb-state--compact">
          <p className="amb-state-description">{emptyMessage}</p>
        </div>
      ) : (
        <div className="amb-chart-body">
          {!showTable ? (
            <div
              className="amb-paired-chart"
              role="img"
              aria-label={`${title ?? 'Comparison chart'}: ${primaryLabel} and ${secondaryLabel} across ${data.length} periods. Use tab or the View table button for exact values.`}
              style={{
                gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`,
              }}
            >
              {data.map((item) => {
                const isActive = activeKey === item.key
                const primaryFormatted = formatMetric(item.primary, unit)
                const secondaryFormatted = formatMetric(item.secondary, unit)
                const primaryHeight =
                  item.primary === null ? 0 : clampPercent(item.primary, maxValue)
                const secondaryHeight =
                  item.secondary === null ? 0 : clampPercent(item.secondary, maxValue)

                const groupAriaLabel = [
                  item.label,
                  `${primaryLabel} ${item.primary === null ? 'unavailable' : primaryFormatted}${item.primaryDetail ? ` (${item.primaryDetail})` : ''}`,
                  `${secondaryLabel} ${item.secondary === null ? 'unavailable' : secondaryFormatted}${item.secondaryDetail ? ` (${item.secondaryDetail})` : ''}`,
                ].join(', ')

                return (
                  <div
                    key={item.key}
                    className="amb-bar-group"
                    tabIndex={0}
                    role="group"
                    aria-label={groupAriaLabel}
                    onMouseEnter={() => setActiveKey(item.key)}
                    onMouseLeave={() => setActiveKey((curr) => (curr === item.key ? null : curr))}
                    onFocus={() => setActiveKey(item.key)}
                    onBlur={() => setActiveKey((curr) => (curr === item.key ? null : curr))}
                  >
                    {isActive ? (
                      <div className="amb-chart-tooltip" role="tooltip">
                        <div className="amb-chart-tooltip-title">{item.label}</div>
                        <div className="amb-chart-tooltip-row">
                          <span>{primaryLabel}</span>
                          <strong>
                            {item.primary === null ? 'Unavailable' : primaryFormatted}
                            {item.primaryDetail ? ` · ${item.primaryDetail}` : ''}
                          </strong>
                        </div>
                        <div className="amb-chart-tooltip-row">
                          <span>{secondaryLabel}</span>
                          <strong>
                            {item.secondary === null ? 'Unavailable' : secondaryFormatted}
                            {item.secondaryDetail ? ` · ${item.secondaryDetail}` : ''}
                          </strong>
                        </div>
                      </div>
                    ) : null}

                    <div className="amb-bar-track" aria-hidden="true">
                      <div className="amb-bar-col">
                        <span
                          className={
                            item.primary === null
                              ? 'amb-bar-value-label amb-bar-value-label--unavailable'
                              : 'amb-bar-value-label'
                          }
                        >
                          {primaryFormatted}
                        </span>
                        <div
                          className={[
                            'amb-bar',
                            item.primary === null
                              ? 'amb-bar--unavailable'
                              : item.primary === 0
                                ? 'amb-bar--primary amb-bar--zero'
                                : 'amb-bar--primary',
                          ].join(' ')}
                          style={
                            item.primary === null
                              ? undefined
                              : { height: item.primary === 0 ? '3px' : `${Math.max(4, primaryHeight * 0.78)}%` }
                          }
                        />
                      </div>
                      <div className="amb-bar-col">
                        <span
                          className={
                            item.secondary === null
                              ? 'amb-bar-value-label amb-bar-value-label--unavailable'
                              : 'amb-bar-value-label'
                          }
                        >
                          {secondaryFormatted}
                        </span>
                        <div
                          className={[
                            'amb-bar',
                            item.secondary === null
                              ? 'amb-bar--unavailable'
                              : item.secondary === 0
                                ? 'amb-bar--secondary amb-bar--zero'
                                : 'amb-bar--secondary',
                          ].join(' ')}
                          style={
                            item.secondary === null
                              ? undefined
                              : {
                                  height:
                                    item.secondary === 0
                                      ? '3px'
                                      : `${Math.max(4, secondaryHeight * 0.78)}%`,
                                }
                          }
                        />
                      </div>
                    </div>

                    <span className="amb-bar-axis-label">{item.label}</span>
                  </div>
                )
              })}
            </div>
          ) : null}

          <div className={showTable ? 'amb-table-wrap' : 'sr-only'}>
            <table className="amb-table amb-table--compact">
              <caption>
                {title ? `${title} data table` : `${primaryLabel} and ${secondaryLabel} data table`}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  <th scope="col" className="amb-cell-num">
                    {primaryLabel}
                  </th>
                  <th scope="col" className="amb-cell-num">
                    {secondaryLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.map((item) => (
                  <tr key={item.key}>
                    <td>{item.label}</td>
                    <td className="amb-cell-num">
                      {item.primary === null
                        ? 'Unavailable'
                        : `${Math.round(item.primary)}${unit}`}
                      {item.primaryDetail ? ` (${item.primaryDetail})` : ''}
                    </td>
                    <td className="amb-cell-num">
                      {item.secondary === null
                        ? 'Unavailable'
                        : `${Math.round(item.secondary)}${unit}`}
                      {item.secondaryDetail ? ` (${item.secondaryDetail})` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

export interface MetricBarProps {
  value: number | null
  max?: number
  tone?: 'blue' | 'sage' | 'amber' | 'error' | 'violet'
  label: string
}

export function MetricBar({
  value,
  max = 100,
  tone = 'blue',
  label,
}: MetricBarProps) {
  const isAvailable = value !== null && value !== undefined && Number.isFinite(value)
  const pct = isAvailable ? clampPercent(value, max) : 0

  return (
    <div
      className="amb-metric-bar-track"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={isAvailable ? Math.round(value) : undefined}
      aria-valuetext={isAvailable ? `${Math.round(value)}%` : 'Unavailable'}
    >
      {isAvailable ? (
        <div
          className={`amb-metric-bar-fill amb-metric-bar-fill--${tone}`}
          style={{ width: `${pct}%` }}
        />
      ) : null}
    </div>
  )
}

export interface ProgressRingProps {
  value: number | null
  size?: number
  strokeWidth?: number
  label: string
  centerValue?: string
  centerSublabel?: string
  tone?: 'blue' | 'sage' | 'amber' | 'error'
}

export function ProgressRing({
  value,
  size = 96,
  strokeWidth = 8,
  label,
  centerValue,
  centerSublabel,
  tone = 'blue',
}: ProgressRingProps) {
  const isAvailable = value !== null && value !== undefined && Number.isFinite(value)
  const clamped = isAvailable ? clampPercent(value, 100) : 0
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - clamped / 100)

  const strokeColor =
    tone === 'sage'
      ? 'var(--status-success)'
      : tone === 'amber'
        ? '#c78b24'
        : tone === 'error'
          ? 'var(--status-error)'
          : 'var(--brand-primary)'

  return (
    <div
      className="amb-progress-ring"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label}: ${isAvailable ? `${Math.round(clamped)}%` : 'Unavailable'}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--bg-neutral)"
          strokeWidth={strokeWidth}
        />
        {isAvailable ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </svg>
      <div className="amb-progress-ring-label" aria-hidden="true">
        <span className="amb-progress-ring-value">
          {centerValue ?? (isAvailable ? `${Math.round(clamped)}%` : '—')}
        </span>
        {centerSublabel ? (
          <span className="amb-progress-ring-sub">{centerSublabel}</span>
        ) : null}
      </div>
    </div>
  )
}
