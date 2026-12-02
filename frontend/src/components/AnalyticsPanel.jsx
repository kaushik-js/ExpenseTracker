import React, { useState } from 'react'
import { useCurrency } from '../context/CurrencyContext'

const PALETTE = [
  '#4f46e5',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
  '#ef4444',
  '#14b8a6',
  '#f97316',
]

function formatCompact(num, symbol) {
  const abs = Math.abs(num)
  if (abs >= 1_000_000) return `${symbol}${(num / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${symbol}${(num / 1_000).toFixed(1)}k`
  return `${symbol}${num.toFixed(0)}`
}

export default function AnalyticsPanel({ data, granularity, txType }) {
  const { currencySymbol, formatAmount } = useCurrency()
  const [hoveredBarIdx, setHoveredBarIdx] = useState(null)
  const [hoveredCatIdx, setHoveredCatIdx] = useState(null)

  if (!data) return null

  const timeSeries = data.time_series || []
  const categories = data.category_breakdown || []
  const accounts = data.account_breakdown || []
  const kpis = data.kpis || {}

  // --- 1. Cashflow Grouped Bar Chart Geometry ---
  const chartWidth = 480
  const chartHeight = 220
  const padLeft = 52
  const padRight = 16
  const padTop = 18
  const padBottom = 34
  const plotW = chartWidth - padLeft - padRight
  const plotH = chartHeight - padTop - padBottom

  const visibleSeries = timeSeries.slice(-12)
  const maxVal = Math.max(
    1,
    ...visibleSeries.flatMap((p) => [p.income || 0, p.expense || 0])
  )
  const yTicks = [0, 0.25, 0.5, 0.75, 1]

  // --- 2. Category Donut Chart Geometry ---
  const donutSize = 176
  const cx = donutSize / 2
  const cy = donutSize / 2
  const radius = 64
  const circumference = 2 * Math.PI * radius
  const categoryGrandTotal = categories.reduce((acc, c) => acc + c.total, 0)

  let cumulativeOffset = 0
  const donutSlices = categories.map((cat, idx) => {
    const fraction = categoryGrandTotal > 0 ? cat.total / categoryGrandTotal : 0
    const dashLength = fraction * circumference
    const slice = {
      ...cat,
      color: PALETTE[idx % PALETTE.length],
      dashArray: `${dashLength} ${circumference - dashLength}`,
      dashOffset: -cumulativeOffset,
    }
    cumulativeOffset += dashLength
    return slice
  })

  // --- 3. Cashflow & Split Ratios ---
  const totalVolume = (kpis.total_income || 0) + (kpis.total_expense || 0)
  const incomePct = totalVolume > 0 ? ((kpis.total_income || 0) / totalVolume) * 100 : 50
  const expensePct = totalVolume > 0 ? 100 - incomePct : 50

  const totalShareVolume = (kpis.total_my_share || 0) + (kpis.total_split_share || 0)
  const mySharePct = totalShareVolume > 0 ? ((kpis.total_my_share || 0) / totalShareVolume) * 100 : 100
  const splitSharePct = totalShareVolume > 0 ? 100 - mySharePct : 0

  const maxAccountTotal = Math.max(1, ...accounts.map((a) => a.total))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* 1. Cashflow Bar Chart */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>
            Income vs. Expense ({granularity})
          </h3>
          <div style={{ display: 'flex', gap: '0.75rem', fontSize: '0.78rem' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: '#10b981', display: 'inline-block' }} />
              Income
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: '#ef4444', display: 'inline-block' }} />
              Expense
            </span>
          </div>
        </div>

        {visibleSeries.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', padding: '1rem 0' }}>
            No time-series data for the current filters.
          </p>
        ) : (
          <div style={{ position: 'relative' }}>
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
            >
              {/* Grid lines & Y-axis labels */}
              {yTicks.map((t, idx) => {
                const y = padTop + plotH - t * plotH
                const tickVal = maxVal * t
                return (
                  <g key={idx}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={chartWidth - padRight}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray={t === 0 ? undefined : '3,3'}
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="10"
                      fill="#64748b"
                    >
                      {formatCompact(tickVal, currencySymbol)}
                    </text>
                  </g>
                )
              })}

              {/* Grouped Bars */}
              {visibleSeries.map((pt, idx) => {
                const groupW = plotW / visibleSeries.length
                const barW = Math.min(18, Math.max(5, groupW * 0.3))
                const gap = 3
                const centerX = padLeft + groupW * idx + groupW / 2

                const incH = (pt.income / maxVal) * plotH
                const expH = (pt.expense / maxVal) * plotH
                const incY = padTop + plotH - incH
                const expY = padTop + plotH - expH
                const isHovered = hoveredBarIdx === idx

                return (
                  <g
                    key={pt.period}
                    onMouseEnter={() => setHoveredBarIdx(idx)}
                    onMouseLeave={() => setHoveredBarIdx(null)}
                    style={{ cursor: 'pointer' }}
                  >
                    {isHovered && (
                      <rect
                        x={padLeft + groupW * idx + 2}
                        y={padTop}
                        width={Math.max(4, groupW - 4)}
                        height={plotH}
                        fill="#f1f5f9"
                        rx="4"
                      />
                    )}
                    <rect
                      x={centerX - barW - gap / 2}
                      y={incY}
                      width={barW}
                      height={Math.max(pt.income > 0 ? 2 : 0, incH)}
                      fill="#10b981"
                      opacity={hoveredBarIdx === null || isHovered ? 1 : 0.65}
                      rx="2"
                    />
                    <rect
                      x={centerX + gap / 2}
                      y={expY}
                      width={barW}
                      height={Math.max(pt.expense > 0 ? 2 : 0, expH)}
                      fill="#ef4444"
                      opacity={hoveredBarIdx === null || isHovered ? 1 : 0.65}
                      rx="2"
                    />
                    <text
                      x={centerX}
                      y={chartHeight - 10}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight={isHovered ? '700' : '500'}
                      fill={isHovered ? '#0f172a' : '#64748b'}
                    >
                      {pt.period.length > 7 ? pt.period.slice(5) : pt.period}
                    </text>
                  </g>
                )
              })}
            </svg>

            {/* Hover Summary Strip */}
            {hoveredBarIdx !== null && visibleSeries[hoveredBarIdx] && (
              <div
                style={{
                  marginTop: '0.5rem',
                  padding: '0.5rem 0.75rem',
                  background: '#f8fafc',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.82rem',
                }}
              >
                <strong>{visibleSeries[hoveredBarIdx].period}</strong>
                <span>
                  <span style={{ color: 'var(--success)', marginRight: '0.75rem' }}>
                    +{formatAmount(visibleSeries[hoveredBarIdx].income)}
                  </span>
                  <span style={{ color: 'var(--danger)', marginRight: '0.75rem' }}>
                    -{formatAmount(visibleSeries[hoveredBarIdx].expense)}
                  </span>
                  <strong>Net: {formatAmount(visibleSeries[hoveredBarIdx].net)}</strong>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Category Donut Chart */}
      <div className="card">
        <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '0.75rem' }}>
          Category Breakdown ({txType === 'INCOME' ? 'Income' : 'Expense'})
        </h3>

        {categories.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            No category data for the current filters.
          </p>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center' }}>
            <div style={{ position: 'relative', width: donutSize, height: donutSize, flexShrink: 0 }}>
              <svg width={donutSize} height={donutSize} viewBox={`0 0 ${donutSize} ${donutSize}`}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth="22"
                />
                {donutSlices.map((slice, idx) => {
                  const isActive = hoveredCatIdx === idx
                  return (
                    <circle
                      key={slice.category_id}
                      cx={cx}
                      cy={cy}
                      r={radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isActive ? 26 : 22}
                      strokeDasharray={slice.dashArray}
                      strokeDashoffset={slice.dashOffset}
                      transform={`rotate(-90 ${cx} ${cy})`}
                      style={{ cursor: 'pointer', transition: 'stroke-width 0.15s' }}
                      onMouseEnter={() => setHoveredCatIdx(idx)}
                      onMouseLeave={() => setHoveredCatIdx(null)}
                    />
                  )
                })}
              </svg>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  textAlign: 'center',
                  padding: '0 1rem',
                }}
              >
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {hoveredCatIdx !== null ? donutSlices[hoveredCatIdx].category_name : 'Total'}
                </span>
                <span style={{ fontSize: '0.95rem', fontWeight: 700 }}>
                  {formatCompact(
                    hoveredCatIdx !== null ? donutSlices[hoveredCatIdx].total : categoryGrandTotal,
                    currencySymbol
                  )}
                </span>
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 160, display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {donutSlices.map((slice, idx) => (
                <div
                  key={slice.category_id}
                  onMouseEnter={() => setHoveredCatIdx(idx)}
                  onMouseLeave={() => setHoveredCatIdx(null)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.82rem',
                    padding: '0.25rem 0.4rem',
                    borderRadius: 4,
                    background: hoveredCatIdx === idx ? '#f1f5f9' : 'transparent',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: slice.color,
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ fontWeight: 600 }}>{slice.category_name}</span>
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {formatAmount(slice.total)} ({slice.percentage}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 3. Cashflow Ratio, Split Share & Account Activity Graphs */}
      <div className="card">
        <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '0.85rem' }}>
          Cashflow, Split &amp; Account Mix
        </h3>

        {/* Income vs Expense Ratio Bar */}
        <div style={{ marginBottom: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '0.3rem' }}>
            <span style={{ color: 'var(--success)', fontWeight: 600 }}>
              Income {incomePct.toFixed(1)}%
            </span>
            <span style={{ color: 'var(--danger)', fontWeight: 600 }}>
              Expense {expensePct.toFixed(1)}%
            </span>
          </div>
          <div style={{ height: 10, borderRadius: 999, overflow: 'hidden', display: 'flex', background: '#f1f5f9' }}>
            <div style={{ width: `${incomePct}%`, background: '#10b981' }} />
            <div style={{ width: `${expensePct}%`, background: '#ef4444' }} />
          </div>
        </div>

        {/* My Share vs Split Share Bar */}
        <div style={{ marginBottom: '1.15rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '0.3rem' }}>
            <span style={{ color: 'var(--primary)', fontWeight: 600 }}>
              My Share: {formatAmount(kpis.total_my_share)} ({mySharePct.toFixed(0)}%)
            </span>
            <span style={{ color: 'var(--warning)', fontWeight: 600 }}>
              Split Share: {formatAmount(kpis.total_split_share)} ({splitSharePct.toFixed(0)}%)
            </span>
          </div>
          <div style={{ height: 10, borderRadius: 999, overflow: 'hidden', display: 'flex', background: '#f1f5f9' }}>
            <div style={{ width: `${mySharePct}%`, background: '#4f46e5' }} />
            <div style={{ width: `${splitSharePct}%`, background: '#f59e0b' }} />
          </div>
        </div>

        {/* Account Volume Horizontal Bars */}
        {accounts.length > 0 && (
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.85rem' }}>
            <div className="card-title" style={{ marginBottom: '0.5rem' }}>Volume by Account / Card</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {accounts.map((acc) => {
                const pct = Math.max(4, (acc.total / maxAccountTotal) * 100)
                return (
                  <div key={acc.account_name}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '0.2rem' }}>
                      <span style={{ fontWeight: 600 }}>
                        {acc.account_name} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({acc.tx_count})</span>
                      </span>
                      <span>{formatAmount(acc.total)}</span>
                    </div>
                    <div style={{ height: 7, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: '#06b6d4', borderRadius: 4 }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
