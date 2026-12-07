import React from 'react'

export default function TopBar({
  currentUser,
  backendStatus,
  onOpenAuth,
  onLogout,
  onOpenMobileNav,
}) {
  const statusLabel =
    backendStatus === 'online'
      ? 'Backend Online'
      : backendStatus === 'checking'
      ? 'Checking Server...'
      : 'Backend Offline'

  return (
    <header className="app-topbar">
      {/* Left: Mobile navigation trigger + brand on small screens */}
      <div className="topbar-left">
        {onOpenMobileNav && (
          <button
            type="button"
            className="topbar-menu-btn"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        )}
        <span className="topbar-mobile-brand">CivicLens</span>
      </div>

      {/* Right: Connectivity & User Session */}
      <div className="topbar-actions">
        <div
          className={`topbar-status-chip ${backendStatus}`}
          title={`API server status: ${statusLabel}`}
          aria-live="polite"
        >
          <span className={`topbar-status-dot ${backendStatus}`} />
          <span className="topbar-status-text">{statusLabel}</span>
        </div>

        <span className="topbar-divider" aria-hidden="true" />

        {currentUser ? (
          <div className="topbar-user-section">
            <div className="topbar-user-info">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="topbar-avatar-icon"
                aria-hidden="true"
              >
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span className="topbar-user-name">{currentUser.display_name}</span>
              <span className="topbar-user-sep" aria-hidden="true">&middot;</span>
              <span className="topbar-role-tag">
                {currentUser.role === 'admin'
                  ? 'Admin'
                  : currentUser.role === 'authority'
                  ? `Authority (${currentUser.department || 'Officer'})`
                  : 'Citizen'}
              </span>
              {currentUser.role === 'authority' &&
                currentUser.account_status === 'pending_approval' && (
                  <span className="topbar-pending-tag">Pending Verification</span>
                )}
            </div>
            <button
              type="button"
              className="cl-btn cl-btn-secondary cl-btn-sm"
              onClick={onLogout}
            >
              Sign Out
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="cl-btn cl-btn-primary cl-btn-sm"
            onClick={onOpenAuth}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
              <polyline points="10 17 15 12 10 7" />
              <line x1="15" y1="12" x2="3" y2="12" />
            </svg>
            Sign In / Register
          </button>
        )}
      </div>
    </header>
  )
}
