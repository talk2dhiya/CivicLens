import React, { useState, useEffect, useCallback } from 'react'

export default function AdminPanel({ token }) {
  const [authorities, setAuthorities] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [actingId, setActingId] = useState(null)

  const fetchAuthorities = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/v1/admin/authorities', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.detail || 'Failed to fetch authorities.')
      }
      setAuthorities(data.authorities || [])
    } catch (err) {
      setError(err.message || 'Error loading authority list.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (token) fetchAuthorities()
  }, [token, fetchAuthorities])

  const handleApprove = async (id, name) => {
    setActionSuccess('')
    setError('')
    setActingId(id)
    try {
      const res = await fetch(`/api/v1/admin/authorities/${id}/approve`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to approve authority.')
      setActionSuccess(`Authority '${name}' has been approved and activated.`)
      await fetchAuthorities()
    } catch (err) {
      setError(err.message)
    } finally {
      setActingId(null)
    }
  }

  const handleReject = async (id, name) => {
    if (!window.confirm(`Are you sure you want to disable ${name}?`)) return
    setActionSuccess('')
    setError('')
    setActingId(id)
    try {
      const res = await fetch(`/api/v1/admin/authorities/${id}/reject`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to disable authority.')
      setActionSuccess(`Authority '${name}' has been disabled.`)
      await fetchAuthorities()
    } catch (err) {
      setError(err.message)
    } finally {
      setActingId(null)
    }
  }

  const pendingCount = authorities.filter((a) => a.account_status === 'pending_approval').length
  const activeCount = authorities.filter((a) => a.account_status === 'active').length

  return (
    <div className="admin-panel-container">
      <div className="admin-header-section">
        <div className="admin-header-titles">
          <h1 className="cl-heading-page">Authority Management</h1>
          <p className="cl-text-muted" style={{ margin: 0 }}>
            Review, verify, and manage municipal department authority accounts.
          </p>
        </div>
        <div className="admin-header-actions">
          <div className="admin-summary-counts cl-tabular">
            <span>
              Pending: <strong>{pendingCount}</strong>
            </span>
            <span>
              Active: <strong>{activeCount}</strong>
            </span>
            <span>
              Total: <strong>{authorities.length}</strong>
            </span>
          </div>
          <button
            type="button"
            className="cl-btn cl-btn-secondary cl-btn-sm"
            onClick={fetchAuthorities}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {actionSuccess && (
        <div className="cl-alert cl-alert-success admin-alert-gap">{actionSuccess}</div>
      )}
      {error && (
        <div className="cl-alert cl-alert-error admin-alert-gap admin-alert-row">
          <span>{error}</span>
          <button
            type="button"
            className="cl-btn cl-btn-secondary cl-btn-sm"
            onClick={fetchAuthorities}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="cl-loading-state">
          <h3 className="cl-heading-section" style={{ marginBottom: '4px' }}>
            Loading authority registrations...
          </h3>
        </div>
      ) : authorities.length === 0 ? (
        <div className="cl-empty-state">
          <h3 className="cl-heading-section" style={{ marginBottom: '6px' }}>
            No authority accounts registered yet
          </h3>
          <p className="cl-text-muted" style={{ margin: 0 }}>
            When municipal officers register with an authority role, their requests will appear here for review.
          </p>
        </div>
      ) : (
        <div className="cl-table-wrap admin-table-wrapper">
          <table className="cl-table admin-table">
            <thead>
              <tr>
                <th style={{ width: '64px' }}>ID</th>
                <th>Officer &amp; Email</th>
                <th>Department</th>
                <th style={{ width: '165px' }}>Status</th>
                <th style={{ width: '130px' }}>Registered</th>
                <th style={{ width: '190px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {authorities.map((auth) => {
                const isPending = auth.account_status === 'pending_approval'
                const isBusy = actingId === auth.id
                return (
                  <tr key={auth.id} className={isPending ? 'admin-row-pending' : ''}>
                    <td>
                      <span className="admin-id-badge cl-tabular">#{auth.id}</span>
                    </td>
                    <td>
                      <div className="admin-user-name">{auth.display_name}</div>
                      <div className="admin-user-email">{auth.email}</div>
                    </td>
                    <td>
                      <span className="admin-dept-text">
                        {auth.department || 'Not specified'}
                      </span>
                    </td>
                    <td>
                      <span className={`admin-status-badge status-${auth.account_status}`}>
                        {isPending
                          ? 'Pending Approval'
                          : auth.account_status === 'active'
                          ? 'Active / Approved'
                          : 'Disabled'}
                      </span>
                    </td>
                    <td className="admin-date-cell cl-tabular">
                      {auth.created_at?.split('T')[0]}
                    </td>
                    <td>
                      <div className="admin-action-cell">
                        {auth.account_status !== 'active' && (
                          <button
                            type="button"
                            className="cl-btn cl-btn-primary cl-btn-sm"
                            onClick={() => handleApprove(auth.id, auth.display_name)}
                            disabled={isBusy}
                          >
                            {isBusy ? 'Saving...' : 'Approve'}
                          </button>
                        )}
                        {auth.account_status !== 'disabled' && (
                          <button
                            type="button"
                            className="cl-btn cl-btn-danger cl-btn-sm"
                            onClick={() => handleReject(auth.id, auth.display_name)}
                            disabled={isBusy}
                          >
                            {isBusy ? 'Saving...' : 'Disable'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
