import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// Default configurable center from env or fallback
const DEFAULT_CENTER = [
  Number(import.meta.env.VITE_MAP_CENTER_LAT) || 12.9165,
  Number(import.meta.env.VITE_MAP_CENTER_LNG) || 79.1325,
]
const DEFAULT_ZOOM = Number(import.meta.env.VITE_MAP_DEFAULT_ZOOM) || 12

// Restrained, distinguishable category color + shape palette for map pins & legend
const CATEGORY_META = {
  'Road Damage / Potholes': { color: '#b91c1c', shape: 'triangle' },
  'Water Leakage': { color: '#1e40af', shape: 'diamond' },
  'Garbage Overflow': { color: '#b45309', shape: 'square' },
  'Flooding / Waterlogging': { color: '#0f766e', shape: 'waves' },
  'Broken Streetlights': { color: '#6d28d9', shape: 'circle' },
}

const CATEGORIES = [
  'Road Damage / Potholes',
  'Water Leakage',
  'Garbage Overflow',
  'Flooding / Waterlogging',
  'Broken Streetlights',
]

const STATUSES = ['Pending', 'Acknowledged', 'In Progress', 'Resolved', 'Rejected']

function getStatusClass(status) {
  switch (status) {
    case 'Pending':
      return 'status-pending'
    case 'Acknowledged':
      return 'status-acknowledged'
    case 'In Progress':
      return 'status-in-progress'
    case 'Resolved':
      return 'status-resolved'
    case 'Rejected':
      return 'status-rejected'
    default:
      return 'status-pending'
  }
}

function getInnerGlyphSvg(shape) {
  switch (shape) {
    case 'triangle':
      return '<polygon points="16,9 21.5,19 10.5,19" fill="#ffffff"/>'
    case 'diamond':
      return '<polygon points="16,9 21.5,15 16,21 10.5,15" fill="#ffffff"/>'
    case 'square':
      return '<rect x="11.5" y="10.5" width="9" height="9" rx="1" fill="#ffffff"/>'
    case 'waves':
      return '<path d="M10.5 13.5 Q13.25 11.5 16 13.5 T21.5 13.5 M10.5 17.5 Q13.25 15.5 16 17.5 T21.5 17.5" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" fill="none"/>'
    default:
      return '<circle cx="16" cy="15" r="4.5" fill="#ffffff"/>'
  }
}

function LegendCategoryIcon({ category }) {
  const meta = CATEGORY_META[category] || { color: '#163323', shape: 'circle' }
  return (
    <svg width="16" height="20" viewBox="0 0 32 40" fill="none" aria-hidden="true">
      <path
        d="M16 0C7.16344 0 0 7.16344 0 16C0 26 16 40 16 40C16 40 32 26 32 16C32 7.16344 24.8366 0 16 0Z"
        fill={meta.color}
      />
      {meta.shape === 'triangle' && <polygon points="16,9 21.5,19 10.5,19" fill="#ffffff" />}
      {meta.shape === 'diamond' && <polygon points="16,9 21.5,15 16,21 10.5,15" fill="#ffffff" />}
      {meta.shape === 'square' && <rect x="11.5" y="10.5" width="9" height="9" rx="1" fill="#ffffff" />}
      {meta.shape === 'waves' && (
        <path
          d="M10.5 13.5 Q13.25 11.5 16 13.5 T21.5 13.5 M10.5 17.5 Q13.25 15.5 16 17.5 T21.5 17.5"
          stroke="#ffffff"
          strokeWidth="2.1"
          strokeLinecap="round"
          fill="none"
        />
      )}
      {meta.shape === 'circle' && <circle cx="16" cy="15" r="4.5" fill="#ffffff" />}
    </svg>
  )
}

// Custom SVG Pin creator with category color and distinct inner glyph
function createReportPinIcon(category) {
  const meta = CATEGORY_META[category] || { color: '#163323', shape: 'circle' }
  const glyph = getInnerGlyphSvg(meta.shape)
  return L.divIcon({
    className: 'custom-report-pin',
    html: `
      <div style="
        position: relative;
        width: 28px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.25));
      ">
        <svg width="28" height="36" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M16 0C7.16344 0 0 7.16344 0 16C0 26 16 40 16 40C16 40 32 26 32 16C32 7.16344 24.8366 0 16 0Z" fill="${meta.color}"/>
          ${glyph}
        </svg>
      </div>
    `,
    iconSize: [28, 36],
    iconAnchor: [14, 36],
    popupAnchor: [0, -34],
  })
}

