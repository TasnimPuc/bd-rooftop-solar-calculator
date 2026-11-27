const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../docs/solar.js");
const tariff = require("../docs/data/tariff.json");

// synthetic Dhaka-like climatology, test fixture only (not real POWER data)
const GHI = [4.4, 5.0, 5.6, 5.8, 5.4, 4.4, 4.2, 4.4, 4.1, 4.4, 4.4, 4.2];
const T2M = [18, 22, 27, 29, 29, 29, 29, 29, 29, 27, 23, 19];
const base = { lat: 23.8, ghi: GHI, t2m: T2M, kwp: 3, tilt: 24, consumption: Array(12).fill(250),
  dayShare: 0.4, mode: "net", exportRate: 10.5, costPerKwp: 40000, tariff };

test("telescopic bill matches published example (old 2024 slabs, Tk 1,294.50 for 200 units)", () => {
  const old = { vat: 0, lifeline: { max_units: 50, rate: 4.63 },
    slabs: [{ upto: 75, rate: 5.26 }, { upto: 200, rate: 7.20 }, { upto: null, rate: 7.59 }] };
  assert.equal(S.bill(200, old).energy, 1294.5);
});

test("current tariff: lifeline, slab crossing, VAT", () => {
  assert.equal(S.bill(50, tariff).energy, 231.5);
  const b = S.bill(250, tariff);           // 75*5.26 + 125*8.50 + 50*9.10
  assert.equal(b.energy, 1912);
  assert.equal(b.vat, 95.6);
  assert.equal(b.total, 2007.6);
  assert.equal(S.bill(0, tariff).total, 0);
  assert.equal(S.bill(-5, tariff).total, 0);
});

test("geometry: flat plane Rb=1, tilt shifts gain to winter", () => {
  for (const n of [17, 162, 344]) assert.ok(Math.abs(S.beamRatio(23.8, 0, n) - 1) < 1e-9);
  const flat = S.poaMonthly(23.8, GHI, 0), tilt = S.poaMonthly(23.8, GHI, 24);
  flat.forEach((p) => assert.ok(Math.abs(p.Ht - p.H) < 1e-9));
  assert.ok(tilt[11].Ht > flat[11].Ht * 1.15);   // December
  assert.ok(tilt[5].Ht < flat[5].Ht);            // June
  tilt.forEach((p) => assert.ok(p.kt > 0.3 && p.kt < 0.8 && p.fd > 0 && p.fd < 1));
});

test("specific yield in a physically plausible range for Bangladesh", () => {
  const r = S.simulate(base);
  assert.ok(r.yield > 1150 && r.yield < 1550, `yield ${r.yield}`);
  assert.ok(Math.abs(r.gen - r.rows.reduce((s, x) => s + x.gen, 0)) < 1e-6);
});

test("net metering: credit carried, leftover paid at export rate; self mode pays nothing for export", () => {
  const big = S.simulate(Object.assign({}, base, { kwp: 10, consumption: Array(12).fill(150) }));
  assert.ok(big.creditLeft > 0 && Math.abs(big.exportIncome - big.creditLeft * 10.5) < 1e-6);
  assert.equal(big.after, 0);
  const self = S.simulate(Object.assign({}, base, { mode: "self" }));
  assert.equal(self.exportIncome, 0);
  const net = S.simulate(base);
  assert.ok(net.savings >= self.savings);
  assert.ok(Number.isFinite(net.payback) && net.payback > 0);
  const none = S.simulate(Object.assign({}, base, { kwp: 0 }));
  assert.equal(none.savings, 0); assert.equal(none.payback, Infinity);
});

test("NASA POWER parser: MJ→kWh and fill values", () => {
  const P = { ALLSKY_SFC_SW_DWN: {}, T2M: {} };
  S.MONTHS.forEach((m) => { P.ALLSKY_SFC_SW_DWN[m] = 18; P.T2M[m] = 26; });
  const js = { properties: { parameter: P }, parameters: { ALLSKY_SFC_SW_DWN: { units: "MJ/m^2/day" } } };
  assert.equal(S.fromPower(js).ghi[0], 5);
  js.parameters.ALLSKY_SFC_SW_DWN.units = "kW-hr/m^2/day";
  assert.equal(S.fromPower(js).ghi[0], 18);
  P.T2M.MAR = -999;
  assert.throws(() => S.fromPower(js), /missing T2M MAR/);
  assert.match(S.powerUrl(23.8, 90.4), /latitude=23\.8000/);
});
