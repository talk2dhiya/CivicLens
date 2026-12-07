# CivicLens
AI-powered civic issue reporting, prioritisation, and resolution platform.

CivicLens helps residents report local civic infrastructure issues (potholes, water leaks, garbage overflow, broken streetlights) and assists municipal departments in prioritizing, routing, and verifying resolutions.

---

## Project Structure

```text
CivicLens/
├── frontend/             # React web application (Vite)
├── backend/              # FastAPI backend API
├── models/               # Model weights and artifacts
│   ├── vision/           # Computer vision models (e.g. damage detection)
│   ├── text/             # NLP models (e.g. duplicate detection)
│   └── prediction/       # Hotspot & predictive analytics models
├── datasets/             # Dataset documentation and raw data
│   └── README.md
├── notebooks/            # Jupyter notebooks for experimentation
├── results/              # Evaluation outputs, metrics, and logs
├── requirements.txt      # Root Python dependencies
└── README.md
```

---

## Getting Started

### 1. Backend (FastAPI)

1. Set up and activate a Python virtual environment:
   ```bash
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```
2. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Run the development server:
   ```bash
   uvicorn backend.main:app --reload --port 8000
   ```
4. Check the API at `http://127.0.0.1:8000` (Docs available at `http://127.0.0.1:8000/docs`).

---

### 2. Frontend (React + Vite)

1. Navigate to the frontend directory:
   ```bash
   cd frontend
   ```
2. Install npm dependencies:
   ```bash
   npm install
   ```
3. Start the Vite development server:
   ```bash
   npm run dev
   ```
4. Access the web app at `http://localhost:5173`.


---

## Key Features

- **Citizen Reporting & Location Picker**: Submit reports across 5 categories (`Road Damage / Potholes`, `Water Leakage`, `Garbage Overflow`, `Flooding / Waterlogging`, `Broken Streetlights`) with compulsory photo evidence, EXIF GPS extraction, Nominatim address search/reverse geocoding, browser GPS, and an interactive Leaflet map pin.
- **Duplicate Detection**: Pre-submission duplicate warnings for citizens (`Follow Existing Report` or `File Anyway`), dashboard-level **Potential Duplicates** review for authorities/admins, and per-report `Mark as Duplicate`, `Dismiss`, and `Unlink` actions.
- **Rule-Based Priority Assessment**: Transparent 0–100 priority scoring for authorities and admins with manual priority override and revert support.
- **Map & Hotspots Explorer**: Geolocated report markers, category/status/time-range filters, DBSCAN spatial density cluster overlays, and cluster drill-down modals.
- **Operations Dashboard & Admin Panel**: Department-scoped and citywide report queues, compulsory after-repair photographic resolution evidence, Admin-only report deletion, and authority account approval/disablement.

---

## Environment Configuration

Copy `.env.example` to `.env` before running the backend in production or custom environments:

```bash
cp .env.example .env
```

Set `CIVICLENS_JWT_SECRET` and `CIVICLENS_ADMIN_PASSWORD` in `.env` (never commit `.env` to Git).

---

## Running Tests

```bash
.venv\Scripts\python.exe -m pytest tests/ -v
```
