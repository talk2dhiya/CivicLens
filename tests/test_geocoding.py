"""
Unit and endpoint tests for backend/services/geocoding.py and geocoding routes.
"""

import json
import urllib.error
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from backend.main import geocode_reverse_endpoint, geocode_search_endpoint
from backend.services.geocoding import clear_geocoding_cache


class _DummyResponse:
    def __init__(self, payload):
        self._raw = json.dumps(payload).encode("utf-8")

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


def test_geocode_search_success_and_cache():
    clear_geocoding_cache()
    mock_payload = [
        {
            "lat": "12.916500",
            "lon": "79.132500",
            "display_name": "Anna Salai, Vellore, Tamil Nadu, India",
            "address": {
                "road": "Anna Salai",
                "suburb": "Kosapet",
                "city": "Vellore",
            },
        }
    ]

    with patch("urllib.request.urlopen", return_value=_DummyResponse(mock_payload)) as mock_open:
        body1 = geocode_search_endpoint(q="Anna Salai Vellore", limit=5)
        assert body1["unavailable"] is False
        assert len(body1["results"]) == 1
        assert body1["results"][0]["label"] == "Anna Salai, Kosapet, Vellore"
        assert body1["results"][0]["latitude"] == 12.9165
        assert body1["results"][0]["longitude"] == 79.1325

        # Second identical call should hit in-memory cache
        body2 = geocode_search_endpoint(q="Anna Salai Vellore", limit=5)
        assert body2["results"] == body1["results"]
        assert mock_open.call_count == 1


def test_geocode_reverse_success():
    clear_geocoding_cache()
    mock_payload = {
        "display_name": "Katpadi Road, Vellore, Tamil Nadu, India",
        "address": {
            "road": "Katpadi Road",
            "neighbourhood": "Gandhi Nagar",
            "city": "Vellore",
        },
    }

    with patch("urllib.request.urlopen", return_value=_DummyResponse(mock_payload)):
        body = geocode_reverse_endpoint(lat=12.9698, lng=79.1559)
        assert body["unavailable"] is False
        assert body["address"] == "Katpadi Road, Gandhi Nagar, Vellore"


def test_geocode_validation_errors():
    with pytest.raises(HTTPException) as exc_short:
        geocode_search_endpoint(q="a")
    assert exc_short.value.status_code == 400

    with pytest.raises(HTTPException) as exc_lat:
        geocode_reverse_endpoint(lat=95.0, lng=79.1)
    assert exc_lat.value.status_code == 400

    with pytest.raises(HTTPException) as exc_lng:
        geocode_reverse_endpoint(lat=12.9, lng=-200.0)
    assert exc_lng.value.status_code == 400


def test_geocode_network_failure_graceful_fallback():
    clear_geocoding_cache()
    with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
        res_search = geocode_search_endpoint(q="Market Road")
        assert res_search["unavailable"] is True
        assert res_search["results"] == []

        res_rev = geocode_reverse_endpoint(lat=12.9165, lng=79.1325)
        assert res_rev["unavailable"] is True
        assert res_rev["address"] == ""
