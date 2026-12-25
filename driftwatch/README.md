# DriftWatch

Compares a reference CSV with a current CSV and reports feature drift. Processing stays on the backend, in memory; no external AI or paid APIs. (The UI loads one font from Google Fonts.)

## Run locally (Python 3.10+, Node 20+)
    cd backend && pip install -r requirements.txt && python sample.py && uvicorn main:app --reload
    cd frontend && npm install && npm run dev      # second terminal, http://localhost:5173
Tests: `cd backend && pytest`

## Deploy
`docker build -t driftwatch . && docker run -p 8000:8000 driftwatch`, or use `render.yaml` as a Render Blueprint.
There is no login or rate limit: add them before exposing it publicly with real data.

## API
`POST /api/analyze` (multipart `reference`, `current`), `GET /api/health`.

## Method
| Severity | low | moderate | high |
|---|---|---|---|
| PSI | 0.05 | 0.1 | 0.25 |
| KS distance | 0.07 | 0.1 | 0.2 |
| Wasserstein / reference std | 0.1 | 0.2 | 0.5 |
| Total variation | 0.05 | 0.1 | 0.2 |
| New or lost category share | 0.001 | 0.01 | 0.1 |
| Missing-rate change (adjusted p<0.05) | 0.02 | 0.05 | 0.2 |

"Drifted" means moderate or high. Distribution drift also needs adjusted p<0.05 (Benjamini-Hochberg) and at least 30 values per file; otherwise it is capped at low.

## Limits
CSV in UTF-8, 20 MB, 200,000 rows, 200 columns. Columns match by exact name. Each feature is tested alone. Tests assume independent rows (time series violate this). Numbers stored as codes are treated as numerical; dates are treated as categories or skipped. PSI depends on binning. scikit-learn is used only to generate sample data.
