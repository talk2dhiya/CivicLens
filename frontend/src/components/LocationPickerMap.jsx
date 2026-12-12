import React, { useEffect, useMemo, useState } from 'react'
import { MapContainer, TileLayer, Marker, Circle, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// Custom SVG Pin icon for location picking
const createPickerIcon = () =>
  L.divIcon({
    className: 'custom-picker-pin',
    html: `
      <div style="
        position: relative;
        width: 32px;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
      ">
        <svg width="32" height="40" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M16 0C7.16344 0 0 7.16344 0 16C0 26 16 40 16 40C16 40 32 26 32 16C32 7.16344 24.8366 0 16 0Z" fill="#163323"/>
          <circle cx="16" cy="16" r="7" fill="white"/>
          <circle cx="16" cy="16" r="4" fill="#163323"/>
        </svg>
      </div>
    `,
    iconSize: [32, 40],
    iconAnchor: [16, 40],
  })

// Click listener inside Leaflet map
function MapClickHandler({ onSelectLocation }) {
  useMapEvents({
    click(e) {
      onSelectLocation({
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      })
    },
  })
  return null
}

// Controller to auto-pan when coordinates update from outside (e.g. GPS, search, EXIF)
function MapCenterController({ center, zoom }) {
  const map = useMap()
  useEffect(() => {
    if (center && center[0] !== undefined && center[1] !== undefined) {
      map.flyTo(center, zoom || 15, { duration: 0.8 })
    }
  }, [center, zoom, map])
  return null
}

export default function LocationPickerMap({
  latitude,
  longitude,
  accuracyMeters = null,
  onChange,
  defaultCenter = [
    Number(import.meta.env.VITE_MAP_CENTER_LAT) || 12.9165,
    Number(import.meta.env.VITE_MAP_CENTER_LNG) || 79.1325,
  ],
  defaultZoom = Number(import.meta.env.VITE_MAP_DEFAULT_ZOOM) || 13,
}) {
  const hasCoords = latitude !== null && longitude !== null && !isNaN(latitude) && !isNaN(longitude)
  const currentPos = hasCoords ? [Number(latitude), Number(longitude)] : defaultCenter
  const pinIcon = useMemo(() => createPickerIcon(), [])

  const [searchText, setSearchText] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState([])
  const [searchFeedback, setSearchFeedback] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)

  const handleMarkerDragEnd = (e) => {
    const latlng = e.target.getLatLng()
    onChange({
      lat: Number(latlng.lat.toFixed(6)),
      lng: Number(latlng.lng.toFixed(6)),
    })
  }

  const handleAddressSearch = async () => {
    const query = searchText.trim()
    if (query.length < 2) {
      setSearchFeedback('Enter at least 2 characters to search an address or landmark.')
      setSearchResults([])
      setShowDropdown(false)
      return
    }

    setSearching(true)
    setSearchFeedback('')
    try {
      const res = await fetch(`/api/v1/geocode/search?q=${encodeURIComponent(query)}&limit=5`)
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.detail || 'Address search failed.')
      }
      if (data.unavailable) {
        setSearchFeedback('Address lookup service is temporarily unavailable. You can still click the map directly.')
        setSearchResults([])
        setShowDropdown(false)
      } else if (!data.results || data.results.length === 0) {
        setSearchFeedback('No matching locations found. Try a broader street or area name.')
        setSearchResults([])
        setShowDropdown(false)
      } else {
        setSearchResults(data.results)
        setShowDropdown(true)
      }
    } catch (err) {
      setSearchFeedback(err.message || 'Unable to search address right now.')
      setSearchResults([])
      setShowDropdown(false)
    } finally {
      setSearching(false)
    }
  }

  const handleSelectSearchResult = (item) => {
    setSearchText(item.label)
    setShowDropdown(false)
    setSearchFeedback('')
    onChange({
      lat: item.latitude,
      lng: item.longitude,
      label: item.label,
    })
  }

  return (
    <div className="location-picker-container">
      {/* Forward Geocoding Search Bar */}
      <div className="picker-search-wrapper">
        <div className="picker-search-row">
          <input
            type="text"
            className="cl-input picker-search-input"
            placeholder="Find address, street, or landmark..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                handleAddressSearch()
              }
            }}
            aria-label="Search address, street, or landmark"
          />
          <button
            type="button"
            className="cl-btn cl-btn-primary cl-btn-sm picker-search-btn"
            onClick={handleAddressSearch}
            disabled={searching}
          >
            {searching ? 'Searching...' : 'Find Address'}
          </button>
        </div>

        {showDropdown && searchResults.length > 0 && (
          <div className="picker-search-results" role="listbox">
            {searchResults.map((item, idx) => (
              <button
                key={`${item.latitude}-${item.longitude}-${idx}`}
                type="button"
                className="picker-search-result-item"
                onClick={() => handleSelectSearchResult(item)}
              >
                <span className="picker-result-title">{item.label}</span>
                <span className="picker-result-sub">{item.display_name}</span>
              </button>
            ))}
          </div>
        )}

        {searchFeedback && (
          <div className="picker-search-feedback">{searchFeedback}</div>
        )}
      </div>

      <div className="picker-map-help">
        <span>Click anywhere on the map or drag the pin to set the exact issue location.</span>
        {hasCoords && (
          <span className="picker-coords-badge cl-tabular">
            {latitude}, {longitude}
          </span>
        )}
      </div>

      {hasCoords && accuracyMeters !== null && accuracyMeters > 100 && (
        <div className="picker-accuracy-hint">
          Location accuracy is approximate (±{Math.round(accuracyMeters)}m). Drag the pin or search your street for exact placement.
        </div>
      )}

      <div className="picker-map-frame">
        <MapContainer
          center={currentPos}
          zoom={hasCoords ? 15 : defaultZoom}
          minZoom={3}
          maxZoom={19}
          style={{ height: '100%', width: '100%' }}
          scrollWheelZoom={false}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxNativeZoom={18}
            maxZoom={19}
          />

          <MapClickHandler onSelectLocation={onChange} />
          {hasCoords && (
            <MapCenterController center={currentPos} zoom={15} />
          )}

          {hasCoords && accuracyMeters !== null && accuracyMeters > 0 && (
            <Circle
              center={currentPos}
              radius={accuracyMeters}
              pathOptions={{
                color: '#2d5a3f',
                fillColor: '#2d5a3f',
                fillOpacity: 0.12,
                weight: 1,
                dashArray: '4, 4',
              }}
            />
          )}

          {hasCoords && (
            <Marker
              position={currentPos}
              draggable={true}
              eventHandlers={{ dragend: handleMarkerDragEnd }}
              icon={pinIcon}
            />
          )}
        </MapContainer>
      </div>
    </div>
  )
}
