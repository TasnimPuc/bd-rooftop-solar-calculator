/* Rooftop PV + BD bill model. Pure functions, used by the page and by Node tests.
 *
 * Irradiance: monthly-mean day method (Klein 1977 recommended days), Erbs et al. (1982)
 * monthly diffuse fraction, Liu-Jordan isotropic sky on a south-facing tilted plane.
 * Energy:     E = kWp * H_T * days * PR * (1 + gamma * (Tc - 25)),  Tc = T2M + dTcell
 */
(function (root) {
  "use strict";
  const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const MID = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];
  const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const GSC = 1367; // W/m2
  const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const DEFAULTS = { pr: 0.85, gamma: -0.0035, dTcell: 22, albedo: 0.2, kwpPerM2: 0.15 };

  const declination = (n) => 23.45 * Math.sin(rad((360 * (284 + n)) / 365));

  /** sunset hour angle (deg) for latitude phi, declination delta */
  const sunsetAngle = (phi, delta) => deg(Math.acos(clamp(-Math.tan(rad(phi)) * Math.tan(rad(delta)), -1, 1)));

  /** daily extraterrestrial irradiation on a horizontal plane, kWh/m2/day */
  function h0(phi, n) {
    const d = declination(n), ws = sunsetAngle(phi, d);
    const p = rad(phi), dr = rad(d);
    const j = ((24 * 3600 * GSC) / Math.PI) * (1 + 0.033 * Math.cos(rad((360 * n) / 365))) *
      (Math.cos(p) * Math.cos(dr) * Math.sin(rad(ws)) + rad(ws) * Math.sin(p) * Math.sin(dr));
    return j / 3.6e6;
  }

  /** Erbs monthly diffuse fraction Hd/H */
  function diffuseFraction(kt, ws) {
    kt = clamp(kt, 0.3, 0.8);
    return ws <= 81.4
      ? 1.391 - 3.560 * kt + 4.189 * kt * kt - 2.137 * kt ** 3
      : 1.311 - 3.022 * kt + 3.427 * kt * kt - 1.821 * kt ** 3;
  }

  /** beam tilt factor Rb, south-facing plane of slope beta (northern hemisphere) */
  function beamRatio(phi, beta, n) {
    const d = declination(n), ws = sunsetAngle(phi, d);
    const wsT = Math.min(ws, sunsetAngle(phi - beta, d));
    const p = rad(phi), pb = rad(phi - beta), dr = rad(d);
    const num = Math.cos(pb) * Math.cos(dr) * Math.sin(rad(wsT)) + rad(wsT) * Math.sin(pb) * Math.sin(dr);
    const den = Math.cos(p) * Math.cos(dr) * Math.sin(rad(ws)) + rad(ws) * Math.sin(p) * Math.sin(dr);
    return den > 0 ? num / den : 0;
  }

  /** monthly plane-of-array irradiation, kWh/m2/day */
  function poaMonthly(lat, ghi, tilt, albedo) {
    const a = albedo === undefined ? DEFAULTS.albedo : albedo, b = rad(tilt);
    return ghi.map((H, m) => {
      const n = MID[m], ws = sunsetAngle(lat, declination(n));
      const kt = H / h0(lat, n), fd = diffuseFraction(kt, ws), rb = beamRatio(lat, tilt, n);
      const Ht = H * ((1 - fd) * rb + fd * (1 + Math.cos(b)) / 2 + a * (1 - Math.cos(b)) / 2);
      return { H, kt, fd, rb, Ht };
    });
  }

  /** monthly AC energy (kWh) */
  function energyMonthly(kwp, poa, t2m, o) {
    o = Object.assign({}, DEFAULTS, o || {});
    return poa.map((p, m) => {
      const ft = 1 + o.gamma * ((t2m ? t2m[m] : 25) + o.dTcell - 25);
      return kwp * p.Ht * DAYS[m] * o.pr * ft;
    });
  }

  /** BD telescopic bill for `units` kWh in one month */
  function bill(units, tariff) {
    units = Math.max(0, units);
    let energy = 0;
    const lf = tariff.lifeline;
    if (lf && units <= lf.max_units) energy = units * lf.rate;
    else {
      let lo = 0;
      for (const s of tariff.slabs) {
        const hi = s.upto === null ? Infinity : s.upto;
        if (units > lo) energy += (Math.min(units, hi) - lo) * s.rate;
        lo = hi;
      }
    }
    energy = Math.round(energy * 100) / 100;
    const vat = Math.round(energy * (tariff.vat || 0) * 100) / 100;
    return { energy, vat, total: Math.round((energy + vat) * 100) / 100 };
  }

  /**
   * One-year simulation.
   * p = {lat, ghi[12], t2m[12], kwp, tilt, consumption[12], dayShare, mode:"net"|"self",
   *      exportRate, costPerKwp, tariff, model:{pr,gamma,dTcell,albedo}}
   * net : monthly netting, kWh credit carried forward, credit left after 12 months paid at exportRate
   * self: solar only offsets daytime use, surplus earns nothing
   */
  function simulate(p) {
    const poa = poaMonthly(p.lat, p.ghi, p.tilt, p.model && p.model.albedo);
    const gen = energyMonthly(p.kwp, poa, p.t2m, p.model);
    let credit = 0;
    const rows = gen.map((g, m) => {
      const c = p.consumption[m];
      const self = Math.min(g, c * p.dayShare), exp = g - self, imp = c - self;
      const before = bill(c, p.tariff).total;
      let billed;
      if (p.mode === "net") {
        const net = imp - exp - credit;
        credit = net < 0 ? -net : 0;
        billed = Math.max(0, net);
      } else billed = imp;
      const after = bill(billed, p.tariff).total;
      return { month: MONTHS[m], poa: poa[m].Ht, gen: g, cons: c, self, exp, imp, billed, before, after };
    });
    const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
    const exportIncome = p.mode === "net" ? credit * p.exportRate : 0;
    const savings = sum("before") - sum("after") + exportIncome;
    const capex = p.kwp * p.costPerKwp;
    return {
      rows, capex, exportIncome, savings, creditLeft: p.mode === "net" ? credit : 0,
      gen: sum("gen"), cons: sum("cons"), self: sum("self"), exp: sum("exp"),
      before: sum("before"), after: sum("after"),
      yield: p.kwp > 0 ? sum("gen") / p.kwp : 0,
      payback: savings > 0 ? capex / savings : Infinity,
    };
  }

  /** parse NASA POWER climatology JSON → {ghi[12] kWh/m2/day, t2m[12] °C} */
  function fromPower(json) {
    const P = json.properties.parameter, U = json.parameters || {};
    const conv = (U.ALLSKY_SFC_SW_DWN && /MJ/i.test(U.ALLSKY_SFC_SW_DWN.units)) ? 1 / 3.6 : 1;
    const pick = (name, f) => MONTHS.map((m) => {
      const v = P[name][m];
      if (v === undefined || v === null || v <= -998) throw new Error(`POWER: missing ${name} ${m}`);
      return +(v * f).toFixed(3);
    });
    return { ghi: pick("ALLSKY_SFC_SW_DWN", conv), t2m: pick("T2M", 1) };
  }

  const powerUrl = (lat, lon) =>
    "https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=ALLSKY_SFC_SW_DWN,T2M" +
    `&community=RE&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}&format=JSON`;

  const api = { DAYS, MONTHS, DEFAULTS, declination, sunsetAngle, h0, diffuseFraction, beamRatio,
    poaMonthly, energyMonthly, bill, simulate, fromPower, powerUrl };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Solar = api;
})(this);
