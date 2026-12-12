import React, { useState, useEffect, useCallback } from 'react'
import exifr from 'exifr'
import LocationPickerMap from './components/LocationPickerMap'
import CivicMapExplorer from './components/CivicMapExplorer'
import AuthPage from './components/AuthPage'
import AdminPanel from './components/AdminPanel'
import AuthorityDashboard from './components/AuthorityDashboard'
import ResolutionEvidenceModal from './components/ResolutionEvidenceModal'
import Sidebar from './components/Sidebar'
import TopBar from './components/TopBar'

const CATEGORIES = [
  'Road Damage / Potholes',
  'Water Leakage',
  'Garbage Overflow',
  'Flooding / Waterlogging',
  'Broken Streetlights',
]

const STATUSES = [
  'Pending',
  'Acknowledged',
  'In Progress',
  'Resolved',
  'Rejected',
]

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

function ReportThumbnail({ src, alt }) {
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    setHasError(false)
  }, [src])

  if (!src || hasError) {
    return (
      <div className="browse-thumb-fallback" aria-label="Photo unavailable">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
        <span>{src ? 'Photo unavailable' : 'No photo'}</span>
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={alt}
      className="browse-thumb-img"
      loading="lazy"
      onError={() => setHasError(true)}
    />
  )
}

function CasePhoto({ src, alt, frameClass = 'case-photo-img' }) {
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    setHasError(false)
  }, [src])

  if (!src || hasError) {
    return (
      <div className="case-photo-fallback" aria-label="Photograph unavailable">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
        <span>
          {src
            ? 'Photograph could not be loaded from storage.'
            : 'No photographic evidence attached to this report.'}
        </span>
      </div>
    )
  }

  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      className="case-photo-link"
      title="Open full-size photograph in a new tab"
    >
      <img
        src={src}
        alt={alt}
        className={frameClass}
        onError={() => setHasError(true)}
      />
    </a>
  )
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

