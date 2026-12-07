import React, { useState, useEffect } from 'react'

export default function ResolutionEvidenceModal({
  isOpen,
  report,
  token,
  onClose,
  onSuccess,
}) {
  const [photo, setPhoto] = useState(null)
  const [photoPreview, setPhotoPreview] = useState(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, submitting, onClose])

  if (!isOpen || !report) return null

  const handleImageChange = (e) => {
    const file = e.target.files[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setError('Resolution proof photo must be smaller than 5MB.')
      e.target.value = ''
      return
    }

    setError('')
    setPhoto(file)
    setPhotoPreview(URL.createObjectURL(file))
  }

  const handleRemovePhoto = () => {
    setPhoto(null)
    if (photoPreview) URL.revokeObjectURL(photoPreview)
    setPhotoPreview(null)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    if (!photo) {
      setError('A resolution proof photo is strictly compulsory before marking an issue as Resolved.')
      return
    }

    if (!note.trim() || note.trim().length < 5) {
      setError('Please provide a completion note of at least 5 characters explaining the repair or action taken.')
      return
    }

    setSubmitting(true)
    try {
      const formData = new FormData()
      formData.append('image', photo)
      formData.append('note', note.trim())

      const res = await fetch(`/api/v1/reports/${report.id}/resolution-evidence`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.detail || 'Failed to submit resolution evidence.')
      }

      onSuccess(data)
      handleRemovePhoto()
      setNote('')
      onClose()
    } catch (err) {
      setError(err.message || 'Error uploading resolution evidence.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="cl-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Resolve Issue with Verification Proof"
    >
      <div className="cl-modal res-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="res-modal-header">
          <div>
            <h2 className="cl-heading-section" style={{ margin: '0 0 2px 0' }}>
              Resolve Issue with Verification Proof
            </h2>
            <span className="res-modal-sub cl-tabular">
              Report #{report.id} &middot; {report.category}
            </span>
          </div>
          <button
            type="button"
            className="cl-btn cl-btn-secondary cl-btn-sm"
            onClick={onClose}
            disabled={submitting}
          >
            Close
          </button>
        </div>

        {error && (
          <div className="cl-alert cl-alert-error" style={{ marginBottom: '14px' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="cl-alert cl-alert-success" style={{ marginBottom: '16px' }}>
            <strong>Public Transparency Requirement:</strong> Municipal resolution requires an after-repair photo proof and completion note. Citizens and supervisors will inspect this evidence in the verified timeline.
          </div>

          <div className="cl-field">
            <label htmlFor="res-photo" className="cl-label">
              After-Repair Proof Photo <span className="report-field-req">* (Compulsory)</span>
            </label>
            <div className="report-file-control">
              <input
                type="file"
                id="res-photo"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleImageChange}
                disabled={submitting}
                required
              />
            </div>
            <p className="cl-text-muted" style={{ margin: '4px 0 0 0', fontSize: '13px' }}>
              Upload photographic evidence showing the resolved condition (JPEG, PNG, WebP up to 5 MB).
            </p>

            {photoPreview && (
              <div className="res-preview-wrapper">
                <img
                  src={photoPreview}
                  alt="Resolution proof preview"
                  className="res-preview-img"
                />
                <button
                  type="button"
                  className="cl-btn cl-btn-secondary cl-btn-sm"
                  onClick={handleRemovePhoto}
                  disabled={submitting}
                >
                  Remove Photo
                </button>
              </div>
            )}
          </div>

          <div className="cl-field">
            <label htmlFor="res-note" className="cl-label">
              Resolution Remarks / Actions Completed{' '}
              <span className="report-field-req">* (Min 5 chars)</span>
            </label>
            <textarea
              id="res-note"
              className="cl-textarea"
              rows="3"
              placeholder="Detail the work done (e.g. repaved road section, cleaned up overflow, replaced fixture)..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="res-modal-actions">
            <button
              type="button"
              className="cl-btn cl-btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="cl-btn cl-btn-primary"
              disabled={submitting || !photo || note.trim().length < 5}
            >
              {submitting ? 'Submitting Proof...' : 'Verify and Mark as Resolved'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