// Custom hotspot centroid badge
function createHotspotCentroidIcon(count, isSelected = false) {
  const bg = isSelected ? '#7f1d1d' : '#991b1b'
  const ring = isSelected ? '0 0 0 2px #f7f5f0, 0 3px 8px rgba(0,0,0,0.35)' : '0 2px 6px rgba(0,0,0,0.22)'
  return L.divIcon({
    className: 'custom-hotspot-centroid',
    html: `
      <div style="
        background: ${bg};
        color: #ffffff;
        font-weight: 700;
        font-size: 12px;
        padding: 3px 9px;
        border-radius: 4px;
        border: 1px solid #7f1d1d;
        box-shadow: ${ring};
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        letter-spacing: 0.3px;
      ">
        <span>Cluster:</span> <strong>${count}</strong>
      </div>
    `,
    iconSize: [88, 26],
    iconAnchor: [44, 13],
    popupAnchor: [0, -15],
  })
}

// Fit initial viewport once when geolocated reports first load; never override user pan/zoom afterwards
function MapBoundsController({ reports }) {
  const map = useMap()
  const hasFittedInitialRef = useRef(false)

  useEffect(() => {
    if (hasFittedInitialRef.current || !reports || reports.length === 0) return

    const validPoints = reports
      .filter((r) => r.latitude !== null && r.longitude !== null)
      .map((r) => [Number(r.latitude), Number(r.longitude)])

    if (validPoints.length === 0) return

    hasFittedInitialRef.current = true
    if (validPoints.length === 1) {
      map.setView(validPoints[0], 14, { animate: true })
    } else {
      const bounds = L.latLngBounds(validPoints)
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15, animate: true })
    }
  }, [reports, map])

  return null
}

