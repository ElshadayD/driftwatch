"""Writes two CSVs with known drift into ../samples."""
from pathlib import Path
import numpy as np, pandas as pd
from sklearn.datasets import make_classification

def make(n, seed, drift):
    rng = np.random.default_rng(seed)
    X, _ = make_classification(n, n_features=4, random_state=7)  # same population for both
    X = X[rng.permutation(n)]
    df = pd.DataFrame({
        "stable_score": rng.normal(50, 10, n),
        "income_index": rng.normal(65 if drift else 50, 10, n),       # mean shift
        "latency": rng.normal(100, 30 if drift else 10, n),           # variance shift
        "sensor": X[:, 0],
        "plan": rng.choice(["basic", "plus", "pro"], n, p=[.2, .3, .5] if drift else [.6, .3, .1]),
        "channel": rng.choice(["web", "shop", "app"], n, p=[.5, 0, .5] if drift else [.5, .5, 0]),
        "region": rng.choice(["north", "south"], n),
        "age": rng.integers(18, 70, n).astype(float),
    })
    df.loc[rng.random(n) < (.3 if drift else .02), "age"] = np.nan    # missingness
    return df

if __name__ == "__main__":
    out = Path(__file__).parent.parent / "samples"; out.mkdir(exist_ok=True)
    make(2000, 1, False).to_csv(out / "reference.csv", index=False)
    make(2000, 2, True).to_csv(out / "current.csv", index=False)
