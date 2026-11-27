/* global Solar, Charts */
"use strict";
const $ = (id) => document.getElementById(id);
const bn = (v, d = 0) => Number(v).toLocaleString("bn-BD", { maximumFractionDigits: d, minimumFractionDigits: d });
const MBN = ["জানু", "ফেব্রু", "মার্চ", "এপ্রি", "মে", "জুন", "জুলা", "আগ", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];
const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

let GEO = [], CLIM = {}, TARIFF = null, clim = null, timer = null;

async function climateFor(name, lat, lon) {
  if (name && CLIM[name]) return { ...CLIM[name], src: "NASA POWER (সংরক্ষিত জেলা-ডেটা)" };
  const key = `power:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = store.get(key);
  if (cached) return { ...cached, src: "NASA POWER (ব্রাউজার ক্যাশ)" };
  $("climSrc").textContent = "NASA POWER থেকে আনা হচ্ছে…";
  const c = Solar.fromPower(await getJSON(Solar.powerUrl(lat, lon)));
  store.set(key, c);
  return { ...c, src: "NASA POWER (লাইভ)" };
}

function consumption() {
  const raw = $("units12").value.split(/[,\s]+/).filter(Boolean).map(Number);
  if (raw.length === 12 && raw.every((v) => v >= 0)) return raw;
  return Array(12).fill(Math.max(0, +$("units").value || 0));
}

function render() {
  if (!clim) return;
  const lat = +$("lat").value, tilt = +$("tilt").value;
  $("tiltV").textContent = `${bn(tilt)}°`;
  $("dayV").textContent = `${bn(+$("day").value * 100)}%`;
  const kwp = $("kwp").value !== "" ? Math.max(0, +$("kwp").value) : Math.round((+$("area").value || 0) * Solar.DEFAULTS.kwpPerM2 * 10) / 10;
  const r = Solar.simulate({
    lat, ghi: clim.ghi, t2m: clim.t2m, kwp, tilt, consumption: consumption(),
    dayShare: +$("day").value, mode: $("mode").value,
    exportRate: +$("exp").value, costPerKwp: +$("cost").value, tariff: TARIFF,
    model: { pr: +$("pr").value, albedo: +$("alb").value },
  });

  const stat = (t, v, s = "") => `<div class="stat"><span class="small muted">${t}</span><b>${v}</b><span class="small muted">${s}</span></div>`;
  $("stats").innerHTML = [
    stat("সিস্টেম", `${bn(kwp, 1)} kWp`, `≈ ${bn(kwp / Solar.DEFAULTS.kwpPerM2)} m² ছাদ`),
    stat("বার্ষিক উৎপাদন", `${bn(r.gen)} ইউনিট`, `${bn(r.yield)} kWh/kWp`),
    stat("বার্ষিক সাশ্রয়", `৳${bn(r.savings)}`, r.exportIncome ? `রপ্তানি আয় ৳${bn(r.exportIncome)} সহ` : "বিল কমে"),
    stat("বিল (বছরে)", `৳${bn(r.before)} → ৳${bn(r.after)}`),
    stat("আনুমানিক খরচ", `৳${bn(r.capex)}`),
    stat("পেব্যাক", Number.isFinite(r.payback) ? `${bn(r.payback, 1)} বছর` : "—", "সরল (ছাড়/সুদ ছাড়া)"),
  ].join("");

  const gen = [];
  r.rows.forEach((x, i) => {
    gen.push({ label: MBN[i], value: x.gen, color: "#edae49", title: `${MBN[i]} উৎপাদন: ${bn(x.gen)}` });
    gen.push({ label: "", value: x.cons, color: "#2f6fb0", title: `${MBN[i]} ব্যবহার: ${bn(x.cons)}` });
  });
  $("chartGen").innerHTML = Charts.bars(gen, { height: 240, yFormat: (v) => bn(v) });
  const bill = [];
  r.rows.forEach((x, i) => {
    bill.push({ label: MBN[i], value: x.before, color: "#d1495b", title: `${MBN[i]} আগে: ৳${bn(x.before)}` });
    bill.push({ label: "", value: x.after, color: "#00a07a", title: `${MBN[i]} পরে: ৳${bn(x.after)}` });
  });
  $("chartBill").innerHTML = Charts.bars(bill, { height: 240, yFormat: (v) => bn(v) });

  $("tbl").innerHTML = "<tr><th>মাস</th><th>GHI</th><th>প্যানেলে</th><th>উৎপাদন</th><th>ব্যবহার</th><th>নিজে ব্যবহার</th><th>রপ্তানি</th><th>বিলযোগ্য</th><th>বিল আগে</th><th>বিল পরে</th></tr>" +
    r.rows.map((x, i) => `<tr><td>${MBN[i]}</td><td>${bn(clim.ghi[i], 2)}</td><td>${bn(x.poa, 2)}</td><td>${bn(x.gen)}</td><td>${bn(x.cons)}</td><td>${bn(x.self)}</td><td>${bn(x.exp)}</td><td>${bn(x.billed)}</td><td>৳${bn(x.before)}</td><td>৳${bn(x.after)}</td></tr>`).join("");

  const n = [];
  if (r.creditLeft > 0) n.push(`বছর শেষে ${bn(r.creditLeft)} ইউনিট উদ্বৃত্ত, ৳${bn(+$("exp").value, 2)}/ইউনিট দরে ধরা হয়েছে।`);
  n.push("রপ্তানি প্রণোদনা ৳১০.৫০/ইউনিট: নেট মিটারিং নির্দেশিকা ২০২৫ অনুযায়ী ২৮ ফেব্রুয়ারি ২০২৭-এর মধ্যে স্থাপিত সিস্টেম, ২৮ ফেব্রুয়ারি ২০৩০ পর্যন্ত।");
  n.push(`পেব্যাক হিসাবে সব বছরের জন্য একই ট্যারিফ ও রপ্তানি মূল্য ধরা হয়েছে; ২০৩০-এর পরের রপ্তানি মূল্য অজানা।`);
  n.push("নেট মিটারিং-এর যোগ্যতা (সংযোগের ধরন, অনুমোদিত লোড) নিজের বিতরণ কোম্পানির কাছে নিশ্চিত করুন।");
  $("notes").innerHTML = n.join("<br>");
}

const schedule = () => { clearTimeout(timer); timer = setTimeout(render, 80); };

async function loadClimate(custom) {
  const sel = GEO.find((d) => d.name === $("district").value);
  const lat = +$("lat").value, lon = +$("lon").value;
  if (!(lat > 20 && lat < 27 && lon > 88 && lon < 93)) { $("climSrc").innerHTML = '<span class="warn">স্থানাঙ্ক বাংলাদেশের বাইরে</span>'; return; }
  try {
    clim = await climateFor(custom ? null : sel && sel.name, lat, lon);
    $("climSrc").textContent = `${clim.src} · গড় GHI ${bn(clim.ghi.reduce((a, b) => a + b, 0) / 12, 2)} kWh/m²/দিন`;
    render();
  } catch (e) {
    $("climSrc").innerHTML = `<span class="warn">সৌর-তথ্য পাওয়া যায়নি (${e.message})। climate.yml workflow চালিয়ে জেলা-ডেটা তৈরি করুন।</span>`;
  }
}

async function init() {
  [GEO, CLIM, TARIFF] = await Promise.all([
    getJSON("data/districts_geo.json").then((j) => j.districts),
    getJSON("data/climate.json").then((j) => j.climate || {}).catch(() => ({})),
    getJSON("data/tariff.json"),
  ]);
  $("district").innerHTML = GEO.map((d) => `<option value="${d.name}">${d.bn} (${d.name})</option>`).join("");
  $("district").value = "Chattogram";
  $("exp").value = TARIFF.export.rate;
  $("cost").value = TARIFF.cost_per_kwp.value;
  $("pr").value = Solar.DEFAULTS.pr;
  $("alb").value = Solar.DEFAULTS.albedo;
  $("assume").textContent = `${TARIFF.cost_per_kwp.note} ট্যারিফ: ${TARIFF.name}, ${TARIFF.effective}।`;

  const pick = () => {
    const d = GEO.find((x) => x.name === $("district").value);
    $("lat").value = d.lat; $("lon").value = d.lon; $("tilt").value = Math.round(d.lat);
    loadClimate(false);
  };
  $("district").addEventListener("change", pick);
  ["lat", "lon"].forEach((id) => $(id).addEventListener("change", () => loadClimate(true)));
  ["area", "kwp", "tilt", "units", "units12", "day", "mode", "exp", "cost", "pr", "alb"]
    .forEach((id) => $(id).addEventListener("input", schedule));
  pick();
}

init().catch((e) => { $("climSrc").textContent = `লোড ব্যর্থ: ${e.message}`; });
