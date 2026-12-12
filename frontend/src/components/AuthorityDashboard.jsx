import React, { useState, useEffect, useCallback, useRef } from 'react'
import ResolutionEvidenceModal from './ResolutionEvidenceModal'

const STATUS_ORDER = ['Pending', 'Acknowledged', 'In Progress', 'Resolved', 'Rejected']
const PRIORITY_ORDER = ['Critical', 'High', 'Medium', 'Low']

function getPriorityClass(priority) {
  switch (priority) {
    case 'Critical':
      return 'priority-critical'
    case 'High':
      return 'priority-high'
    case 'Medium':
      return 'priority-medium'
    default:
      return 'priority-low'
  }
}

const DEPARTMENT_TO_CATEGORY = {
  'Roads & Infrastructure': 'Road Damage / Potholes',
  'Water Supply & Sewerage': 'Water Leakage',
  'Solid Waste Management': 'Garbage Overflow',
  'Stormwater & Flood Control': 'Flooding / Waterlogging',
  'Electrical & Public Lighting': 'Broken Streetlights',
}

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

function formatDate(isoString) {
  if (!isoString) return ''
  try {
    const d = new Date(isoString)
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return isoString
  }
}

export default function AuthorityDashboard({ token, currentUser, onSelectReport }) {
  const officerDept = currentUser?.department || null
  const hasSpecificDept = Boolean(officerDept && DEPARTMENT_TO_CATEGORY[officerDept])

  // Filter state
  const [filterMyDeptOnly, setFilterMyDeptOnly] = useState(hasSpecificDept)
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [filterPriority, setFilterPriority] = useState('ALL')
  const [sortBy, setSortBy] = useState('priority')
  const [searchQuery, setSearchQuery] = useState('')

  // Data states
  const [stats, setStats] = useState(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [statsError, setStatsError] = useState('')
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [queueError, setQueueError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')

  // Potential duplicates state
  const [dupSuggestions, setDupSuggestions] = useState([])
  const [dupLoading, setDupLoading] = useState(true)
  const [dupError, setDupError] = useState('')
  const isFetchingDupRef = useRef(false)

  // Resolution modal state
  const [resolvingReport, setResolvingReport] = useState(null)

  // Fetch KPI statistics
  const fetchStats = useCallback(async () => {
    setStatsLoading(true)
    setStatsError('')
    try {
      const deptParam = filterMyDeptOnly && officerDept ? `?department=${encodeURIComponent(officerDept)}` : ''
      const res = await fetch(`/api/v1/statistics/summary${deptParam}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) {
        throw new Error('Failed to load operational statistics.')
      }
      const data = await res.json()
      setStats(data)
    } catch (err) {
      setStatsError(err.message || 'Unable to load operational statistics.')
    } finally {
      setStatsLoading(false)
    }
  }, [filterMyDeptOnly, officerDept, token])

  // Fetch review reports queue
  const fetchQueue = useCallback(async () => {
    setLoading(true)
    setQueueError('')
    try {
      const params = new URLSearchParams()
      if (filterMyDeptOnly && officerDept && DEPARTMENT_TO_CATEGORY[officerDept]) {
        params.append('category', DEPARTMENT_TO_CATEGORY[officerDept])
      }
      if (filterStatus !== 'ALL') {
        params.append('status', filterStatus)
      }
      if (filterPriority !== 'ALL') {
        params.append('priority', filterPriority)
      }
      if (sortBy) {
        params.append('sort_by', sortBy)
      }
      if (searchQuery.trim()) {
        params.append('search', searchQuery.trim())
      }
      params.append('limit', '100')

      const res = await fetch(`/api/v1/reports?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to load department review queue.')
      const data = await res.json()
      setReports(data.reports || [])
    } catch (err) {
      setQueueError(err.message || 'Error loading report queue.')
    } finally {
      setLoading(false)
    }
  }, [filterMyDeptOnly, officerDept, filterStatus, filterPriority, sortBy, searchQuery])

  const fetchDuplicateSuggestions = useCallback(
    async ({ silent = false } = {}) => {
      if (isFetchingDupRef.current) return
      isFetchingDupRef.current = true
      if (!silent) {
        setDupLoading(true)
      }
      setDupError('')
      try {
        const params = new URLSearchParams()
        if (filterMyDeptOnly && officerDept) {
          params.set('department', officerDept)
        }
        params.set('limit', '25')
        const res = await fetch(`/api/v1/reports/duplicate-suggestions?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) {
          let detail = 'Failed to load potential duplicate suggestions.'
          try {
            const errData = await res.json()
            if (errData?.detail) detail = errData.detail
          } catch {
            // ignore json parse error
          }
          throw new Error(detail)
        }
        const data = await res.json()
        setDupSuggestions(Array.isArray(data.suggestions) ? data.suggestions : [])
      } catch (err) {
        setDupError(err.message || 'Unable to load potential duplicates.')
      } finally {
        isFetchingDupRef.current = false
        if (!silent) {
          setDupLoading(false)
        }
      }
    },
    [filterMyDeptOnly, officerDept, token]
  )

  useEffect(() => {
    fetchStats()
    fetchQueue()
    fetchDuplicateSuggestions()
  }, [fetchStats, fetchQueue, fetchDuplicateSuggestions])

  useEffect(() => {
    const intervalId = setInterval(() => {
      fetchDuplicateSuggestions({ silent: true })
    }, 30000)
    return () => clearInterval(intervalId)
  }, [fetchDuplicateSuggestions])

  // Quick transition action handler (Acknowledge, Start Work, Reject, Reopen)
  const handleQuickTransition = async (reportId, targetStatus) => {
    setActionError('')
    setActionSuccess('')

    let note = `Transitioned to ${targetStatus} via Authority Operations Dashboard`
    if (targetStatus === 'Rejected') {
      const inputNote = window.prompt('Please provide a reason for rejection (compulsory, min 5 characters):')
      if (inputNote === null) return // cancelled
      if (!inputNote.trim() || inputNote.trim().length < 5) {
        alert('Rejection note of at least 5 characters is compulsory.')
        return
      }
      note = inputNote.trim()
    }

    try {
      const res = await fetch(`/api/v1/reports/${reportId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: targetStatus, note }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.detail || `Failed to transition report to ${targetStatus}.`)
      }

      setActionSuccess(`Report #${reportId} status successfully updated to "${targetStatus}".`)
      fetchStats()
      fetchQueue()
    } catch (err) {
      setActionError(err.message)
    }
  }

  return (
    <div className="ops-dashboard-container">
      {/* Top Header */}
      <div className="ops-header-section">
        <div className="ops-header-titles">
          <h1 className="cl-heading-page">Operations Dashboard</h1>
          <div className="ops-meta-row">
            <span>Officer: <strong>{currentUser?.display_name || 'Staff'}</strong></span>
            <span className="ops-meta-dot" aria-hidden="true">&middot;</span>
            <span>Department: <strong>{officerDept || 'Central Administration'}</strong></span>
            <span className="ops-meta-dot" aria-hidden="true">&middot;</span>
            <span>
              Scope: <strong>{hasSpecificDept && filterMyDeptOnly ? officerDept : 'Citywide Queue'}</strong>
            </span>
          </div>
        </div>

        <div className="ops-header-actions">
          {hasSpecificDept && (
            <div className="ops-dept-toggle" role="group" aria-label="Queue scope">
              <button
                type="button"
                className={`ops-toggle-btn ${filterMyDeptOnly ? 'active' : ''}`}
                onClick={() => setFilterMyDeptOnly(true)}
              >
                {officerDept}
              </button>
              <button
                type="button"
                className={`ops-toggle-btn ${!filterMyDeptOnly ? 'active' : ''}`}
                onClick={() => setFilterMyDeptOnly(false)}
              >
                Citywide Queue
              </button>
            </div>
          )}
          <button
            type="button"
            className="cl-btn cl-btn-secondary cl-btn-sm"
            onClick={() => {
              fetchStats()
              fetchQueue()
              fetchDuplicateSuggestions()
            }}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {actionSuccess && <div className="cl-alert cl-alert-success ops-alert-gap">{actionSuccess}</div>}
      {actionError && <div className="cl-alert cl-alert-error ops-alert-gap">{actionError}</div>}
      {statsError && (
        <div className="cl-alert cl-alert-error ops-alert-gap ops-alert-row">
          <span>{statsError}</span>
          <button type="button" className="cl-btn cl-btn-secondary cl-btn-sm" onClick={fetchStats}>
            Retry
          </button>
        </div>
      )}

      {/* KPI Metric Strip */}
      <div className="ops-kpi-grid" aria-busy={statsLoading}>
        <div className="ops-kpi-card">
          <div className="ops-kpi-num cl-tabular">{statsLoading && !stats ? '--' : stats?.total_reports ?? '--'}</div>
          <div className="ops-kpi-label">Total Assigned</div>
        </div>
        <div className="ops-kpi-card ops-kpi-pending">
          <div className="ops-kpi-num cl-tabular">{statsLoading && !stats ? '--' : stats?.status_counts?.Pending ?? '--'}</div>
          <div className="ops-kpi-label">Pending Review</div>
        </div>
        <div className="ops-kpi-card ops-kpi-progress">
          <div className="ops-kpi-num cl-tabular">
            {statsLoading && !stats
              ? '--'
              : (stats?.status_counts?.['In Progress'] ?? 0) + (stats?.status_counts?.Acknowledged ?? 0)}
          </div>
          <div className="ops-kpi-label">Active Remediation</div>
        </div>
        <div className="ops-kpi-card ops-kpi-resolved">
          <div className="ops-kpi-num cl-tabular">{statsLoading && !stats ? '--' : stats?.status_counts?.Resolved ?? '--'}</div>
          <div className="ops-kpi-label">Verified Resolved</div>
        </div>
        <div className="ops-kpi-card ops-kpi-hotspot">
          <div className="ops-kpi-num cl-tabular">{statsLoading && !stats ? '--' : stats?.active_hotspots_count ?? '--'}</div>
          <div className="ops-kpi-label">Active Hotspot Clusters</div>
        </div>
      </div>

      {/* Review Queue Filter Toolbar */}
      <div className="cl-surface ops-toolbar">
        <div className="ops-search-box">
          <input
            type="text"
            className="cl-input"
            placeholder="Search location, keywords, or #ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search queue"
          />
        </div>
        <div className="ops-filter-select-box">
          <select
            className="cl-select"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="ALL">All Statuses</option>
            {STATUS_ORDER.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
        <div className="ops-filter-select-box">
          <select
            className="cl-select"
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            aria-label="Filter by priority"
          >
            <option value="ALL">All Priorities</option>
            {PRIORITY_ORDER.map((pr) => (
              <option key={pr} value={pr}>
                {pr} Priority
              </option>
            ))}
          </select>
        </div>
        <div className="ops-filter-select-box">
          <select
            className="cl-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort reports"
          >
            <option value="priority">Sort: Highest Priority</option>
            <option value="newest">Sort: Newest First</option>
          </select>
        </div>
        <div className="ops-count-box cl-tabular">
          Showing {reports.length} {reports.length === 1 ? 'issue' : 'issues'}
        </div>
      </div>

      {/* Complaints Queue Table */}
      {loading ? (
        <div className="cl-loading-state">
          <h3 className="cl-heading-section" style={{ marginBottom: '4px' }}>
            Loading department review queue...
          </h3>
        </div>
      ) : queueError ? (
        <div className="cl-alert cl-alert-error ops-alert-gap ops-alert-row">
          <span>{queueError}</span>
          <button type="button" className="cl-btn cl-btn-secondary cl-btn-sm" onClick={fetchQueue}>
            Retry
          </button>
        </div>
      ) : reports.length === 0 ? (
        <div className="cl-empty-state">
          <h3 className="cl-heading-section" style={{ marginBottom: '6px' }}>
            Queue is clear
          </h3>
          <p className="cl-text-muted" style={{ margin: 0 }}>
            {filterStatus !== 'ALL' || filterPriority !== 'ALL' || searchQuery.trim()
              ? 'There are no reports matching your active filters.'
              : 'There are no reports in this queue.'}
          </p>
        </div>
      ) : (
        <div className="cl-table-wrap ops-table-wrapper">
          <table className="cl-table ops-table">
            <thead>
              <tr>
                <th style={{ width: '64px' }}>ID</th>
                <th style={{ width: '68px' }}>Photo</th>
                <th>Issue &amp; Location</th>
                <th style={{ width: '118px' }}>Priority</th>
                <th style={{ width: '126px' }}>Status</th>
                <th style={{ width: '148px' }}>Submitted</th>
                <th style={{ width: '250px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className="ops-id-badge cl-tabular">#{r.id}</span>
                  </td>
                  <td>
                    {r.image_path ? (
                      <img
                        src={r.image_path}
                        alt="Issue thumbnail"
                        className="ops-thumbnail"
                      />
                    ) : (
                      <div className="ops-no-thumbnail">No photo</div>
                    )}
                  </td>
                  <td>
                    <div className="ops-category-name">{r.category}</div>
                    <div className="ops-location-text">{r.location_text}</div>
                    {r.description && (
                      <div className="ops-desc-snippet" title={r.description}>
                        {r.description.length > 90 ? `${r.description.slice(0, 87)}...` : r.description}
                      </div>
                    )}
                    {r.duplicate_of_report_id && (
                      <div className="ops-duplicate-tag cl-tabular">
                        Confirmed Duplicate of #{r.duplicate_of_report_id}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`priority-badge ${getPriorityClass(r.priority)}`}>
                      {r.priority || 'Low'}
                    </span>
                    {r.priority_source === 'manual_override' && (
                      <div className="ops-priority-manual">Manual</div>
                    )}
                  </td>
                  <td>
                    <span className={`status-badge ${getStatusClass(r.status)}`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="ops-date-cell">
                    {formatDate(r.created_at)}
                  </td>
                  <td>
                    <div className="ops-action-cell">
                      {r.status === 'Pending' && (
                        <>
                          <button
                            type="button"
                            className="ops-btn-action ops-btn-ack"
                            onClick={() => handleQuickTransition(r.id, 'Acknowledged')}
                          >
                            Acknowledge
                          </button>
                          <button
                            type="button"
                            className="ops-btn-action ops-btn-reject"
                            onClick={() => handleQuickTransition(r.id, 'Rejected')}
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {r.status === 'Acknowledged' && (
                        <>
                          <button
                            type="button"
                            className="ops-btn-action ops-btn-start"
                            onClick={() => handleQuickTransition(r.id, 'In Progress')}
                          >
                            Start Work
                          </button>
                          <button
                            type="button"
                            className="ops-btn-action ops-btn-reject"
                            onClick={() => handleQuickTransition(r.id, 'Rejected')}
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {r.status === 'In Progress' && (
                        <button
                          type="button"
                          className="ops-btn-action ops-btn-resolve"
                          onClick={() => setResolvingReport(r)}
                        >
                          Resolve with Proof
                        </button>
                      )}
                      {r.status === 'Resolved' && (
                        <span className="ops-resolved-pill">
                          Proof Verified
                        </span>
                      )}
                      {r.status === 'Rejected' && (
                        <button
                          type="button"
                          className="ops-btn-action ops-btn-reopen"
                          onClick={() => handleQuickTransition(r.id, 'Pending')}
                        >
                          Reopen
                        </button>
                      )}
                      <button
                        type="button"
                        className="ops-btn-action ops-btn-inspect"
                        onClick={() => onSelectReport(r.id)}
                      >
                        Inspect
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Potential Duplicates Section */}
      <section className="ops-dup-section" aria-label="Potential Duplicates" style={{ marginTop: 'var(--cl-space-5, 20px)' }}>
        <div className="ops-dup-header">
          <div className="ops-dup-title-row">
            <h2 className="ops-dup-heading">Potential Duplicates</h2>
            <span className="ops-dup-count">{dupSuggestions.length}</span>
          </div>
          <p className="ops-dup-note">
            Suggestions only — inspect both reports in Issue Details before linking as duplicate or dismissing.
          </p>
        </div>

        {dupLoading && dupSuggestions.length === 0 ? (
          <div className="ops-dup-state">Scanning active reports for potential duplicates...</div>
        ) : dupError ? (
          <div className="cl-alert cl-alert-error ops-dup-error">
            <span>{dupError}</span>
            <button
              type="button"
              className="ops-dup-retry-btn"
              onClick={() => fetchDuplicateSuggestions()}
            >
              Retry
            </button>
          </div>
        ) : dupSuggestions.length === 0 ? (
          <div className="ops-dup-empty">No potential duplicate reports awaiting review.</div>
        ) : (
          <div className="ops-dup-list">
            {dupSuggestions.map((pair) => {
              const dupDesc =
                pair.duplicate_description && pair.duplicate_description.length > 140
                  ? `${pair.duplicate_description.slice(0, 137)}...`
                  : pair.duplicate_description || 'No description provided.'
              const priDesc =
                pair.primary_description && pair.primary_description.length > 140
                  ? `${pair.primary_description.slice(0, 137)}...`
                  : pair.primary_description || 'No description provided.'
              const matchPct = Math.min(100, Math.max(0, Math.round(pair.score || 0)))
              const reasonSummary =
                Array.isArray(pair.reasons) && pair.reasons.length > 0
                  ? pair.reasons.join(' · ')
                  : pair.distance_meters != null
                  ? `${Math.round(pair.distance_meters)}m apart`
                  : `${Math.min(100, Math.max(0, Math.round(pair.text_similarity || 0)))}% text similarity`

              return (
                <div
                  key={`${pair.duplicate_report_id}-${pair.primary_report_id}`}
                  className="ops-dup-pair-card"
                >
                  <div className="ops-dup-pair-meta">
                    <span className="ops-dup-category-tag">{pair.category}</span>
                    <span className="ops-dup-score-tag">{matchPct}% match</span>
                    <span className="ops-dup-reasons">{reasonSummary}</span>
                  </div>

                  <div className="ops-dup-pair-grid">
                    <div className="ops-dup-report-box">
                      <div className="ops-dup-report-top">
                        <span className="ops-dup-report-id">
                          Candidate #{pair.duplicate_report_id}
                        </span>
                        <span className={`status-badge ${getStatusClass(pair.duplicate_status)}`}>
                          {pair.duplicate_status}
                        </span>
                      </div>
                      <div className="ops-dup-report-loc">
                        {pair.duplicate_location || 'Location unspecified'}
                      </div>
                      <p className="ops-dup-report-desc">{dupDesc}</p>
                      <button
                        type="button"
                        className="ops-dup-inspect-btn"
                        onClick={() => onSelectReport?.(pair.duplicate_report_id)}
                      >
                        Inspect #{pair.duplicate_report_id}
                      </button>
                    </div>

                    <div className="ops-dup-report-box">
                      <div className="ops-dup-report-top">
                        <span className="ops-dup-report-id">
                          Potential Primary #{pair.primary_report_id}
                        </span>
                        <span className={`status-badge ${getStatusClass(pair.primary_status)}`}>
                          {pair.primary_status}
                        </span>
                      </div>
                      <div className="ops-dup-report-loc">
                        {pair.primary_location || 'Location unspecified'}
                      </div>
                      <p className="ops-dup-report-desc">{priDesc}</p>
                      <button
                        type="button"
                        className="ops-dup-inspect-btn ops-dup-inspect-btn-secondary"
                        onClick={() => onSelectReport?.(pair.primary_report_id)}
                      >
                        Inspect #{pair.primary_report_id}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Resolution Proof Evidence Modal */}
      {resolvingReport && (
        <ResolutionEvidenceModal
          isOpen={Boolean(resolvingReport)}
          report={resolvingReport}
          token={token}
          onClose={() => setResolvingReport(null)}
          onSuccess={(updated) => {
            setActionSuccess(`Report #${updated.id} successfully verified and resolved with photographic evidence.`)
            fetchStats()
            fetchQueue()
          }}
        />
      )}
    </div>
  )
}
