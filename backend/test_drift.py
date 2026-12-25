from fastapi.testclient import TestClient
from main import app
from sample import make

client = TestClient(app)

def post(a, b):
    return client.post("/api/analyze", files={"reference": ("r.csv", a), "current": ("c.csv", b)})

def test_known_drift():
    res = post(make(2000, 1, False).to_csv(index=False), make(2000, 2, True).to_csv(index=False)).json()
    assert {f["name"] for f in res["features"] if f["drifted"]} == {"income_index", "latency", "plan", "channel", "age"}
    ch = next(f for f in res["features"] if f["name"] == "channel")["metrics"]
    assert ch["new_categories"] == ["app"] and ch["disappeared_categories"] == ["shop"]

def test_edge_cases():
    r = post("k,e,t,x\n1,,1,a\n1,,2,b\n", "k,e,t,y\n1,,a,a\n2,,b,b\n").json()
    assert not any(f["drifted"] for f in r["features"])
    assert r["columns"]["skipped"][0]["name"] == "t" and r["columns"]["only_current"] == ["y"]

def test_bad_input():
    for bad in ["", "a,a\n1,2\n", "a,b\n", "z\n1\n"]:
        assert post(bad, "a\n1\n").status_code == 400
