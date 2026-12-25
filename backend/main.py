import csv, io
from pathlib import Path
import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from drift import analyze

MAX_BYTES, MAX_ROWS, MAX_COLS = 20 * 1024 * 1024, 200_000, 200
app = FastAPI(title="DriftWatch")

def load(upload: UploadFile, label: str) -> pd.DataFrame:
    def fail(msg): raise HTTPException(400, f"{label} file: {msg}")
    if not (upload.filename or "").lower().endswith(".csv"): fail("upload a .csv file.")
    raw = upload.file.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES: fail("larger than 20 MB.")
    if b"\0" in raw: fail("not a text CSV (save it as UTF-8).")
    try:
        text = raw.decode("utf-8-sig")
        header = next(csv.reader(io.StringIO(text)), [])
        names = [h.strip() for h in header]
        if not names or "" in names: fail("every column needs a header name.")
        if len(set(names)) != len(names): fail("column names must be unique.")
        if len(names) > MAX_COLS: fail(f"more than {MAX_COLS} columns.")
        df = pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=False, index_col=False, nrows=MAX_ROWS + 1)
    except (UnicodeDecodeError, csv.Error, pd.errors.ParserError) as e:
        fail(f"could not be read as UTF-8 CSV ({type(e).__name__}).")
    df.columns = names
    if df.empty: fail("has no data rows.")
    if len(df) > MAX_ROWS: fail(f"more than {MAX_ROWS:,} rows.")
    return df.fillna("")

@app.get("/api/health")
def health(): return {"status": "ok"}

@app.post("/api/analyze")
def run(reference: UploadFile = File(...), current: UploadFile = File(...)):
    result = analyze(load(reference, "Reference"), load(current, "Current"))
    if not result["features"]:
        raise HTTPException(400, "No comparable columns. Both files need matching column names and types.")
    return result

static = Path(__file__).parent / "static"
if static.exists():
    app.mount("/", StaticFiles(directory=static, html=True))
