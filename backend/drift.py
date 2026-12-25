import numpy as np, pandas as pd
from scipy import stats

LEVELS = ["none", "low", "moderate", "high"]
MIN_N = 30

def level(value, low, mod, high):
    return 3 if value >= high else 2 if value >= mod else 1 if value >= low else 0

def psi(ref_counts, cur_counts):
    r = np.clip(ref_counts / ref_counts.sum(), 1e-4, None)
    c = np.clip(cur_counts / cur_counts.sum(), 1e-4, None)
    return float(np.sum((c - r) * np.log(c / r)))

def divergences(rc, cc):
    """KL(current || reference) and Jensen-Shannon, in nats, from smoothed bin counts."""
    r, c = (rc + .5) / (rc + .5).sum(), (cc + .5) / (cc + .5).sum()
    m = (r + c) / 2
    return {"kl": float(np.sum(c * np.log(c / r))),
            "js": float((np.sum(r * np.log(r / m)) + np.sum(c * np.log(c / m))) / 2)}

def dist(labels, a, b):
    return [{"bin": l, "reference": round(float(x), 2), "current": round(float(y), 2)}
            for l, x, y in zip(labels, 100 * a / a.sum(), 100 * b / b.sum())]

def numeric(a, b):
    u = np.unique(a)
    if len(u) == 1:  # constant reference: below / equal / above
        inner = np.array([u[0], np.nextafter(u[0], np.inf)])
        labels = [f"< {u[0]:.4g}", f"= {u[0]:.4g}", f"> {u[0]:.4g}"]
    else:
        inner = (u[:-1] + u[1:]) / 2 if len(u) <= 10 else np.unique(np.quantile(a, np.linspace(.1, .9, 9)))
        e = [f"{x:.4g}" for x in inner]
        labels = [f"< {e[0]}"] + [f"{x} to {y}" for x, y in zip(e, e[1:])] + [f"≥ {e[-1]}"]
    edges = np.r_[-np.inf, inner, np.inf]
    ca, cb = np.histogram(a, edges)[0], np.histogram(b, edges)[0]
    ks = stats.ks_2samp(a, b)
    w = float(stats.wasserstein_distance(a, b))
    std = float(np.std(a))
    wn = w / std if std > 0 else None
    p = psi(ca, cb)
    sev = max(level(p, .05, .1, .25), level(ks.statistic, .07, .1, .2),
              level(wn, .1, .2, .5) if wn is not None else (3 if w > 0 else 0))
    summary = lambda x: {"mean": float(x.mean()), "median": float(np.median(x)),
                         "std": float(x.std()), "min": float(x.min()), "max": float(x.max())}
    chart = dist(labels, ca, cb)
    if len(u) > 10:  # finer equal-width bins for the histograms only
        fine = np.histogram_bin_edges(np.r_[a, b], 40)
        mids = [f"{x:.4g}" for x in (fine[:-1] + fine[1:]) / 2]
        chart = dist(mids, np.histogram(a, fine)[0], np.histogram(b, fine)[0])
    return sev, float(ks.pvalue), {**divergences(ca, cb), "psi": p, "ks_statistic": float(ks.statistic), "wasserstein": w,
            "wasserstein_normalized": wn, "reference_stats": summary(a), "current_stats": summary(b)}, chart

def categorical(a, b):
    t = pd.concat([a.value_counts(), b.value_counts()], axis=1).fillna(0)
    t.columns = ["r", "c"]
    t = t.sort_values(["r", "c"], ascending=False)
    new, gone = t[t.r == 0], t[t.c == 0]
    r, c = t.r.to_numpy(float), t.c.to_numpy(float)
    # pool categories with small expected counts so chi-square stays valid
    small = (r + c) * min(r.sum(), c.sum()) / (r.sum() + c.sum()) < 5
    table = np.array([r[~small], c[~small]])
    if small.any():
        table = np.c_[table, [r[small].sum(), c[small].sum()]]
    chi = stats.chi2_contingency(table) if table.shape[1] > 1 else None
    p = psi(r, c)
    tvd = float(np.abs(r / r.sum() - c / c.sum()).sum() / 2)
    new_share, gone_share = float(new.c.sum() / c.sum()), float(gone.r.sum() / r.sum())
    sev = max(level(p, .05, .1, .25), level(tvd, .05, .1, .2),
              level(new_share, .001, .01, .1), level(gone_share, .001, .01, .1))
    top = t.head(15)
    labels, ra, ca = list(top.index), top.r.to_numpy(float), top.c.to_numpy(float)
    if len(t) > 15:
        labels.append("(all others)"); ra = np.r_[ra, r[15:].sum()]; ca = np.r_[ca, c[15:].sum()]
    return sev, float(chi.pvalue) if chi else None, {**divergences(r, c), "psi": p, "total_variation": tvd,
            "chi2_statistic": float(chi.statistic) if chi else None,
            "new_categories": list(new.index[:50]), "disappeared_categories": list(gone.index[:50]),
            "new_share": new_share, "disappeared_share": gone_share}, dist(labels, ra, ca)

