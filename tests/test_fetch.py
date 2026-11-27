import json

import pytest

from src import fetch_climate as fc

MONTHS = fc.MONTHS


def payload(ghi=18.0, units="MJ/m^2/day", t=26.0, bad=False):
    p = {"ALLSKY_SFC_SW_DWN": {m: ghi for m in MONTHS}, "T2M": {m: t for m in MONTHS}}
    if bad:
        p["T2M"]["JUL"] = -999.0
    return {"properties": {"parameter": p}, "parameters": {"ALLSKY_SFC_SW_DWN": {"units": units}}}


class Resp:
    def __init__(self, js, code=200):
        self.js, self.status_code = js, code
    def json(self):
        return self.js
    def raise_for_status(self):
        if self.status_code >= 400:
            raise fc.requests.HTTPError(str(self.status_code))


class Session:
    def __init__(self, fn):
        self.fn, self.calls = fn, []
    def get(self, url, params=None, timeout=None):
        self.calls.append(params)
        return self.fn(params)


def test_parse_units_and_fill():
    out = fc.parse(payload())
    assert out["ghi"] == [5.0] * 12 and out["t2m"] == [26.0] * 12 and out["ghi_ann"] == 5.0
    assert fc.parse(payload(5.1, "kW-hr/m^2/day"))["ghi"][0] == 5.1
    with pytest.raises(ValueError):
        fc.parse(payload(bad=True))


def test_run_writes_climate_and_keeps_old_on_failure(tmp_path, monkeypatch):
    geo = tmp_path / "geo.json"; out = tmp_path / "climate.json"
    geo.write_text(json.dumps({"districts": [
        {"name": "Dhaka", "lat": 23.81, "lon": 90.41},
        {"name": "Sylhet", "lat": 24.89, "lon": 91.87}]}), encoding="utf-8")
    out.write_text(json.dumps({"climate": {"Sylhet": {"ghi": [1] * 12, "t2m": [1] * 12, "ghi_ann": 1}}}))
    monkeypatch.setattr(fc, "GEO", geo); monkeypatch.setattr(fc, "OUT", out)
    monkeypatch.setattr(fc.time, "sleep", lambda s: None)

    def fn(params):
        return Resp(payload()) if params["latitude"].startswith("23.81") else Resp({}, 500)

    s = Session(fn)
    res = fc.run(session=s, pause=0)
    saved = json.loads(out.read_text())
    assert saved["climate"]["Dhaka"]["ghi"][0] == 5.0
    assert saved["climate"]["Sylhet"]["ghi_ann"] == 1          # failed fetch keeps old value
    assert res["generated"] and "NASA POWER" in res["source"]
    assert s.calls[0]["community"] == "RE" and s.calls[0]["format"] == "JSON"
    assert len(s.calls) == 1 + 3                                # Sylhet retried 3x
