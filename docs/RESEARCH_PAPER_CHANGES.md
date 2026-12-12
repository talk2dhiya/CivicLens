# CivicLens Research Paper — Required Alignment Changes

This document lists the exact changes needed so the research paper accurately reflects the **implemented CivicLens software** in this repository (`frontend/`, `backend/`, `tests/`).

---

## 1. Quick Audit: Paper Claims vs. Actual Implementation

| Area | Current Paper Claim | Actual Implemented Software | Action Required |
|---|---|---|---|
| **Issue Categories** | 6 categories (`pothole, waterlogging, garbage, streetlight, leak, noise`) | **5 categories**: `Road Damage / Potholes`, `Water Leakage`, `Garbage Overflow`, `Flooding / Waterlogging`, `Broken Streetlights` | Remove `excessive noise` / 6th category everywhere |
| **Issue Classification** | Live YOLO + ResNet vision model + transformer text fusion | **Citizen-selected category** on submission; compulsory photo ($\le 5\text{ MB}$), optional text ($\le 2000\text{ chars}$), and location | Reframe CV/NLP classification as *Literature / Future Work*, not live inference |
| **Frontend & Mapping** | React + **Mapbox** tiles | **React 18 + Vite 6 + Leaflet + OpenStreetMap** tiles + **exifr** (client-side EXIF GPS) + **Nominatim** geocoding | Replace Mapbox with Leaflet + OpenStreetMap + Nominatim + exifr |
| **Backend & Real-Time** | FastAPI + **Node.js** push notifications | **Python FastAPI + Uvicorn** only (30-second polling on the Operations Dashboard for duplicate suggestions) | Remove Node.js / push notifications |
| **Database** | **PostGIS** | **SQLite** (`backend/database.py`) | Replace PostGIS with SQLite |
| **Duplicate Detection** | **spaCy + TF-IDF + cosine similarity + Faiss** + image embeddings; auto-merges clusters | **Same category + 30-day window**: Haversine distance $\le 150\text{ m}$ (when GPS present) or **$0.5 \cdot \text{Jaccard} + 0.5 \cdot \text{SequenceMatcher} \ge 0.65$** (no-GPS fallback). **Human-in-the-loop** | Replace Faiss/TF-IDF/image-cosine math & auto-merge claims |
| **Priority Scoring** | $w_c \cdot p(\hat{c} \mid I_i) \cdot (1 + \alpha \log(1 + \Delta_i))$ | **Explainable 0–100 additive rule-based score** (Category baseline + DBSCAN hotspot + linked duplicates + open age) with manual authority override | Replace formula and highlight rule-based transparency |
| **Predictive Escalation** | **XGBoost** trend/escalation prediction | **Not implemented** in the live system | Remove from live pipeline; move to *Future Work* |
| **Resolution Proof** | General mention of verifying resolutions | **Compulsory after-repair photo** ($\le 5\text{ MB}$) + **completion remarks** ($\ge 5\text{ chars}$), **Before-and-After** UI, and **Audit History** timeline | Add this implemented accountability workflow to Stage 5 |

---

## 2. Section-by-Section Changes

### Abstract
- **Remove**: Claims that computer vision classifies uploaded issue photos in real time or that ML predicts future escalation.
- **Replace with**:
  > Residents submit multimodal reports containing a category, compulsory photograph, optional text description, and geographical location (via browser GPS, EXIF photo metadata, address search, or an interactive map pin). The backend chains **hybrid spatial-text duplicate detection**, **DBSCAN spatial hotspot clustering**, and **explainable 0–100 rule-based prioritization**, while an interactive OpenStreetMap/Leaflet explorer visualizes report density. Authorities manage department-scoped queues and must upload after-repair photographic proof and completion remarks to resolve issues, giving citizens a transparent Before-and-After audit trail.

### Introduction & Background
- Keep the five core municipal failure points (duplicate complaints, difficulty identifying high-priority issues, delayed resolution, limited spatial/historical use, poor citizen visibility).
- Frame deep-learning road-damage detection (YOLOv8, CNNs) and transformer embeddings as **motivating literature** that demonstrates component maturity, while clearly stating that the **current CivicLens implementation** prioritizes **transparency, auditability, and low-resource deployability** using deterministic rule-based scoring, hybrid spatial-text deduplication, and DBSCAN clustering over SQLite + FastAPI + Leaflet/OpenStreetMap.