function App() {
  const [activeTab, setActiveTab] = useState('browse') // 'browse' | 'map' | 'report' | 'authority' | 'admin'
  const [backendStatus, setBackendStatus] = useState('checking')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  // Authentication State
  const [token, setToken] = useState(() => localStorage.getItem('civiclens_token') || '')
  const [currentUser, setCurrentUser] = useState(() => {
    const saved = localStorage.getItem('civiclens_user')
    if (saved) {
      try {
        return JSON.parse(saved)
      } catch {
        return null
      }
    }
    return null
  })
  const [myReportsOnly, setMyReportsOnly] = useState(false)

  // Selected report for Details Full-View
  const [selectedReportId, setSelectedReportId] = useState(null)
  const [detailReport, setDetailReport] = useState(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [detailResolutionModalOpen, setDetailResolutionModalOpen] = useState(false)

  // Authority Status Update state
  const [selectedNextStatus, setSelectedNextStatus] = useState('')
  const [statusNote, setStatusNote] = useState('')
  const [updatingStatus, setUpdatingStatus] = useState(false)
  const [statusUpdateError, setStatusUpdateError] = useState('')
  const [statusUpdateSuccess, setStatusUpdateSuccess] = useState('')

  // Duplicate Suggestions & Grouping state
  const [duplicateSuggestions, setDuplicateSuggestions] = useState([])
  const [loadingDuplicates, setLoadingDuplicates] = useState(false)
  const [duplicateActionLoading, setDuplicateActionLoading] = useState(false)
  const [duplicateActionError, setDuplicateActionError] = useState('')
  const [duplicateActionSuccess, setDuplicateActionSuccess] = useState('')

  // Priority Override state
  const [overridePriority, setOverridePriority] = useState('High')
  const [overrideNote, setOverrideNote] = useState('')
  const [overrideSaving, setOverrideSaving] = useState(false)
  const [overrideError, setOverrideError] = useState('')
  const [overrideSuccess, setOverrideSuccess] = useState('')
  const [deletingReport, setDeletingReport] = useState(false)

  // Browse list state & filters
  const [reports, setReports] = useState([])
  const [loadingReports, setLoadingReports] = useState(false)
  const [reportsError, setReportsError] = useState('')
  const [filterCategory, setFilterCategory] = useState('ALL')
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [filterSearch, setFilterSearch] = useState('')

  // Report Submission Form State
  const [category, setCategory] = useState(CATEGORIES[0])
  const [description, setDescription] = useState('')
  const [locationText, setLocationText] = useState('')
  const [isLocationAutoFilled, setIsLocationAutoFilled] = useState(false)
  const [latitude, setLatitude] = useState(null)
  const [longitude, setLongitude] = useState(null)
  const [accuracyMeters, setAccuracyMeters] = useState(null)
  const [geoLoading, setGeoLoading] = useState(false)
  const [reverseGeoLoading, setReverseGeoLoading] = useState(false)
  const [geoError, setGeoError] = useState('')
  const [exifCoords, setExifCoords] = useState(null)
  const [exifStatus, setExifStatus] = useState('')
  const [selectedImage, setSelectedImage] = useState(null)
  const [imagePreview, setImagePreview] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [successReport, setSuccessReport] = useState(null)
  const [precheckDuplicates, setPrecheckDuplicates] = useState([])
  const [checkingDuplicates, setCheckingDuplicates] = useState(false)
  const [precheckNotice, setPrecheckNotice] = useState('')

  // Clear stale duplicate precheck warnings whenever location/category inputs change
  useEffect(() => {
    setPrecheckDuplicates([])
  }, [category, locationText, latitude, longitude])

  // Verify live backend connectivity on mount, interval, and network events
  useEffect(() => {
    let isMounted = true
    const checkHealth = () => {
      fetch('/health')
        .then((res) => {
          if (isMounted) setBackendStatus(res.ok ? 'online' : 'offline')
        })
        .catch(() => {
          if (isMounted) setBackendStatus('offline')
        })
    }

    checkHealth()
    const intervalId = setInterval(checkHealth, 30000)
    const handleOffline = () => {
      if (isMounted) setBackendStatus('offline')
    }
    window.addEventListener('online', checkHealth)
    window.addEventListener('offline', handleOffline)

    return () => {
      isMounted = false
      clearInterval(intervalId)
      window.removeEventListener('online', checkHealth)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Verify active JWT token on mount or token change
  useEffect(() => {
    if (token) {
      fetch('/api/v1/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => {
          if (!res.ok) {
            // Expired or invalid token
            setToken('')
            setCurrentUser(null)
            localStorage.removeItem('civiclens_token')
            localStorage.removeItem('civiclens_user')
          } else {
            return res.json()
          }
        })
        .then((data) => {
          if (data && data.user) {
            setCurrentUser(data.user)
            localStorage.setItem('civiclens_user', JSON.stringify(data.user))
          }
        })
        .catch(() => {})
    }
  }, [token])

  const handleLogout = () => {
    setToken('')
    setCurrentUser(null)
    setMyReportsOnly(false)
    localStorage.removeItem('civiclens_token')
    localStorage.removeItem('civiclens_user')
    if (activeTab === 'admin') {
      setActiveTab('browse')
    }
  }

  // Fetch reports list with active filters or My Reports toggle
  const fetchReports = useCallback(async () => {
    setLoadingReports(true)
    setReportsError('')
    try {
      let url = '/api/v1/reports'
      const headers = {}

      if (myReportsOnly && token) {
        url = '/api/v1/reports/my'
        headers['Authorization'] = `Bearer ${token}`
      } else {
        const params = new URLSearchParams()
        if (filterCategory !== 'ALL') params.append('category', filterCategory)
        if (filterStatus !== 'ALL') params.append('status', filterStatus)
        if (filterSearch.trim()) params.append('search', filterSearch.trim())
        url = `/api/v1/reports?${params.toString()}`
      }

      const res = await fetch(url, { headers })
      if (!res.ok) throw new Error('Failed to load reports from server.')
      const data = await res.json()
      let fetched = data.reports || []

      if (myReportsOnly && token) {
        if (filterCategory !== 'ALL') {
          fetched = fetched.filter((r) => r.category === filterCategory)
        }
        if (filterStatus !== 'ALL') {
          fetched = fetched.filter((r) => r.status === filterStatus)
        }
        if (filterSearch.trim()) {
          const term = filterSearch.trim().toLowerCase()
          const idCandidate = term.replace(/^#/, '')
          fetched = fetched.filter(
            (r) =>
              (/^\d+$/.test(idCandidate) && String(r.id) === idCandidate) ||
              (r.location_text || '').toLowerCase().includes(term) ||
              (r.description || '').toLowerCase().includes(term)
          )
        }
      }

      setReports(fetched)
    } catch (err) {
      setReportsError(err.message || 'Error connecting to backend.')
    } finally {
      setLoadingReports(false)
    }
  }, [filterCategory, filterStatus, filterSearch, myReportsOnly, token])

  useEffect(() => {
    if (activeTab === 'browse' && selectedReportId === null) {
      fetchReports()
    }
  }, [activeTab, selectedReportId, fetchReports])

  const canManageDuplicates = Boolean(
    token &&
      currentUser &&
      ((currentUser.role === 'authority' && currentUser.account_status === 'active') ||
        currentUser.role === 'admin')
  )

  const fetchDuplicateSuggestions = useCallback(
    async (reportId) => {
      if (!canManageDuplicates || reportId === null) {
        setDuplicateSuggestions([])
        return
      }
      setLoadingDuplicates(true)
      try {
        const res = await fetch(`/api/v1/reports/${reportId}/duplicates`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (res.ok) {
          const data = await res.json()
          setDuplicateSuggestions(data.suggestions || [])
        } else {
          setDuplicateSuggestions([])
        }
      } catch {
        setDuplicateSuggestions([])
      } finally {
        setLoadingDuplicates(false)
      }
    },
    [canManageDuplicates, token]
  )

  // Fetch single report details when selected
  useEffect(() => {
    if (selectedReportId !== null) {
      setLoadingDetail(true)
      setDetailError('')
      setDuplicateActionError('')
      setDuplicateActionSuccess('')
      fetch(`/api/v1/reports/${selectedReportId}`)
        .then(async (res) => {
          if (!res.ok) {
            const errData = await res.json()
            throw new Error(errData.detail || 'Report not found.')
          }
          return res.json()
        })
        .then((data) => {
          setDetailReport(data)
          setSelectedNextStatus(data.allowed_transitions?.[0] || '')
          setStatusNote('')
          setStatusUpdateError('')
          setStatusUpdateSuccess('')
          setOverridePriority(data.priority || 'Medium')
          setOverrideNote('')
          setOverrideError('')
          setOverrideSuccess('')
          fetchDuplicateSuggestions(selectedReportId)
        })
        .catch((err) => setDetailError(err.message))
        .finally(() => setLoadingDetail(false))
    } else {
      setDetailReport(null)
      setDuplicateSuggestions([])
    }
  }, [selectedReportId, fetchDuplicateSuggestions])

  const handleLinkDuplicate = async (primaryReportId) => {
    if (!detailReport) return
    setDuplicateActionError('')
    setDuplicateActionSuccess('')
    setDuplicateActionLoading(true)
    try {
      const res = await fetch(`/api/v1/reports/${detailReport.id}/duplicates/link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ primary_report_id: primaryReportId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to link duplicate report.')
      setDetailReport(data.report)
      setSelectedNextStatus(data.report.allowed_transitions?.[0] || '')
      setDuplicateActionSuccess(data.message)
      fetchDuplicateSuggestions(detailReport.id)
      fetchReports()
    } catch (err) {
      setDuplicateActionError(err.message)
    } finally {
      setDuplicateActionLoading(false)
    }
  }

  const handleDismissDuplicate = async (primaryReportId) => {
    if (!detailReport) return
    setDuplicateActionError('')
    setDuplicateActionSuccess('')
    setDuplicateActionLoading(true)
    try {
      const res = await fetch(`/api/v1/reports/${detailReport.id}/duplicates/dismiss`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ primary_report_id: primaryReportId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to dismiss duplicate suggestion.')
      setDuplicateSuggestions((prev) =>
        prev.filter((item) => item.primary_report_id !== primaryReportId)
      )
      setDuplicateActionSuccess(`Dismissed duplicate suggestion for Report #${primaryReportId}.`)
    } catch (err) {
      setDuplicateActionError(err.message)
    } finally {
      setDuplicateActionLoading(false)
    }
  }

  const handleUnlinkDuplicate = async () => {
    if (!detailReport) return
    setDuplicateActionError('')
    setDuplicateActionSuccess('')
    setDuplicateActionLoading(true)
    try {
      const res = await fetch(`/api/v1/reports/${detailReport.id}/duplicates/unlink`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to unlink duplicate report.')
      setDetailReport(data.report)
      setDuplicateActionSuccess(data.message)
      fetchDuplicateSuggestions(detailReport.id)
      fetchReports()
    } catch (err) {
      setDuplicateActionError(err.message)
    } finally {
      setDuplicateActionLoading(false)
    }
  }

  const handleOverridePriority = async (e) => {
    e.preventDefault()
    if (!detailReport) return
    setOverrideError('')
    setOverrideSuccess('')
    if (!overrideNote.trim() || overrideNote.trim().length < 5) {
      setOverrideError('A reason note of at least 5 characters is compulsory when overriding priority.')
      return
    }
    setOverrideSaving(true)
    try {
      const res = await fetch(`/api/v1/reports/${detailReport.id}/priority`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          priority: overridePriority,
          note: overrideNote.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to override priority.')
      setDetailReport(data)
      setOverrideNote('')
      setOverrideSuccess(`Priority manually set to ${data.priority}.`)
      fetchReports()
    } catch (err) {
      setOverrideError(err.message)
    } finally {
      setOverrideSaving(false)
    }
  }

  const handleRevertPriority = async () => {
    if (!detailReport) return
    setOverrideError('')
    setOverrideSuccess('')
    setOverrideSaving(true)
    try {
      const res = await fetch(`/api/v1/reports/${detailReport.id}/priority`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to revert priority.')
      setDetailReport(data)
      setOverridePriority(data.priority || 'Medium')
      setOverrideSuccess(`Reverted to rule-based priority (${data.priority}).`)
      fetchReports()
    } catch (err) {
      setOverrideError(err.message)
    } finally {
      setOverrideSaving(false)
    }
  }

  const handleDeleteReport = async () => {
    if (!detailReport || currentUser?.role !== 'admin') return
    if (
      !window.confirm(
        `Are you sure you want to permanently delete Report #${detailReport.id}? This action cannot be undone.`
      )
    ) {
      return
    }
    setDeletingReport(true)
    setDetailError('')
    try {
      const res = await fetch(`/api/v1/reports/${detailReport.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to delete report.')
      setSelectedReportId(null)
      setDetailReport(null)
      fetchReports()
    } catch (err) {
      setDetailError(err.message)
    } finally {
      setDeletingReport(false)
    }
  }

  // Handler for Authority updating status
  const handleUpdateStatus = async (e) => {
    e.preventDefault()
    setStatusUpdateError('')
    setStatusUpdateSuccess('')

    if (!selectedNextStatus) {
      setStatusUpdateError('Please select a target status.')
      return
    }

    if (selectedNextStatus === 'Resolved') {
      setDetailResolutionModalOpen(true)
      return
    }

    if (
      selectedNextStatus === 'Rejected' &&
      (!statusNote.trim() || statusNote.trim().length < 5)
    ) {
      setStatusUpdateError(
        'A rejection note of at least 5 characters is compulsory when rejecting an issue.'
      )
      return
    }

    setUpdatingStatus(true)
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (token) headers['Authorization'] = `Bearer ${token}`

      const res = await fetch(`/api/v1/reports/${detailReport.id}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          status: selectedNextStatus,
          note: statusNote.trim() || null,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.detail || 'Failed to update status.')
      }

      setDetailReport(data)
      setSelectedNextStatus(data.allowed_transitions?.[0] || '')
      setStatusNote('')
      setStatusUpdateSuccess(`Status successfully updated to ${data.status}!`)
      fetchReports()
    } catch (err) {
      setStatusUpdateError(err.message || 'Error updating status.')
    } finally {
      setUpdatingStatus(false)
    }
  }

  // Reverse geocoding helper: populates Location Details only if empty or previously auto-filled
  const reverseGeocodeLocation = async (lat, lng, currentText = locationText, wasAutoFilled = isLocationAutoFilled) => {
    if (currentText.trim() && !wasAutoFilled) return
    setReverseGeoLoading(true)
    try {
      const res = await fetch(`/api/v1/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`)
      if (!res.ok) return
      const data = await res.json()
      if (data.address) {
        setLocationText(data.address)
        setIsLocationAutoFilled(true)
      }
    } catch {
      // Silently ignore reverse geocoding network errors; user can type manually
    } finally {
      setReverseGeoLoading(false)
    }
  }

  // GPS Location handler
  const handleDetectLocation = () => {
    setGeoError('')
    setExifStatus('')
    if (!navigator.geolocation) {
      setGeoError('Geolocation is not supported by your browser.')
      return
    }

    setGeoLoading(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6))
        const nextLng = Number(pos.coords.longitude.toFixed(6))
        const nextAcc = typeof pos.coords.accuracy === 'number' ? pos.coords.accuracy : null
        setLatitude(nextLat)
        setLongitude(nextLng)
        setAccuracyMeters(nextAcc)
        setGeoLoading(false)
        reverseGeocodeLocation(nextLat, nextLng)
      },
      (err) => {
        setGeoLoading(false)
        setGeoError(`Unable to retrieve location: ${err.message}`)
      },
      { timeout: 10000, enableHighAccuracy: true }
    )
  }

  // Image change handler with 5MB limit check & EXIF GPS extraction
  const handleImageChange = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setSubmitError('Image file size must be less than 5MB.')
      e.target.value = ''
      return
    }

    setSelectedImage(file)
    setImagePreview(URL.createObjectURL(file))
    setExifCoords(null)
    setExifStatus('')

    try {
      const gps = await exifr.gps(file)
      if (gps && typeof gps.latitude === 'number' && typeof gps.longitude === 'number' && !isNaN(gps.latitude) && !isNaN(gps.longitude)) {
        const photoLat = Number(gps.latitude.toFixed(6))
        const photoLng = Number(gps.longitude.toFixed(6))
        setExifCoords({ lat: photoLat, lng: photoLng })

        if (latitude === null && longitude === null) {
          setLatitude(photoLat)
          setLongitude(photoLng)
          setAccuracyMeters(null)
          setGeoError('')
          setExifStatus('Location extracted from photo metadata.')
          reverseGeocodeLocation(photoLat, photoLng)
        }
      }
    } catch {
      // Photo has no EXIF GPS metadata or could not be parsed; continue normally
    }
  }

  const handleUsePhotoLocation = () => {
    if (!exifCoords) return
    setLatitude(exifCoords.lat)
    setLongitude(exifCoords.lng)
    setAccuracyMeters(null)
    setGeoError('')
    setExifStatus('Location updated from photo metadata.')
    reverseGeocodeLocation(exifCoords.lat, exifCoords.lng)
  }

  const handleRemoveImage = () => {
    setSelectedImage(null)
    if (imagePreview) URL.revokeObjectURL(imagePreview)
    setImagePreview(null)
    setExifCoords(null)
    setExifStatus('')
  }

  const resetForm = () => {
    setCategory(CATEGORIES[0])
    setDescription('')
    setLocationText('')
    setIsLocationAutoFilled(false)
    setLatitude(null)
    setLongitude(null)
    setAccuracyMeters(null)
    setGeoError('')
    handleRemoveImage()
    setSubmitError('')
    setSuccessReport(null)
    setPrecheckDuplicates([])
    setPrecheckNotice('')
  }

  const handleClearFilters = () => {
    setFilterCategory('ALL')
    setFilterStatus('ALL')
    setFilterSearch('')
    setMyReportsOnly(false)
  }

  const submitReportFinal = async () => {
    const formData = new FormData()
    formData.append('category', category)
    if (description.trim()) formData.append('description', description.trim())
    formData.append('location_text', locationText.trim())
    if (latitude !== null) formData.append('latitude', latitude)
    if (longitude !== null) formData.append('longitude', longitude)
    formData.append('image', selectedImage)

    setSubmitting(true)
    setSubmitError('')

    try {
      const headers = {}
      if (token) headers['Authorization'] = `Bearer ${token}`

      const response = await fetch('/api/v1/reports', {
        method: 'POST',
        headers,
        body: formData,
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to submit report.')
      }

      setPrecheckDuplicates([])
      setSuccessReport(data)
    } catch (err) {
      setSubmitError(err.message || 'Error connecting to server.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmitError('')
    setSuccessReport(null)
    setPrecheckNotice('')

    if (!token || !currentUser) {
      setSubmitError('You must sign in as a citizen or administrator to submit a report.')
      setActiveTab('auth')
      return
    }

    if (!selectedImage) {
      setSubmitError('Photo attachment is compulsory for reporting an issue.')
      return
    }

    if (!locationText.trim()) {
      setSubmitError('Please provide a location description.')
      return
    }

    if (description.trim() && description.trim().length > 2000) {
      setSubmitError('Description cannot exceed 2000 characters.')
      return
    }

    // Pre-submission duplicate check (unless user already saw the warning and clicked File Anyway)
    if (precheckDuplicates.length === 0) {
      setCheckingDuplicates(true)
      try {
        const res = await fetch('/api/v1/reports/check-duplicates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category,
            location_text: locationText.trim(),
            description: description.trim() || null,
            latitude,
            longitude,
          }),
        })
        if (res.ok) {
          const data = await res.json()
          if (data.matches && data.matches.length > 0) {
            setPrecheckDuplicates(data.matches)
            setCheckingDuplicates(false)
            return
          }
        } else {
          console.warn('Duplicate precheck returned status:', res.status)
          setPrecheckNotice('Duplicate precheck service returned an error; proceeding with submission.')
        }
      } catch (err) {
        console.warn('Duplicate precheck unavailable, proceeding with submission:', err)
        setPrecheckNotice('Duplicate precheck service was unreachable; proceeding with submission.')
      } finally {
        setCheckingDuplicates(false)
      }
    }

    await submitReportFinal()
  }

  if (activeTab === 'auth') {
    return (
      <AuthPage
        onAuthSuccess={(user, tok) => {
          setCurrentUser(user)
          setToken(tok)
          setActiveTab('browse')
        }}
        onBack={() => setActiveTab('browse')}
      />
    )
  }

  return (
    <div className="app-layout">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab)
          setSelectedReportId(null)
        }}
        currentUser={currentUser}
        isOpen={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
      />
      <div className="app-main-content">
        <TopBar
          currentUser={currentUser}
          backendStatus={backendStatus}
          onOpenAuth={() => setActiveTab('auth')}
          onLogout={handleLogout}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />
        <main className="app-page-body">

      {/* VIEW 1: Full Report Details Transition */}
      {selectedReportId !== null ? (
        <div className="case-container">
          <div className="case-nav-bar">
            <button
              type="button"
              className="cl-btn cl-btn-secondary cl-btn-sm"
              onClick={() => setSelectedReportId(null)}
            >
              Back to Reports
            </button>
            {detailReport && currentUser?.role === 'admin' && (
              <button
                type="button"
                className="cl-btn cl-btn-danger cl-btn-sm"
                onClick={handleDeleteReport}
                disabled={deletingReport}
              >
                {deletingReport ? 'Deleting...' : 'Delete Report'}
              </button>
            )}
          </div>

          {loadingDetail && (
            <div className="cl-loading-state">
              <h3 className="cl-heading-section" style={{ marginBottom: '4px' }}>
                Loading case record...
              </h3>
              <p className="cl-text-muted" style={{ margin: 0 }}>
                Retrieving report details, priority assessment, and audit history.
              </p>
            </div>
          )}

          {detailError && (
            <div className="cl-alert cl-alert-error browse-error-alert">
              <span>{detailError}</span>
              <button
                type="button"
                className="cl-btn cl-btn-secondary cl-btn-sm"
                onClick={() => setSelectedReportId(null)}
              >
                Return to List
              </button>
            </div>
          )}

          {detailReport && !loadingDetail && (
            <div className="case-stack">
              {detailReport.duplicate_of_report_id && (
                <div className="cl-alert cl-alert-warning case-duplicate-banner">
                  <div className="case-duplicate-banner-text">
                    <div className="case-duplicate-banner-title">
                      Duplicate Report Notice
                    </div>
                    <p style={{ margin: 0 }}>
                      This report has been marked as a duplicate of{' '}
                      <strong>Report #{detailReport.duplicate_of_report_id}</strong>
                      {detailReport.primary_report_status
                        ? ` (Current status: ${detailReport.primary_report_status})`
                        : ''}
                      . Please follow up on the primary report for ongoing repair updates.
                    </p>
                  </div>
                  <div className="case-duplicate-banner-actions">
                    <button
                      type="button"
                      className="cl-btn cl-btn-primary cl-btn-sm"
                      onClick={() => setSelectedReportId(detailReport.duplicate_of_report_id)}
                    >
                      View Primary Report #{detailReport.duplicate_of_report_id}
                    </button>
                    {canManageDuplicates && (
                      <button
                        type="button"
                        className="cl-btn cl-btn-secondary cl-btn-sm"
                        onClick={handleUnlinkDuplicate}
                        disabled={duplicateActionLoading}
                      >
                        Unlink Duplicate
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Main Civic Case Record */}
              <section className="cl-surface case-section">
                <div className="case-header">
                  <div>
                    <div className="case-eyebrow cl-tabular">
                      Civic Case #{detailReport.id}
                    </div>
                    <h1 className="cl-heading-page" style={{ marginBottom: '6px' }}>
                      {detailReport.category}
                    </h1>
                    <div className="case-submitted-date cl-tabular">
                      Submitted on {formatDate(detailReport.created_at)}
                    </div>
                  </div>
                  <div className="case-header-badges">
                    {detailReport.priority && (
                      <span className={`priority-badge ${getPriorityClass(detailReport.priority)}`}>
                        {detailReport.priority} Priority
                      </span>
                    )}
                    <span className={`status-badge ${getStatusClass(detailReport.status)}`}>
                      {detailReport.status}
                    </span>
                  </div>
                </div>

                {/* Citizen Description */}
                <div className="case-desc-section">
                  <span className="cl-label">Issue Description</span>
                  <p className="case-desc-text">
                    {detailReport.description
                      ? detailReport.description
                      : 'No additional description provided by the citizen.'}
                  </p>
                </div>

                {/* Structured Case Metadata & Location */}
                <div className="case-meta-row">
                  <div className="case-meta-item">
                    <span className="cl-label">Report ID</span>
                    <span className="case-meta-value cl-tabular">#{detailReport.id}</span>
                  </div>
                  <div className="case-meta-item">
                    <span className="cl-label">Date Submitted</span>
                    <span className="case-meta-value cl-tabular">
                      {formatDate(detailReport.created_at)}
                    </span>
                  </div>
                  <div className="case-meta-item case-meta-wide">
                    <span className="cl-label">Location &amp; Coordinates</span>
                    <span className="case-meta-value">{detailReport.location_text}</span>
                    {detailReport.latitude !== null && detailReport.longitude !== null && (
                      <div className="case-coords cl-tabular">
                        GPS Coordinates: {detailReport.latitude}, {detailReport.longitude}
                      </div>
                    )}
                  </div>
                </div>

                {/* Before/After Resolution Evidence OR Original Citizen Photograph */}
                {detailReport.status === 'Resolved' && detailReport.resolution_image_path ? (
                  <div className="case-proof-section">
                    <div className="case-proof-header">
                      <h2 className="cl-heading-section" style={{ margin: 0 }}>
                        Verified Municipal Resolution Evidence
                      </h2>
                      {detailReport.resolved_at && (
                        <span className="case-submitted-date cl-tabular">
                          Resolved on {formatDate(detailReport.resolved_at)}
                        </span>
                      )}
                    </div>

                    {detailReport.resolution_note && (
                      <div className="cl-alert cl-alert-success" style={{ marginBottom: '16px' }}>
                        <strong>Completion Remarks:</strong> {detailReport.resolution_note}
                      </div>
                    )}

                    <div className="case-proof-grid">
                      <div className="case-proof-col">
                        <div className="case-proof-label">Before (Citizen Submission)</div>
                        <div className="case-photo-frame">
                          <CasePhoto
                            src={detailReport.image_path}
                            alt="Before repair citizen submission"
                            frameClass="case-proof-img"
                          />
                        </div>
                      </div>
                      <div className="case-proof-col">
                        <div className="case-proof-label">After (Authority Repair Proof)</div>
                        <div className="case-photo-frame">
                          <CasePhoto
                            src={detailReport.resolution_image_path}
                            alt="After repair authority proof"
                            frameClass="case-proof-img"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="case-photo-block">
                    <span className="cl-label" style={{ marginBottom: '8px' }}>
                      Citizen-Submitted Photograph
                    </span>
                    <div className="case-photo-frame">
                      <CasePhoto
                        src={detailReport.image_path}
                        alt={`${detailReport.category} evidence`}
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* Priority Assessment (Authenticated Approved Authority & Admin Only) */}
              {canManageDuplicates && (
                <section className="cl-surface case-section">
                  <div className="case-section-header">
                    <div className="case-section-title-row">
                      <h2 className="cl-heading-section" style={{ margin: 0 }}>
                        Priority Assessment
                      </h2>
                      <span className={`priority-badge ${getPriorityClass(detailReport.priority)}`}>
                        {detailReport.priority || 'Low'}
                      </span>
                      <span className="case-score-text cl-tabular">
                        Rule Score: {detailReport.priority_score ?? '--'} / 100
                      </span>
                    </div>
                    <span className="case-source-label">
                      {detailReport.priority_source === 'manual_override'
                        ? 'Manual Override'
                        : 'Rule-Based'}
                    </span>
                  </div>

                  {detailReport.priority_source === 'manual_override' &&
                    detailReport.priority_override_note && (
                      <div className="cl-alert cl-alert-warning" style={{ marginBottom: '16px' }}>
                        <strong>Manual Override Reason:</strong>{' '}
                        {detailReport.priority_override_note}
                      </div>
                    )}

                  {detailReport.priority_factors && detailReport.priority_factors.length > 0 && (
                    <div className="case-factors-list">
                      {detailReport.priority_factors.map((f) => (
                        <div key={f.label} className="case-factor-row">
                          <div className="case-factor-main">
                            <span className="case-factor-label">{f.label}</span>
                            <span className="case-factor-detail">{f.detail}</span>
                          </div>
                          <span className="case-factor-pts cl-tabular">+{f.points} pts</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {detailReport.priority_disclaimer && (
                    <p className="case-disclaimer">{detailReport.priority_disclaimer}</p>
                  )}

                  <form onSubmit={handleOverridePriority} className="case-override-form">
                    <div className="case-subform-title">
                      Manual Priority Override (Authority / Admin)
                    </div>
                    {overrideSuccess && (
                      <div className="cl-alert cl-alert-success" style={{ marginBottom: '12px' }}>
                        {overrideSuccess}
                      </div>
                    )}
                    {overrideError && (
                      <div className="cl-alert cl-alert-error" style={{ marginBottom: '12px' }}>
                        {overrideError}
                      </div>
                    )}
                    <div className="case-override-controls">
                      <select
                        className="cl-select case-override-select"
                        value={overridePriority}
                        onChange={(e) => setOverridePriority(e.target.value)}
                        disabled={overrideSaving}
                        aria-label="Select priority override tier"
                      >
                        {PRIORITY_ORDER.map((pr) => (
                          <option key={pr} value={pr}>
                            {pr} Priority
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="cl-input case-override-input"
                        placeholder="Compulsory reason for override (min 5 chars)..."
                        value={overrideNote}
                        onChange={(e) => setOverrideNote(e.target.value)}
                        disabled={overrideSaving}
                        aria-label="Reason for manual priority override"
                      />
                      <button
                        type="submit"
                        className="cl-btn cl-btn-primary cl-btn-sm"
                        disabled={overrideSaving}
                      >
                        {overrideSaving ? 'Saving...' : 'Apply Override'}
                      </button>
                      {detailReport.priority_source === 'manual_override' && (
                        <button
                          type="button"
                          className="cl-btn cl-btn-secondary cl-btn-sm"
                          onClick={handleRevertPriority}
                          disabled={overrideSaving}
                        >
                          Revert to Auto
                        </button>
                      )}
                    </div>
                  </form>
                </section>
              )}

              {/* Linked Duplicate Reports (if this is a primary report) */}
              {detailReport.linked_duplicates && detailReport.linked_duplicates.length > 0 && (
                <section className="cl-surface case-section">
                  <div className="case-section-header">
                    <h2 className="cl-heading-section" style={{ margin: 0 }}>
                      Linked Duplicate Reports ({detailReport.linked_duplicates.length})
                    </h2>
                  </div>
                  <div className="case-linked-list">
                    {detailReport.linked_duplicates.map((child) => (
                      <div key={child.id} className="case-linked-row">
                        <div>
                          <div className="case-linked-title">
                            <span className="cl-tabular">Report #{child.id}</span> &middot;{' '}
                            {child.location_text}
                          </div>
                          <div className="case-linked-date cl-tabular">
                            Submitted {formatDate(child.created_at)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="cl-btn cl-btn-secondary cl-btn-sm"
                          onClick={() => setSelectedReportId(child.id)}
                        >
                          Inspect
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Authority/Admin: Potential Duplicate Suggestions */}
              {canManageDuplicates && !detailReport.duplicate_of_report_id && (
                <section className="cl-surface case-section">
                  <div className="case-section-header">
                    <div>
                      <h2 className="cl-heading-section" style={{ margin: 0 }}>
                        Potential Duplicate Suggestions
                      </h2>
                      <p className="cl-text-muted" style={{ margin: '4px 0 0 0' }}>
                        Suggestions only — an authority must review and decide whether to link or dismiss.
                      </p>
                    </div>
                    <span className="case-source-label">Authority Review</span>
                  </div>

                  {duplicateActionSuccess && (
                    <div className="cl-alert cl-alert-success" style={{ marginBottom: '12px' }}>
                      {duplicateActionSuccess}
                    </div>
                  )}
                  {duplicateActionError && (
                    <div className="cl-alert cl-alert-error" style={{ marginBottom: '12px' }}>
                      {duplicateActionError}
                    </div>
                  )}

                  {loadingDuplicates ? (
                    <p className="cl-text-muted" style={{ margin: 0 }}>
                      Scanning nearby and similar reports...
                    </p>
                  ) : duplicateSuggestions.length === 0 ? (
                    <p className="cl-text-muted" style={{ margin: 0 }}>
                      No potential duplicate reports detected within 150m or high text match.
                    </p>
                  ) : (
                    <div className="case-linked-list">
                      {duplicateSuggestions.map((sugg) => (
                        <div key={sugg.primary_report_id} className="case-linked-row">
                          <div className="case-sugg-info">
                            <div className="case-sugg-header">
                              <strong className="cl-tabular">
                                Report #{sugg.primary_report_id}
                              </strong>
                              <span className={`status-badge ${getStatusClass(sugg.status)}`}>
                                {sugg.status}
                              </span>
                              <span className="case-match-text cl-tabular">
                                {Math.min(100, Math.max(0, Math.round(sugg.score || 0)))}% Match
                              </span>
                            </div>
                            <div className="case-sugg-loc">{sugg.location_text}</div>
                            <div className="case-sugg-reasons">
                              {sugg.reasons.join(' · ')}
                            </div>
                          </div>
                          <div className="case-sugg-actions">
                            <button
                              type="button"
                              className="cl-btn cl-btn-secondary cl-btn-sm"
                              onClick={() => setSelectedReportId(sugg.primary_report_id)}
                            >
                              Inspect
                            </button>
                            <button
                              type="button"
                              className="cl-btn cl-btn-primary cl-btn-sm"
                              onClick={() => handleLinkDuplicate(sugg.primary_report_id)}
                              disabled={duplicateActionLoading}
                            >
                              Mark as Duplicate
                            </button>
                            <button
                              type="button"
                              className="cl-btn cl-btn-danger cl-btn-sm"
                              onClick={() => handleDismissDuplicate(sugg.primary_report_id)}
                              disabled={duplicateActionLoading}
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Department Review / Status Transition Panel */}
              <section className="cl-surface case-section">
                <div className="case-section-header">
                  <h2 className="cl-heading-section" style={{ margin: 0 }}>
                    Department Review
                  </h2>
                  <span className="case-source-label">Authority Action</span>
                </div>

                {statusUpdateSuccess && (
                  <div className="cl-alert cl-alert-success" style={{ marginBottom: '14px' }}>
                    {statusUpdateSuccess}
                  </div>
                )}

                {statusUpdateError && (
                  <div className="cl-alert cl-alert-error" style={{ marginBottom: '14px' }}>
                    {statusUpdateError}
                  </div>
                )}

                {!currentUser ? (
                  <div className="cl-alert cl-alert-info case-auth-prompt">
                    <div>
                      <strong>Authentication Required:</strong> Sign in with an approved Department Authority or Administrator account to update report statuses.
                    </div>
                    <button
                      type="button"
                      className="cl-btn cl-btn-primary cl-btn-sm"
                      onClick={() => setActiveTab('auth')}
                    >
                      Sign In
                    </button>
                  </div>
                ) : currentUser.role === 'citizen' ? (
                  <div className="cl-alert cl-alert-success">
                    <strong>Citizen Read-Only View:</strong> You are signed in as a citizen. Issue status transitions and audit notes can only be recorded by municipal officers.
                  </div>
                ) : currentUser.role === 'authority' &&
                  currentUser.account_status === 'pending_approval' ? (
                  <div className="cl-alert cl-alert-error">
                    <strong>Verification Pending:</strong> Your authority account is awaiting approval by the municipal administrator. Status updates are locked until your registration is verified.
                  </div>
                ) : detailReport.allowed_transitions &&
                  detailReport.allowed_transitions.length > 0 ? (
                  <form onSubmit={handleUpdateStatus}>
                    <span className="cl-label" style={{ marginBottom: '8px' }}>
                      Select Next Status
                    </span>
                    <div className="case-transition-group">
                      {detailReport.allowed_transitions.map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`case-transition-btn ${selectedNextStatus === st ? 'active' : ''}`}
                          onClick={() => setSelectedNextStatus(st)}
                          disabled={updatingStatus}
                        >
                          {st}
                        </button>
                      ))}
                    </div>

                    {selectedNextStatus === 'Resolved' ? (
                      <div className="cl-alert cl-alert-success">
                        <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                          Resolution Evidence Compulsory
                        </div>
                        <p style={{ margin: '0 0 12px 0' }}>
                          Marking an issue as Resolved strictly requires photographic proof of the repair and a completion note.
                        </p>
                        <button
                          type="button"
                          className="cl-btn cl-btn-primary"
                          onClick={() => setDetailResolutionModalOpen(true)}
                        >
                          Attach Proof Photo and Resolve
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="cl-field">
                          <label htmlFor="statusNote" className="cl-label">
                            Decision Note{' '}
                            {selectedNextStatus === 'Rejected' ? '* (Required)' : '(Optional)'}
                          </label>
                          <input
                            type="text"
                            id="statusNote"
                            className="cl-input"
                            placeholder={
                              selectedNextStatus === 'Rejected'
                                ? 'Explain reason for rejection (min 5 chars)...'
                                : 'Add an optional note (e.g. dispatched inspection team)...'
                            }
                            value={statusNote}
                            onChange={(e) => setStatusNote(e.target.value)}
                            disabled={updatingStatus}
                          />
                        </div>

                        <button
                          type="submit"
                          className="cl-btn cl-btn-primary"
                          disabled={updatingStatus || !selectedNextStatus}
                        >
                          {updatingStatus
                            ? 'Updating...'
                            : `Update Status to ${selectedNextStatus}`}
                        </button>
                      </>
                    )}
                  </form>
                ) : (
                  <p className="cl-text-muted" style={{ margin: 0 }}>
                    No further transitions available from current status.
                  </p>
                )}
              </section>

              {/* Chronological Audit History Timeline */}
              <section className="cl-surface case-section">
                <div className="case-section-header">
                  <h2 className="cl-heading-section" style={{ margin: 0 }}>
                    Audit History
                  </h2>
                </div>
                {detailReport.history && detailReport.history.length > 0 ? (
                  <div className="case-timeline">
                    {detailReport.history.map((h, idx) => {
                      const isLatest = idx === detailReport.history.length - 1
                      return (
                        <div key={h.id || idx} className="case-timeline-item">
                          <div
                            className={`case-timeline-dot ${isLatest ? 'latest' : ''}`}
                          />
                          <div className="case-timeline-meta">
                            <span className={`status-badge ${getStatusClass(h.new_status)}`}>
                              {h.new_status}
                            </span>
                            <span className="case-timeline-date cl-tabular">
                              {formatDate(h.created_at)}
                            </span>
                            {h.changed_by_user_id && (
                              <span className="case-timeline-actor cl-tabular">
                                User #{h.changed_by_user_id}
                              </span>
                            )}
                          </div>
                          {h.note && <div className="case-timeline-note">{h.note}</div>}
                          {h.evidence_image_path && (
                            <div style={{ marginTop: '6px' }}>
                              <a
                                href={h.evidence_image_path}
                                target="_blank"
                                rel="noreferrer"
                                className="case-evidence-link"
                              >
                                View Attached Resolution Proof
                              </a>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="cl-text-muted" style={{ margin: 0 }}>
                    No status changes, duplicate decisions, or priority overrides recorded yet.
                  </p>
                )}
              </section>

              <div className="case-bottom-actions">
                <button
                  type="button"
                  className="cl-btn cl-btn-secondary"
                  onClick={() => setSelectedReportId(null)}
                >
                  Back to Reports
                </button>
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'browse' ? (
        /* VIEW 2: Browse Reports List */
        <div className="browse-container">
          <div className="browse-header">
            <div className="browse-header-text">
              <h1 className="cl-heading-page">Browse Reports</h1>
              <p className="cl-text-muted" style={{ margin: 0 }}>
                Public civic infrastructure reports, status updates, and priority levels.
              </p>
            </div>
            <div className="browse-count cl-tabular">
              {reports.length} {reports.length === 1 ? 'report' : 'reports'}
            </div>
          </div>

          {/* Compact Filter Bar */}
          <div className="cl-surface browse-filters">
            <div className="browse-filters-row">
              <div className="browse-search-field">
                <input
                  type="text"
                  className="cl-input"
                  placeholder="Search keyword, location, or #ID..."
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  aria-label="Search reports by keyword, location, or report ID"
                />
              </div>

              <div className="browse-select-field">
                <select
                  className="cl-select"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  aria-label="Filter by category"
                >
                  <option value="ALL">All Categories</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="browse-select-field">
                <select
                  className="cl-select"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  aria-label="Filter by status"
                >
                  <option value="ALL">All Statuses</option>
                  {STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="cl-btn cl-btn-secondary cl-btn-sm"
                onClick={handleClearFilters}
              >
                Reset
              </button>
            </div>

            {currentUser && (
              <div className="browse-filters-extra">
                <label className="browse-my-toggle">
                  <input
                    type="checkbox"
                    checked={myReportsOnly}
                    onChange={(e) => setMyReportsOnly(e.target.checked)}
                  />
                  <span>Show only my submitted reports</span>
                </label>
              </div>
            )}
          </div>

          {reportsError && (
            <div className="cl-alert cl-alert-error browse-error-alert">
              <span>{reportsError}</span>
              <button
                type="button"
                className="cl-btn cl-btn-secondary cl-btn-sm"
                onClick={fetchReports}
              >
                Retry
              </button>
            </div>
          )}

          {loadingReports ? (
            <div className="cl-loading-state">
              <h3 className="cl-heading-section" style={{ marginBottom: '4px' }}>
                Loading civic reports...
              </h3>
              <p className="cl-text-muted" style={{ margin: 0 }}>
                Retrieving the latest submissions and status updates.
              </p>
            </div>
          ) : reports.length === 0 ? (
            <div className="cl-empty-state">
              <h3 className="cl-heading-section" style={{ marginBottom: '6px' }}>
                {filterCategory !== 'ALL' || filterStatus !== 'ALL' || filterSearch.trim() || myReportsOnly
                  ? 'No matching reports'
                  : 'No civic reports available'}
              </h3>
              <p className="cl-text-muted" style={{ margin: '0 0 16px 0' }}>
                {filterCategory !== 'ALL' || filterStatus !== 'ALL' || filterSearch.trim() || myReportsOnly
                  ? 'Try adjusting or resetting your active search and filter criteria.'
                  : 'No community infrastructure issues have been submitted yet.'}
              </p>
              {filterCategory !== 'ALL' || filterStatus !== 'ALL' || filterSearch.trim() || myReportsOnly ? (
                <button
                  type="button"
                  className="cl-btn cl-btn-secondary"
                  onClick={handleClearFilters}
                >
                  Reset Filters
                </button>
              ) : (
                <button
                  type="button"
                  className="cl-btn cl-btn-primary"
                  onClick={() => setActiveTab('report')}
                >
                  Report an Issue
                </button>
              )}
            </div>
          ) : (
            <div className="cl-surface browse-list">
              {reports.map((r) => (
                <article key={r.id} className="browse-row">
                  <div className="browse-row-media">
                    <ReportThumbnail src={r.image_path} alt={`${r.category} at ${r.location_text}`} />
                  </div>

                  <div className="browse-row-content">
                    <div className="browse-row-header">
                      <div className="browse-row-title-group">
                        <h2 className="browse-row-category">{r.category}</h2>
                        <span className="browse-row-id cl-tabular">Report #{r.id}</span>
                      </div>

                      <div className="browse-row-badges">
                        {r.priority && (
                          <span className={`priority-badge ${getPriorityClass(r.priority)}`}>
                            {r.priority}
                          </span>
                        )}
                        <span className={`status-badge ${getStatusClass(r.status)}`}>
                          {r.status}
                        </span>
                      </div>
                    </div>

                    <div className="browse-row-location">
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                      <span>{r.location_text}</span>
                    </div>

                    <p className="browse-row-desc">
                      {r.description
                        ? r.description.length > 160
                          ? `${r.description.substring(0, 160)}...`
                          : r.description
                        : 'No description provided.'}
                    </p>

                    <div className="browse-row-footer">
                      <div className="browse-row-meta cl-tabular">
                        <span>Submitted {formatDate(r.created_at)}</span>
                        {r.duplicate_of_report_id && (
                          <span className="browse-row-dup-note">
                            Duplicate of #{r.duplicate_of_report_id}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="cl-btn cl-btn-secondary cl-btn-sm"
                        onClick={() => setSelectedReportId(r.id)}
                      >
                        View Details
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : activeTab === 'authority' &&
        ((currentUser?.role === 'authority' && currentUser?.account_status === 'active') ||
          currentUser?.role === 'admin') ? (
        /* VIEW 3: Authority Operations Dashboard */
        <AuthorityDashboard
          token={token}
          currentUser={currentUser}
          onSelectReport={(id) => setSelectedReportId(id)}
        />
      ) : activeTab === 'admin' && currentUser?.role === 'admin' ? (
        /* VIEW 4: Administrator Authority Approvals */
        <AdminPanel token={token} />
      ) : activeTab === 'map' ? (
        /* VIEW 5: Interactive Map Explorer & Hotspots */
        <CivicMapExplorer onSelectReport={(id) => setSelectedReportId(id)} />
      ) : (
        /* VIEW 5: Report an Issue Form */
        <div className="report-form-container">
          <div className="report-form-header">
            <h1 className="cl-heading-page">Report an Issue</h1>
            <p className="cl-text-muted" style={{ margin: 0 }}>
              Submit neighborhood infrastructure concerns with location details and photo evidence for municipal review.
            </p>
          </div>

          {successReport ? (
            <div className="cl-surface report-success-card">
              <h2 className="cl-heading-section" style={{ marginBottom: '6px' }}>
                Report Successfully Submitted
              </h2>
              <p className="cl-text-muted" style={{ margin: '0 0 18px 0' }}>
                Your report has been securely registered in the municipal database and queued for departmental review.
              </p>
              <div className="report-receipt-grid">
                <div className="report-receipt-row">
                  <span className="report-receipt-label">Report ID</span>
                  <span className="report-receipt-value cl-tabular">#{successReport.id}</span>
                </div>
                <div className="report-receipt-row">
                  <span className="report-receipt-label">Status</span>
                  <span className="report-receipt-value">
                    <span className={`status-badge ${getStatusClass(successReport.status)}`}>
                      {successReport.status}
                    </span>
                  </span>
                </div>
                <div className="report-receipt-row">
                  <span className="report-receipt-label">Category</span>
                  <span className="report-receipt-value">{successReport.category}</span>
                </div>
                <div className="report-receipt-row">
                  <span className="report-receipt-label">Location</span>
                  <span className="report-receipt-value">{successReport.location_text}</span>
                </div>
                {successReport.image_path && (
                  <div className="report-receipt-row">
                    <span className="report-receipt-label">Attached Photo</span>
                    <span className="report-receipt-value">
                      <a
                        href={successReport.image_path}
                        target="_blank"
                        rel="noreferrer"
                        className="case-evidence-link"
                      >
                        View uploaded evidence photo
                      </a>
                    </span>
                  </div>
                )}
              </div>
              <div className="report-success-actions">
                <button
                  type="button"
                  className="cl-btn cl-btn-primary"
                  onClick={() => {
                    resetForm()
                    setSelectedReportId(successReport.id)
                  }}
                >
                  View in Details
                </button>
                <button
                  type="button"
                  className="cl-btn cl-btn-secondary"
                  onClick={resetForm}
                >
                  Submit Another Report
                </button>
              </div>
            </div>
          ) : (
            <div className="cl-surface report-card-surface">
              <form onSubmit={handleSubmit} className="report-form-body">
                {!currentUser && (
                  <div className="cl-alert cl-alert-warning report-auth-notice">
                    <div className="report-auth-notice-text">
                      <strong>Citizen Sign-In Required:</strong> Community issue reporting requires an active citizen or administrator account to maintain neighborhood accountability and transparency.
                    </div>
                    <button
                      type="button"
                      className="cl-btn cl-btn-primary cl-btn-sm"
                      onClick={() => setActiveTab('auth')}
                    >
                      Sign In / Register
                    </button>
                  </div>
                )}

                {submitError && (
                  <div className="cl-alert cl-alert-error">{submitError}</div>
                )}

                {precheckNotice && (
                  <div className="cl-alert cl-alert-warning">{precheckNotice}</div>
                )}

                {/* Section 1: Issue Category */}
                <section className="report-form-section">
                  <div className="report-section-header">
                    <h2 className="cl-heading-section" style={{ margin: 0 }}>
                      1. Issue Category
                    </h2>
                    <span className="report-req-tag">Required</span>
                  </div>
                  <p className="cl-text-muted" style={{ margin: '4px 0 12px 0' }}>
                    Select the category that best describes the civic infrastructure problem.
                  </p>
                  <div className="report-category-grid" role="radiogroup" aria-label="Issue Category">
                    {CATEGORIES.map((cat) => {
                      const isSelected = category === cat
                      return (
                        <label
                          key={cat}
                          className={`report-category-option ${isSelected ? 'selected' : ''}`}
                        >
                          <input
                            type="radio"
                            name="category"
                            value={cat}
                            checked={isSelected}
                            onChange={(e) => setCategory(e.target.value)}
                            disabled={submitting}
                          />
                          <span className="report-category-label">{cat}</span>
                        </label>
                      )
                    })}
                  </div>
                </section>

                {/* Section 2: Description */}
                <section className="report-form-section">
                  <div className="report-section-header">
                    <label htmlFor="description" className="cl-heading-section" style={{ margin: 0 }}>
                      2. Issue Description
                    </label>
                    <span className="report-opt-tag">Optional</span>
                  </div>
                  <p className="cl-text-muted" style={{ margin: '4px 0 12px 0' }}>
                    Include details about severity, nearby landmarks, or safety hazards to help crews respond faster.
                  </p>
                  <textarea
                    id="description"
                    className="cl-textarea report-input-textarea"
                    rows="4"
                    placeholder="Describe the issue severity, hazards, or nearby landmarks (optional)..."
                    value={description}
                    maxLength={2000}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={submitting}
                  />
                  <div className="char-counter cl-tabular">
                    {description.length} / 2000 characters
                  </div>
                </section>

                {/* Section 3: Photographic Evidence */}
                <section className="report-form-section">
                  <div className="report-section-header">
                    <label htmlFor="photo" className="cl-heading-section" style={{ margin: 0 }}>
                      3. Photographic Evidence
                    </label>
                    <span className="report-req-tag">Required</span>
                  </div>
                  <p className="cl-text-muted" style={{ margin: '4px 0 12px 0' }}>
                    Clear photographs help authorities verify and prioritize the issue. Accepted formats: JPEG, PNG, WebP (max 5 MB).
                  </p>
                  <div className="report-file-control">
                    <input
                      type="file"
                      id="photo"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageChange}
                      disabled={submitting}
                      required
                    />
                  </div>

                  {imagePreview && (
                    <div className="report-preview-container">
                      <img
                        src={imagePreview}
                        alt="Selected issue evidence preview"
                        className="report-preview-image"
                      />
                      <button
                        type="button"
                        className="cl-btn cl-btn-secondary cl-btn-sm"
                        onClick={handleRemoveImage}
                        disabled={submitting}
                      >
                        Remove Photo
                      </button>
                    </div>
                  )}
                </section>

                {/* Section 4: Location & Map Pin */}
                <section className="report-form-section">
                  <div className="report-section-header">
                    <label htmlFor="location" className="cl-heading-section" style={{ margin: 0 }}>
                      4. Issue Location
                    </label>
                    <span className="report-req-tag">Required</span>
                  </div>
                  <p className="cl-text-muted" style={{ margin: '4px 0 12px 0' }}>
                    Provide a street address or landmark, and optionally pin the exact spot using GPS, address search, or the map.
                  </p>

                  <div className="cl-field" style={{ marginBottom: '12px' }}>
                    <label htmlFor="location" className="cl-label">
                      Address or Landmark <span className="report-field-req">*</span>
                    </label>
                    <input
                      type="text"
                      id="location"
                      className="cl-input"
                      placeholder="e.g. Near Market Gate 2, 5th Cross Road"
                      value={locationText}
                      onChange={(e) => {
                        setLocationText(e.target.value)
                        setIsLocationAutoFilled(false)
                      }}
                      disabled={submitting}
                      required
                    />
                  </div>

                  <div className="report-geo-actions">
                    <button
                      type="button"
                      className="cl-btn cl-btn-secondary cl-btn-sm"
                      onClick={handleDetectLocation}
                      disabled={submitting || geoLoading}
                    >
                      {geoLoading ? 'Detecting GPS...' : 'Detect My Location'}
                    </button>
                    {exifCoords &&
                      (latitude !== exifCoords.lat || longitude !== exifCoords.lng) && (
                        <button
                          type="button"
                          className="cl-btn cl-btn-secondary cl-btn-sm"
                          onClick={handleUsePhotoLocation}
                          disabled={submitting}
                        >
                          Use Photo Location
                        </button>
                      )}
                    {latitude !== null && longitude !== null ? (
                      <span className="report-coords-badge cl-tabular">
                        Pinned: {latitude}, {longitude}
                        {accuracyMeters !== null && ` (±${Math.round(accuracyMeters)}m)`}
                      </span>
                    ) : (
                      <span className="report-coords-empty">
                        No map pin placed yet
                      </span>
                    )}
                    {reverseGeoLoading && (
                      <span className="report-geo-resolving">Resolving address...</span>
                    )}
                  </div>

                  {exifStatus && (
                    <div className="report-exif-status">{exifStatus}</div>
                  )}

                  {geoError && (
                    <div className="cl-alert cl-alert-error" style={{ marginTop: '10px' }}>
                      {geoError}
                    </div>
                  )}

                  <div style={{ marginTop: '12px' }}>
                    <LocationPickerMap
                      latitude={latitude}
                      longitude={longitude}
                      accuracyMeters={accuracyMeters}
                      onChange={({ lat, lng, label }) => {
                        setLatitude(lat)
                        setLongitude(lng)
                        setAccuracyMeters(null)
                        setExifStatus('')
                        if (label) {
                          if (!locationText.trim() || isLocationAutoFilled) {
                            setLocationText(label)
                            setIsLocationAutoFilled(true)
                          }
                        } else {
                          reverseGeocodeLocation(lat, lng)
                        }
                      }}
                    />
                  </div>
                </section>

                {precheckDuplicates.length > 0 && (
                  <div className="cl-alert cl-alert-warning precheck-warning-banner">
                    <div className="precheck-warning-title">
                      Possible Duplicate Report{precheckDuplicates.length > 1 ? 's' : ''} Found
                    </div>
                    <p className="precheck-warning-desc">
                      These are possible duplicate suggestions in the same category nearby, not confirmed duplicates. You can follow an existing report for updates, or file your report anyway if this is a separate issue.
                    </p>
                    <div className="precheck-matches-list">
                      {precheckDuplicates.map((match) => (
                        <div key={match.primary_report_id} className="precheck-match-card">
                          <div className="precheck-match-info">
                            <div className="duplicate-sugg-header">
                              <strong className="cl-tabular">Report #{match.primary_report_id}</strong>
                              <span className={`status-badge ${getStatusClass(match.status)}`}>
                                {match.status}
                              </span>
                              <span className="duplicate-score-pill cl-tabular">
                                {Math.min(100, Math.max(0, Math.round(match.score || 0)))}% Match
                              </span>
                            </div>
                            <div className="duplicate-sugg-loc">{match.location_text}</div>
                            <div className="duplicate-sugg-reasons">{match.reasons.join(' · ')}</div>
                          </div>
                          <button
                            type="button"
                            className="cl-btn cl-btn-secondary cl-btn-sm"
                            onClick={() => {
                              setPrecheckDuplicates([])
                              setActiveTab('browse')
                              setSelectedReportId(match.primary_report_id)
                            }}
                          >
                            Follow Report #{match.primary_report_id}
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="precheck-actions">
                      <button
                        type="button"
                        className="cl-btn cl-btn-primary"
                        onClick={submitReportFinal}
                        disabled={submitting}
                      >
                        {submitting ? 'Submitting Report...' : 'File Anyway'}
                      </button>
                      <button
                        type="button"
                        className="cl-btn cl-btn-ghost"
                        onClick={() => setPrecheckDuplicates([])}
                        disabled={submitting}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="report-submit-row">
                  <button
                    type="submit"
                    className="cl-btn cl-btn-primary report-submit-btn"
                    disabled={submitting || checkingDuplicates}
                  >
                    {checkingDuplicates
                      ? 'Checking for Similar Reports...'
                      : submitting
                      ? 'Submitting Report...'
                      : 'Submit Report'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Resolution Evidence Modal for Details View */}
      {detailResolutionModalOpen && detailReport && (
        <ResolutionEvidenceModal
          isOpen={detailResolutionModalOpen}
          report={detailReport}
          token={token}
          onClose={() => setDetailResolutionModalOpen(false)}
          onSuccess={(updated) => {
            setDetailReport(updated)
            setSelectedNextStatus(updated.allowed_transitions?.[0] || '')
            setStatusNote('')
            setStatusUpdateSuccess('Report verified and resolved with resolution proof!')
            fetchReports()
          }}
        />
      )}
        </main>
      </div>
    </div>
  )
}

export default App