// Apply a tiny deterministic display offset only when multiple reports share exact coordinates
function computeDisplayPositions(reports) {
  const groups = new Map()
  reports.forEach((r) => {
    if (r.latitude === null || r.longitude === null) return
    const key = `${Number(r.latitude).toFixed(5)},${Number(r.longitude).toFixed(5)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  })

  const positions = new Map()
  groups.forEach((group) => {
    if (group.length === 1) {
      const r = group[0]
      positions.set(r.id, [Number(r.latitude), Number(r.longitude)])
      return
    }
    const radiusDeg = 0.00014 // ~15m visual separation for overlapping pins
    group.forEach((r, idx) => {
      const angle = (2 * Math.PI * idx) / group.length
      positions.set(r.id, [
        Number(r.latitude) + radiusDeg * Math.sin(angle),
        Number(r.longitude) + radiusDeg * Math.cos(angle),
      ])
    })
  })
  return positions
}

export default function CivicMapExplorer({ onSelectReport }) {
  // Filters
  const [filterCategory, setFilterCategory] = useState('ALL')
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [filterTimeRange, setFilterTimeRange] = useState('all') // '7d' | '30d' | '90d' | 'all'
  const [showHotspots, setShowHotspots] = useState(true)

  // Data & separate error/loading states
  const [reports, setReports] = useState([])
  const [hotspotData, setHotspotData] = useState({ hotspots: [], noise_reports: [] })
  const [loadingReports, setLoadingReports] = useState(true)
  const [loadingHotspots, setLoadingHotspots] = useState(true)
  const [reportsError, setReportsError] = useState('')
  const [hotspotsError, setHotspotsError] = useState('')
  const [tileError, setTileError] = useState(false)

  // Selected hotspot for drill-down modal
  const [inspectedHotspot, setInspectedHotspot] = useState(null)

  const hasActiveFilters =
    filterCategory !== 'ALL' || filterStatus !== 'ALL' || filterTimeRange !== 'all'

  const handleResetFilters = () => {
    setFilterCategory('ALL')
    setFilterStatus('ALL')
    setFilterTimeRange('all')
  }

  const fetchMapData = useCallback(async () => {
    const params = new URLSearchParams()
    if (filterCategory !== 'ALL') params.append('category', filterCategory)
    if (filterStatus !== 'ALL') params.append('status', filterStatus)
    if (filterTimeRange !== 'all') params.append('time_range', filterTimeRange)
    const query = params.toString()

    setLoadingReports(true)
    setLoadingHotspots(true)
    setReportsError('')
    setHotspotsError('')

    const [repRes, hotRes] = await Promise.allSettled([
      fetch(`/api/v1/map/reports?${query}`),
      fetch(`/api/v1/analytics/hotspots?${query}`),
    ])

    // Handle geolocated reports result independently
    if (repRes.status === 'fulfilled') {
      try {
        if (!repRes.value.ok) {
          throw new Error('Failed to load geolocated reports.')
        }
        const repData = await repRes.value.json()
        setReports(repData.reports || [])
      } catch (err) {
        setReportsError(err.message || 'Unable to load geolocated reports.')
      }
    } else {
      setReportsError('Unable to reach the map reports service.')
    }
    setLoadingReports(false)

    // Handle hotspot analytics result independently (never present a failure as "0 hotspots")
    if (hotRes.status === 'fulfilled') {
      try {
        if (!hotRes.value.ok) {
          throw new Error('Failed to load hotspot analytics.')
        }
        const hotData = await hotRes.value.json()
        setHotspotData(hotData)
      } catch (err) {
        setHotspotsError(err.message || 'Unable to load hotspot analytics.')
      }
    } else {
      setHotspotsError('Unable to reach the hotspot analytics service.')
    }
    setLoadingHotspots(false)
  }, [filterCategory, filterStatus, filterTimeRange])

  useEffect(() => {
    fetchMapData()
  }, [fetchMapData])

  useEffect(() => {
    if (!inspectedHotspot) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setInspectedHotspot(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [inspectedHotspot])

  const pinIcons = useMemo(() => {
    const icons = {}
    CATEGORIES.forEach((cat) => {
      icons[cat] = createReportPinIcon(cat)
    })
    return icons
  }, [])

  const displayPositions = useMemo(() => computeDisplayPositions(reports), [reports])
  const loading = loadingReports || loadingHotspots
  const hotspotCount = hotspotData.hotspots?.length || 0

  return (
    <div className="map-explorer-container">
      {/* Page Header */}
      <div className="map-explorer-header">
        <div className="map-header-titles">
          <h1 className="cl-heading-page">Map and Hotspots</h1>
          <p className="cl-text-muted" style={{ margin: 0 }}>
            Explore geolocated civic reports and spatial density clusters across the service area.
          </p>
        </div>

        <button
          type="button"
          className={`cl-btn cl-btn-sm ${showHotspots ? 'cl-btn-primary' : 'cl-btn-secondary'}`}
          onClick={() => setShowHotspots((prev) => !prev)}
          aria-pressed={showHotspots}
        >
          {showHotspots ? 'Hotspots Layer: On' : 'Hotspots Layer: Off'}
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="cl-surface map-toolbar">
        <div className="map-toolbar-group">
          <div className="map-select-wrapper">
            <label htmlFor="map-filter-category" className="map-select-label">
              Category
            </label>
            <select
              id="map-filter-category"
              className="cl-select map-filter-select"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
            >
              <option value="ALL">All Categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="map-select-wrapper">
            <label htmlFor="map-filter-status" className="map-select-label">
              Status
            </label>
            <select
              id="map-filter-status"
              className="cl-select map-filter-select"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="map-select-wrapper">
            <label htmlFor="map-filter-time" className="map-select-label">
              Time Range
            </label>
            <select
              id="map-filter-time"
              className="cl-select map-filter-select"
              value={filterTimeRange}
              onChange={(e) => setFilterTimeRange(e.target.value)}
            >
              <option value="all">All Time</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              className="cl-btn cl-btn-secondary cl-btn-sm"
              onClick={handleResetFilters}
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="map-stats-summary cl-tabular">
          <span>
            Reports: <strong>{loadingReports ? '...' : reports.length}</strong>
          </span>
          {showHotspots && (
            <span>
              Clusters:{' '}
              <strong>
                {loadingHotspots ? '...' : hotspotsError ? 'Unavailable' : hotspotCount}
              </strong>
            </span>
          )}
        </div>
      </div>

      {/* API & Tile Error States */}
      {reportsError && (
        <div className="cl-alert cl-alert-error map-alert-row">
          <span>{reportsError}</span>
          <button
            type="button"
            className="cl-btn cl-btn-secondary cl-btn-sm"
            onClick={fetchMapData}
          >
            Retry
          </button>
        </div>
      )}

      {hotspotsError && (
        <div className="cl-alert cl-alert-error map-alert-row">
          <span>{hotspotsError}</span>
          <button
            type="button"
            className="cl-btn cl-btn-secondary cl-btn-sm"
            onClick={fetchMapData}
          >
            Retry
          </button>
        </div>
      )}

      {tileError && (
        <div className="cl-alert cl-alert-warning map-alert-row">
          <span>
            Map background tiles could not be loaded from OpenStreetMap. Markers and cluster boundaries remain interactive.
          </span>
        </div>
      )}

      {/* Mandatory Hotspot Transparency Disclaimer */}
      <div className="cl-alert cl-alert-warning map-disclaimer-banner">
        <strong>Transparency Notice:</strong> Spatial clusters indicate geographic concentrations of submitted citizen reports, not verified ground danger, severity, or future risk.
      </div>

      {/* Empty Reports / No Hotspots Notice */}
      {!loadingReports && !reportsError && reports.length === 0 && (
        <div className="cl-empty-state map-empty-banner">
          <p className="cl-text-muted" style={{ margin: '0 0 10px 0' }}>
            {hasActiveFilters
              ? 'No geolocated reports match your active filters.'
              : 'No geolocated reports have been submitted yet.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className="cl-btn cl-btn-secondary cl-btn-sm"
              onClick={handleResetFilters}
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {showHotspots &&
        !loadingHotspots &&
        !hotspotsError &&
        !loadingReports &&
        reports.length > 0 &&
        hotspotCount === 0 && (
          <div className="map-info-line">
            No spatial hotspot clusters detected under the current filter criteria.
          </div>
        )}

      {/* Main Interactive Map */}
      <div className="map-viewport-wrapper">
        {loading && (
          <div className="map-loading-overlay" aria-live="polite">
            <span>
              {loadingReports && loadingHotspots
                ? 'Loading reports and hotspots...'
                : loadingReports
                ? 'Loading geolocated reports...'
                : 'Computing hotspot clusters...'}
            </span>
          </div>
        )}

        <MapContainer
          center={DEFAULT_CENTER}
          zoom={DEFAULT_ZOOM}
          minZoom={3}
          maxZoom={19}
          className="map-leaflet-canvas"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxNativeZoom={18}
            maxZoom={19}
            eventHandlers={{
              tileerror: () => setTileError(true),
              tileload: () => setTileError(false),
            }}
          />

          <MapBoundsController reports={reports} />

          {/* LAYER 1: Hotspots (DBSCAN Clusters) */}
          {showHotspots &&
            hotspotData.hotspots?.map((hotspot) => {
              const isSelected = inspectedHotspot?.id === hotspot.id
              return (
                <React.Fragment key={hotspot.id}>
                  <Circle
                    center={[hotspot.centroid.latitude, hotspot.centroid.longitude]}
                    radius={hotspot.radius_meters}
                    interactive={false}
                    pathOptions={{
                      color: isSelected ? '#7f1d1d' : '#991b1b',
                      fillColor: '#dc2626',
                      fillOpacity: isSelected ? 0.24 : 0.12,
                      weight: isSelected ? 2.5 : 1.5,
                      dashArray: isSelected ? undefined : '5, 5',
                    }}
                  />

                  <Marker
                    position={[hotspot.centroid.latitude, hotspot.centroid.longitude]}
                    icon={createHotspotCentroidIcon(hotspot.report_count, isSelected)}
                    eventHandlers={{
                      click: () => setInspectedHotspot(hotspot),
                    }}
                  >
                    <Popup>
                      <div className="map-hotspot-popup">
                        <h4 className="map-popup-title">Cluster Concentration Area</h4>
                        <p className="map-popup-desc">
                          <strong>{hotspot.report_count} citizen reports</strong> clustered within ~
                          {Math.round(hotspot.radius_meters)}m.
                        </p>

                        <div style={{ marginBottom: '10px' }}>
                          <div className="map-popup-label">Category Breakdown:</div>
                          <div className="map-popup-pills">
                            {Object.entries(hotspot.category_breakdown || {}).map(([cat, count]) => (
                              <span key={cat} className="map-cluster-pill">
                                {cat}: {count}
                              </span>
                            ))}
                          </div>
                        </div>

                        <button
                          type="button"
                          className="cl-btn cl-btn-primary cl-btn-sm map-popup-btn"
                          onClick={() => setInspectedHotspot(hotspot)}
                        >
                          Inspect Contributing Reports ({hotspot.report_count})
                        </button>
                      </div>
                    </Popup>
                  </Marker>
                </React.Fragment>
              )
            })}

          {/* LAYER 2: Individual Report Pins */}
          {reports.map((report) => {
            const pos = displayPositions.get(report.id)
            if (!pos) return null
            const icon = pinIcons[report.category] || createReportPinIcon(report.category)

            return (
              <Marker key={report.id} position={pos} icon={icon}>
                <Popup>
                  <div className="map-report-popup">
                    <div className="map-popup-top">
                      <span className="map-popup-cat">{report.category}</span>
                      <span className={`status-badge ${getStatusClass(report.status)}`}>
                        {report.status}
                      </span>
                    </div>

                    {report.image_path && (
                      <img
                        src={report.image_path}
                        alt={report.category}
                        className="map-popup-thumb"
                      />
                    )}

                    <div className="map-popup-location">{report.location_text}</div>

                    {report.description && (
                      <div className="map-popup-snippet">
                        {report.description.length > 110
                          ? `${report.description.slice(0, 107)}...`
                          : report.description}
                      </div>
                    )}

                    <div className="map-popup-id cl-tabular">Report #{report.id}</div>

                    <button
                      type="button"
                      className="cl-btn cl-btn-primary cl-btn-sm map-popup-btn"
                      onClick={() => onSelectReport(report.id)}
                    >
                      Inspect Report Details
                    </button>
                  </div>
                </Popup>
              </Marker>
            )
          })}
        </MapContainer>
      </div>

      {/* Compact Accessible Map Legend */}
      <div className="cl-surface map-legend" aria-label="Map Legend">
        <div className="map-legend-group">
          <span className="map-legend-title">Issue Categories</span>
          <div className="map-legend-items">
            {CATEGORIES.map((cat) => (
              <span key={cat} className="map-legend-item">
                <LegendCategoryIcon category={cat} />
                <span>{cat}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="map-legend-group map-legend-layers">
          <span className="map-legend-title">Layers</span>
          <div className="map-legend-items">
            <span className="map-legend-item">
              <span className="map-legend-hotspot-circle" aria-hidden="true" />
              <span>Hotspot Cluster Boundary</span>
            </span>
            <span className="map-legend-item">
              <span className="map-legend-cluster-badge" aria-hidden="true">
                Cluster: N
              </span>
              <span>Cluster Report Count</span>
            </span>
          </div>
        </div>
      </div>

      {/* Hotspot Drill-Down Modal */}
      {inspectedHotspot && (
        <div className="hotspot-inspect-modal" role="dialog" aria-modal="true" aria-label="Hotspot Cluster Details">
          <div
            className="hotspot-inspect-backdrop"
            onClick={() => setInspectedHotspot(null)}
          />
          <div className="hotspot-inspect-card">
            <div className="hotspot-inspect-header">
              <div>
                <h2 className="cl-heading-section" style={{ margin: '0 0 4px 0' }}>
                  Cluster Summary: {inspectedHotspot.id}
                </h2>
                <span className="hotspot-inspect-coords cl-tabular">
                  Centroid: {inspectedHotspot.centroid.latitude}, {inspectedHotspot.centroid.longitude} &middot; Radius: ~
                  {Math.round(inspectedHotspot.radius_meters)}m
                </span>
              </div>
              <button
                type="button"
                className="cl-btn cl-btn-secondary cl-btn-sm"
                onClick={() => setInspectedHotspot(null)}
              >
                Close
              </button>
            </div>

            <div className="hotspot-summary-grid">
              <div className="hotspot-stat-box">
                <span className="stat-num cl-tabular">{inspectedHotspot.report_count}</span>
                <span className="stat-label">Total Reports</span>
              </div>
              <div className="hotspot-stat-box hotspot-breakdown-box">
                <span className="stat-label" style={{ marginBottom: '6px' }}>
                  Category Breakdown
                </span>
                <div className="map-popup-pills">
                  {Object.entries(inspectedHotspot.category_breakdown || {}).map(([cat, count]) => (
                    <span key={cat} className="map-cluster-pill">
                      {cat}: <strong>{count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <h3 className="hotspot-reports-heading">
              Contributing Reports ({inspectedHotspot.sample_reports?.length || 0})
            </h3>

            <div className="hotspot-reports-list">
              {inspectedHotspot.sample_reports?.map((r) => (
                <div key={r.id} className="hotspot-report-item">
                  <div className="hotspot-report-top">
                    <strong className="hotspot-report-title cl-tabular">
                      Report #{r.id} &middot; {r.category}
                    </strong>
                    <span className={`status-badge ${getStatusClass(r.status)}`}>{r.status}</span>
                  </div>
                  <div className="hotspot-report-loc">{r.location_text}</div>
                  {r.description && (
                    <div className="hotspot-report-desc">
                      {r.description.length > 140
                        ? `${r.description.slice(0, 137)}...`
                        : r.description}
                    </div>
                  )}
                  <button
                    type="button"
                    className="cl-btn cl-btn-primary cl-btn-sm"
                    onClick={() => {
                      setInspectedHotspot(null)
                      onSelectReport(r.id)
                    }}
                  >
                    Inspect Details
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