### Literature Survey — Synthesis Table ("How CivicLens addresses it")
- **AI civic complaint platforms**: Chains multimodal intake (EXIF/GPS/Nominatim/Leaflet), pre- and post-submission duplicate detection, DBSCAN hotspot clustering, explainable rule-based prioritization, and compulsory before/after resolution proof into one workflow.
- **Deep-learning road-damage detection**: Motivated the perceptual design (`models/`, `ml/`), while the live production pipeline decouples CV inference and uses citizen-verified category selection with compulsory photographic evidence.
- **Semantic text deduplication**: Combines Haversine spatial matching ($\le 150\text{ m}$ within 30 days) with a lightweight no-GPS text fallback ($0.5 \cdot \text{Jaccard} + 0.5 \cdot \text{SequenceMatcher} \ge 0.65$), avoiding TF-IDF/transformer corpus requirements on short street-level descriptions.
- **GIS-based hotspot detection**: Applies `scikit-learn` DBSCAN (`metric="haversine"`, $\varepsilon = 500\text{ m}$, `min_samples = 3`) directly on SQLite geolocated reports and feeds cluster membership (`+25 pts`) into report prioritization, paired with a mandatory transparency disclaimer.

---

## 3. Replacement Text: Methodology and Materials

### Five-Stage Pipeline
1. **Stage 1 — Multimodal Data Collection**:
   Citizens submit reports across **5 categories** (`Road Damage / Potholes`, `Water Leakage`, `Garbage Overflow`, `Flooding / Waterlogging`, `Broken Streetlights`), a compulsory photograph (JPEG/PNG/WebP, max 5 MB), an optional description (max 2000 characters), and location via four methods: client-side EXIF GPS extraction (`exifr`), browser Geolocation API, Nominatim forward/reverse geocoding, and a draggable Leaflet map pin (without overwriting manually edited addresses).
2. **Stage 2 — Pre- & Post-Submission Duplicate Detection**:
   Before submission, `POST /api/v1/reports/check-duplicates` checks for active same-category matches within 30 days and warns the citizen, who chooses **Follow Existing Report** (no new ticket created) or **File Anyway**. Post-submission, approved authorities review deduplicated pairs on the Operations Dashboard (`GET /api/v1/reports/duplicate-suggestions`, refreshed every 30s) and Issue Details, deciding to **Mark as Duplicate**, **Dismiss**, or **Unlink**.
3. **Stage 3 — Explainable Priority Assessment**:
   Each report receives a transparent 0–100 score (`Critical`, `High`, `Medium`, `Low`) from four documented factors. Priority Assessment details, factor breakdowns, and manual overrides (requiring a $\ge 5$-character reason) are restricted to approved Authorities and Admins.
4. **Stage 4 — DBSCAN Spatial Hotspot Visualization**:
   Live `scikit-learn` DBSCAN (`metric="haversine"`, $\varepsilon = 500\text{ m}$, `min_samples = 3`) identifies spatial report clusters filterable by category, status, and time window (`7d`, `30d`, `90d`, `all`), rendered on Leaflet/OpenStreetMap with a mandatory transparency notice distinguishing report density from verified physical risk.
5. **Stage 5 — Role-Based Action, Compulsory Proof & Audit Trail**:
   Department-scoped Authorities and Admins transition reports (`Pending -> Acknowledged -> In Progress -> Resolved / Rejected`). Transitioning to `Resolved` strictly enforces an after-repair photograph and completion note ($\ge 5$ chars), presented as a **Before-and-After** comparison alongside a chronological **Audit History** timeline. Only Admins can approve/disable authority accounts or permanently delete reports.

### System Architecture & Tech Stack
- **Frontend**: React 18 + Vite 6, custom CSS design system, Leaflet + `react-leaflet` over OpenStreetMap tiles, `exifr` for client-side EXIF GPS extraction.
- **Backend**: Python FastAPI + Uvicorn (`python-multipart`), REST API with Bearer JWT authentication (`PyJWT`) and `bcrypt` password hashing.
- **Database**: SQLite (`reports`, `users`, `status_history`, `dismissed_duplicates`).
- **Analytics & Spatial Services**: `scikit-learn` (`DBSCAN`) + `NumPy`, Python `difflib.SequenceMatcher`, and Nominatim (OpenStreetMap) geocoding proxy.

---

## 4. Replacement Text: Mathematical Modelling

