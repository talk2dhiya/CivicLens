import React from 'react'

function NavIcon({ name }) {
  const props = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className: 'sidebar-nav-icon',
    'aria-hidden': true,
  }

  switch (name) {
    case 'browse':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      )
    case 'map':
      return (
        <svg {...props}>
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      )
    case 'report':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <line x1="12" y1="8" x2="12" y2="16" />
          <line x1="8" y1="12" x2="16" y2="12" />
        </svg>
      )
    case 'authority':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="9" />
          <rect x="14" y="3" width="7" height="5" />
          <rect x="14" y="12" width="7" height="9" />
          <rect x="3" y="16" width="7" height="5" />
        </svg>
      )
    case 'admin':
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <polyline points="9 12 11 14 15 10" />
        </svg>
      )
    default:
      return null
  }
}

export default function Sidebar({
  activeTab,
  onSelectTab,
  currentUser,
  isOpen = false,
  onClose,
}) {
  const isAuthority =
    (currentUser?.role === 'authority' && currentUser?.account_status === 'active') ||
    currentUser?.role === 'admin'
  const isAdmin = currentUser?.role === 'admin'

  const handleNavClick = (tab) => {
    onSelectTab(tab)
    if (onClose) onClose()
  }

  return (
    <>
      {isOpen && (
        <div
          className="sidebar-mobile-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside className={`app-sidebar ${isOpen ? 'mobile-open' : ''}`} aria-label="Main navigation">
        {/* Brand Header */}
        <div className="sidebar-brand">
          <div className="sidebar-brand-row">
            <div>
              <div className="sidebar-brand-title">CivicLens</div>
              <div className="sidebar-brand-subtitle">Civic Information Platform</div>
            </div>
            {onClose && (
              <button
                type="button"
                className="sidebar-mobile-close"
                onClick={onClose}
                aria-label="Close navigation menu"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="sidebar-nav">
          <div className="sidebar-nav-section-label">Public Access</div>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'browse' ? 'active' : ''}`}
            onClick={() => handleNavClick('browse')}
            aria-current={activeTab === 'browse' ? 'page' : undefined}
          >
            <NavIcon name="browse" />
            <span className="nav-item-label">Browse Reports</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'map' ? 'active' : ''}`}
            onClick={() => handleNavClick('map')}
            aria-current={activeTab === 'map' ? 'page' : undefined}
          >
            <NavIcon name="map" />
            <span className="nav-item-label">Map and Hotspots</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'report' ? 'active' : ''}`}
            onClick={() => handleNavClick('report')}
            aria-current={activeTab === 'report' ? 'page' : undefined}
          >
            <NavIcon name="report" />
            <span className="nav-item-label">Report an Issue</span>
          </button>

          {/* Municipal Operations & Administration (Role Protected) */}
          {(isAuthority || isAdmin) && (
            <>
              <div className="sidebar-nav-section-label">Operations</div>
              {isAuthority && (
                <button
                  type="button"
                  className={`sidebar-nav-item ${activeTab === 'authority' ? 'active' : ''}`}
                  onClick={() => handleNavClick('authority')}
                  aria-current={activeTab === 'authority' ? 'page' : undefined}
                >
                  <NavIcon name="authority" />
                  <span className="nav-item-label">Operations Dashboard</span>
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  className={`sidebar-nav-item ${activeTab === 'admin' ? 'active' : ''}`}
                  onClick={() => handleNavClick('admin')}
                  aria-current={activeTab === 'admin' ? 'page' : undefined}
                >
                  <NavIcon name="admin" />
                  <span className="nav-item-label">Admin Panel</span>
                </button>
              )}
            </>
          )}
        </nav>

        {/* Sidebar Footer / Session Summary */}
        <div className="sidebar-footer">
          {currentUser ? (
            <div className="sidebar-user-block">
              <div className="sidebar-user-name">{currentUser.display_name}</div>
              <div className="sidebar-user-role">
                {currentUser.role === 'admin'
                  ? 'Administrator'
                  : currentUser.role === 'authority'
                  ? `Authority · ${currentUser.department || 'Officer'}`
                  : 'Citizen'}
              </div>
              {currentUser.role === 'authority' &&
                currentUser.account_status === 'pending_approval' && (
                  <div className="sidebar-status-warning">Pending Approval</div>
                )}
            </div>
          ) : (
            <div className="sidebar-user-block">
              <div className="sidebar-user-role">Public Access</div>
              <div className="sidebar-user-hint">Sign in to report or manage issues</div>
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