def clean(s):
    s = s.str.strip()
    return s.mask(s.str.lower().isin(["", "na", "n/a", "nan", "null", "none", "?"]))

def analyze(ref: pd.DataFrame, cur: pd.DataFrame):
    features, skipped = [], []
    shared = [c for c in ref.columns if c in cur.columns]
    for name in shared:
        a, b = clean(ref[name]), clean(cur[name])
        va, vb = a.dropna(), b.dropna()
        na, nb = (pd.to_numeric(x, errors="coerce").replace([np.inf, -np.inf], np.nan) for x in (va, vb))
        num_a = len(va) > 0 and na.notna().mean() >= .95
        num_b = len(vb) > 0 and nb.notna().mean() >= .95
        notes = []
        ma, mb = float(a.isna().mean()), float(b.isna().mean())
        if len(va) and len(vb) and num_a != num_b:
            skipped.append({"name": name, "reason": "Incompatible types: numeric in only one file"}); continue
        kind, sev, p, metrics, chart = "missing-only", 0, None, {}, []
        if not len(va) or not len(vb):
            notes.append("A file has no values here, so only missingness is compared.")
        elif num_a:
            kind = "numerical"
            x, y = na.dropna().to_numpy(float), nb.dropna().to_numpy(float)
            bad = len(va) - len(x) + len(vb) - len(y)
            if bad: notes.append(f"{bad} non-numeric or infinite values excluded from the tests.")
            if len(np.unique(x)) == 1: notes.append("Constant in the reference data.")
            sev, p, metrics, chart = numeric(x, y)
            va, vb = x, y
        else:
            u = pd.concat([va, vb]).nunique()
            if u > 50 and u / (len(va) + len(vb)) > .5:
                skipped.append({"name": name, "reason": "Looks like an ID or free text (mostly unique values)"}); continue
            kind = "categorical"
            sev, p, metrics, chart = categorical(va, vb)
        miss = np.array([[a.isna().sum(), len(va)], [b.isna().sum(), len(vb)]])
        miss_p = float(stats.fisher_exact([[int(a.isna().sum()), int(a.notna().sum())],
                                           [int(b.isna().sum()), int(b.notna().sum())]]).pvalue)
        features.append({"name": name, "type": kind, "effect": sev, "p_value": p, "missing_p_value": miss_p,
                         "missing_reference": ma, "missing_current": mb, "n_reference": len(va),
                         "n_current": len(vb), "metrics": metrics, "distribution": chart, "notes": notes})
    # Benjamini-Hochberg correction over every test run
    tests = [(f, k) for f in features for k in ("p_value", "missing_p_value") if f[k] is not None]
    if tests:
        for (f, k), q in zip(tests, stats.false_discovery_control([f[k] for f, k in tests])):
            f[k.replace("p_value", "q_value")] = float(q)
    for f in features:
        sev, q = f.pop("effect"), f.get("q_value")
        if sev >= 2 and (q is None or q >= .05):
            sev = 1
            f["notes"].append("The size of the change is notable but not statistically reliable. Collect more data.")
        if f["type"] != "missing-only" and min(f["n_reference"], f["n_current"]) < MIN_N:
            sev = min(sev, 1)
            f["notes"].append(f"Fewer than {MIN_N} values in a file: inconclusive, severity capped at low.")
        if sev == 0 and q is not None and q < .05:
            f["notes"].append("Statistically significant, but too small to matter by the effect-size thresholds.")
        gap = abs(f["missing_current"] - f["missing_reference"])
        msev = level(gap, .02, .05, .2) if f.get("missing_q_value", 1) < .05 else 0
        if msev >= 2:
            f["notes"].append(f"Missing values changed from {f['missing_reference']:.1%} to {f['missing_current']:.1%}.")
        f["severity"] = LEVELS[max(sev, msev)]
        f["drifted"] = max(sev, msev) >= 2
    features.sort(key=lambda f: (-LEVELS.index(f["severity"]), -f["metrics"].get("psi", 0)))
    drifted = [f for f in features if f["drifted"]]
    return {"summary": {"reference_rows": len(ref), "current_rows": len(cur), "analyzed": len(features),
                        "drifted": len(drifted),
                        "numerical_drifted": sum(f["type"] == "numerical" for f in drifted),
                        "categorical_drifted": sum(f["type"] == "categorical" for f in drifted),
                        "numerical": sum(f["type"] == "numerical" for f in features),
                        "categorical": sum(f["type"] == "categorical" for f in features),
                        "share": len(drifted) / len(features) if features else 0},
            "columns": {"only_reference": [c for c in ref.columns if c not in cur.columns],
                        "only_current": [c for c in cur.columns if c not in ref.columns], "skipped": skipped},
            "features": features}
