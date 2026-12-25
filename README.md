# DriftWatch

**A lightweight, privacy-conscious tool for detecting data drift between datasets.**

DriftWatch compares a reference dataset with a current dataset to identify changes in feature distributions, missing values, and categorical values. It helps data scientists and ML engineers monitor data quality and identify potential issues before they affect machine learning systems.

All CSV processing and statistical analysis happen locally on the backend. No external AI services or paid APIs are required.

## Features

- **Numerical drift detection:** Identifies changes in numerical feature distributions using Population Stability Index (PSI), Kolmogorov–Smirnov distance, and Wasserstein distance.
- **Categorical drift detection:** Detects changes in category distributions and identifies newly appearing or disappearing categories.
- **Missing value monitoring:** Tracks changes in missing-value rates across features.
- **Statistical significance testing:** Uses Benjamini–Hochberg correction to adjust p-values for multiple comparisons.
- **Feature-level reports:** Provides drift severity classifications for individual columns.
- **Privacy-conscious processing:** Uploaded datasets are processed in memory on the backend without external AI or paid API services.

## How It Works

1. Upload a reference CSV representing the expected data distribution.
2. Upload a current CSV containing the latest data.
3. DriftWatch matches columns by their exact names.
4. Statistical methods compare feature distributions and missing-value rates.
5. Review the resulting drift analysis and identify features that may require investigation.

## Drift Detection Methods

| Feature type | Detection method |
|---|---|
| Numerical | PSI, KS distance, Wasserstein distance |
| Categorical | Total variation distance, new/lost category share |
| Missing values | Missing-rate difference with statistical significance testing |

Drift severity is classified as **Low**, **Moderate**, or **High** based on configurable metric thresholds. Distribution drift is classified as moderate or high only when the adjusted p-value is below 0.05 and both datasets contain at least 30 valid observations. Otherwise, severity is capped at low.

## Technology Stack

- **Backend:** Python, FastAPI
- **Frontend:** JavaScript, Node.js
- **Statistical analysis:** SciPy, NumPy, pandas
- **Deployment:** Docker, Render

## Getting Started

### Requirements

- Python 3.10 or later
- Node.js 20 or later
- npm

### Backend

```bash
cd backend
pip install -r requirements.txt
python sample.py
uvicorn main:app --reload
```

The backend API will be available at:

`http://localhost:8000`

### Frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local frontend at:

`http://localhost:5173`

### Run Tests

```bash
cd backend
pytest
```

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/analyze` | Compares two uploaded CSV datasets |
| GET | `/api/health` | Checks backend availability |

The analysis endpoint accepts two multipart CSV files:

- `reference`: Reference dataset.
- `current`: Current dataset.

## Deployment

DriftWatch supports Docker deployment:

```bash
docker build -t driftwatch .
docker run -p 8000:8000 driftwatch
```

It also includes a `render.yaml` configuration for deployment through Render Blueprints.

## Input Constraints and Limitations

- Supported format: UTF-8 CSV.
- Maximum file size: 20 MB.
- Maximum rows: 200,000.
- Maximum columns: 200.
- Columns are matched using exact column names.
- Each feature is analyzed independently.
- Statistical tests assume independent observations; time-series data may require specialized drift detection methods.
- Numeric identifiers and categorical codes may be interpreted as numerical features.
- Dates may be treated as categorical values or skipped.
- PSI results depend on the selected binning strategy.

## Security Considerations

DriftWatch does not currently include user authentication or API rate limiting. Before deploying it publicly or processing sensitive datasets, configure appropriate access controls, request limits, and infrastructure-level security.

---

**DriftWatch — Monitor your data. Detect distribution changes. Protect model reliability.**