### Problem Formulation
Let a civic report be a tuple:
$$r_i = (I_i, c_i, d_i, l_i, t_i)$$
where $I_i$ is the submitted photograph, $c_i \in C$ is one of the 5 civic categories, $d_i$ is the location/description text, $l_i = (\text{lat}_i, \text{lon}_i)$ are optional GPS coordinates, and $t_i$ is the UTC submission timestamp.

### Duplicate Detection (Hybrid Spatial + Text Matching)
For two non-rejected reports $r_i, r_j$ in the same category ($c_i = c_j$) within $\Delta t = |t_i - t_j| \le 30\text{ days}$ and not previously dismissed:

1. **Haversine Great-Circle Distance** (when both $l_i$ and $l_j$ are present, $R = 6,371,000\text{ m}$):
   $$d_{\text{hav}}(l_i, l_j) = 2R \arcsin\!\left(\sqrt{\sin^2\left(\frac{\Delta\phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\left(\frac{\Delta\lambda}{2}\right)}\right)$$

2. **Hybrid Text Similarity** (no-GPS fallback, combining token Jaccard and `SequenceMatcher` ratio):
   $$\text{sim}_{\text{text}}(a, b) = 0.5 \cdot \frac{|T_a \cap T_b|}{|T_a \cup T_b|} + 0.5 \cdot \text{SequenceMatcher}(a, b)$$
   taking $\max(\text{sim}_{\text{combined}}, \text{sim}_{\text{location}})$ so an empty optional description does not mask an identical street or landmark.

3. **Candidate Match Criterion**:
   $$\text{match}(r_i, r_j) \iff \begin{cases} d_{\text{hav}}(l_i, l_j) \le 150\text{ m}, & \text{if } l_i, l_j \text{ are present} \\ \text{sim}_{\text{text}}(r_i, r_j) \ge 0.65, & \text{otherwise} \end{cases}$$

### Explainable Rule-Based Priority Scoring (0–100)
$$\text{score}(r_i) = \min\Big(100,\; w_{\text{cat}}(c_i) + 25\cdot\mathbb{I}[r_i \in H] + \min(20,\; 10\cdot n_{\text{dup}}(r_i)) + \min(20,\; 2\cdot \text{age\_days}(r_i)\cdot\mathbb{I}[\text{open}(r_i)])\Big)$$
where:
- $w_{\text{cat}}(c_i) \in \{35, 30, 25, 20\}$ (`Flooding / Waterlogging`: 35, `Water Leakage`: 30, `Road Damage / Potholes`: 25, `Broken Streetlights` / `Garbage Overflow`: 20),
- $\mathbb{I}[r_i \in H] \in \{0, 1\}$ indicates membership in an active DBSCAN hotspot cluster ($+25$ pts),
- $n_{\text{dup}}(r_i)$ is the count of linked corroborating duplicate reports ($+10$ each, max $20$ pts),
- $\text{age\_days}(r_i)$ is days open for `Pending`/`Acknowledged`/`In Progress` reports ($+2$/day, max $20$ pts).

Tiers map as: **Critical** ($\ge 75$), **High** ($\ge 55$), **Medium** ($\ge 35$), **Low** ($< 35$), subject to logged manual authority overrides.

### Hotspot Detection (DBSCAN with Haversine Metric)
Using `scikit-learn` DBSCAN with $\varepsilon = 500\text{ m}$ (converted to radians via $\varepsilon / R$) and $\text{minPts} = 3$:
$$|\{r_j : d_{\text{hav}}(l_i, l_j) \le 500\text{ m}\}| \ge 3$$
Each resulting cluster $H_k$ computes its geographic centroid $\mu_k = \frac{1}{|H_k|}\sum_{i \in H_k} l_i$, enclosing radius, report count $|H_k|$, and category breakdown, while isolated reports are labeled as noise ($-1$).

---

## 5. Recommended "Limitations & Future Work" Section
Add a brief **Limitations & Future Work** section at the end of Methodology/Results to cover the research items not yet wired into the live API:
- **Automated Vision Classification**: Integrating fine-tuned YOLO/CNN models (from `models/vision/`) to suggest categories directly from uploaded photographs.
- **Transformer Semantic Deduplication**: Extending the Jaccard + `SequenceMatcher` fallback with multilingual sentence embeddings for paraphrased descriptions.
- **Predictive Escalation Forecasting**: Training time-series/gradient-boosted models on historical SQLite resolution logs to forecast recurring seasonal hotspots.
