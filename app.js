{
// Ustaw true tylko przy hostowaniu strony samodzielnie: strony claude.ai nie ładują zewnętrznych kafelków mapy.
const SATELLITE = false;

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const NF = new Intl.NumberFormat("pl", {maximumFractionDigits: 1});
const fmt = v => NF.format(v);
const kn = v => isFinite(v) ? new Intl.NumberFormat("pl", {minimumFractionDigits: 1, maximumFractionDigits: 1}).format(v) : "—";
const rng = a => { const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? fmt(lo) : `${fmt(lo)}–${fmt(hi)}`; };
const plural = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) ? few : many;
const nRejs = n => `${n} ${plural(n, "rejs", "rejsy", "rejsów")}`;
const nJacht = n => `${n} ${plural(n, "jacht", "jachty", "jachtów")}`;
const DF = new Intl.DateTimeFormat("pl", {day: "numeric", month: "long", year: "numeric"});
const dates = V => { if (!V.start) return ""; const a = new Date(V.start), b = V.end ? new Date(V.end) : a; try { return DF.formatRange(a, b); } catch (e) { return DF.format(a) + " – " + DF.format(b); } };
const dms = (v, p, n) => { const a = Math.abs(v), d = Math.floor(a), m = ((a - d) * 60).toFixed(1).replace(".", ","); return `${d}°${m.padStart(4, "0")}′${v >= 0 ? p : n}`; };
const pos = ([x, y]) => `${dms(y, "N", "S")} ${dms(x, "E", "W")}`;
const COUNTRY = {Portsmouth:"Anglia",Dover:"Anglia",Dunkierka:"Francja",Zeebrugge:"Belgia",Amsterdam:"Holandia",Helgoland:"Niemcy",Cuxhaven:"Niemcy",Hooksiel:"Niemcy",Bremerhaven:"Niemcy","Thyborøn":"Dania",Aalborg:"Dania",Marstrand:"Szwecja","Göteborg":"Szwecja",Kopenhaga:"Dania","Kåseberga":"Szwecja","Rønne":"Bornholm, Dania","Ueckermünde":"Niemcy","Szczecin Dąbie":"Polska",Szczecin:"Polska","Stępnica":"Polska","Malmö":"Szwecja",Hanstholm:"Dania","Østerby Havn (Læsø)":"Dania"};
const country = (n, c) => COUNTRY[n] || (c && c[1] > 74 && c[0] > 5 && c[0] < 35 ? "Svalbard" : c && c[0] > 4 && c[0] < 32 && c[1] > 57.9 ? "Norwegia" : "");
const fold = s => String(s).toLowerCase().replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ł/g, "l").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9() -]/g, " ").replace(/\s+/g, " ").trim();
const baseName = s => fold(s).replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim();
const slug = s => fold(s).replace(/[()]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").slice(0, 40) || "rejs";
const NPH = 30, PH = i => `photos/p${String(((i % NPH) + NPH) % NPH).padStart(2, "0")}.jpg`;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const merc = ([x, y]) => { const s = Math.sin(y * Math.PI / 180); return [(x + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]; };
const unmerc = ([u, v]) => [u * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180 / Math.PI];
// polyline (1e5) for compact storage of tracks in the database
const enc = pts => { let out = "", px = 0, py = 0; const e = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ""; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [x, y] of pts) { const X = Math.round(x * 1e5), Y = Math.round(y * 1e5); out += e(Y - py) + e(X - px); px = X; py = Y; } return out; };
const dec = str => { const pts = []; let i = 0, x = 0, y = 0; const d = () => { let r = 0, s = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { y += d(); x += d(); pts.push([x / 1e5, y / 1e5]); } return pts; };

// ---------- club sheet parser ----------
// Route rows: start date, end date, voyage name, route ("A -> B -> ⚓︎ C"). Boat rows: boat, hours, miles, crew.
// Rows pair up in order (blank rows inside a block keep their place, so empty pairs are skipped together).
const ALIAS = {"copenhagen":"Kopenhaga","kobenhavn":"Kopenhaga","dunkirk":"Dunkierka","dunkerque":"Dunkierka","bremershaven":"Bremerhaven","gothenburg":"Göteborg",
  "horsund":"Hornsund (Polska Stacja Polarna)","hornsund":"Hornsund (Polska Stacja Polarna)","isbjornhamna":"Hornsund (Polska Stacja Polarna)","polska stacja polarna":"Hornsund (Polska Stacja Polarna)","stacja polarna hornsund":"Hornsund (Polska Stacja Polarna)",
  "stacja polarna umk":"Kaffiøyra (Stacja Polarna UMK)","kaffioyra":"Kaffiøyra (Stacja Polarna UMK)","granica polarnej czapy lodowej":"Granica lodu (80°34,7′N)","granica lodu":"Granica lodu (80°34,7′N)",
  "nikoy":"Nikøy (Bulandet)","sorland":"Sørland (Værøy)","husoya":"Husøy (Senja)","husoy":"Husøy (Senja)","osterby havn":"Østerby Havn (Læsø)","osterby":"Østerby Havn (Læsø)","floro":"Florø","szczecin dabie":"Szczecin Dąbie",
  "nauplion":"Nafplio","nauplio":"Nafplio","pedrika":"Perdika","nexo":"Nexø","christianso":"Christiansø","trzebiez":"Trzebież"};
const DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$|^(\d{4})-(\d{2})-(\d{2})$/;
const pdate = s => { const m = String(s || "").trim().match(DATE_RE); if (!m) return null;
  const [y, mo, d] = m[1] ? [+m[3], +m[2], +m[1]] : [+m[4], +m[5], +m[6]];
  const t = new Date(Date.UTC(y, mo - 1, d)); if (t.getUTCMonth() !== mo - 1 || y < 1990 || y > 2100) return null;
  return t.toISOString().slice(0, 10); };
const num = s => { s = String(s ?? "").trim().replace(/\s/g, "").replace(",", "."); return s === "" || isNaN(+s) ? null : +s; };
const splitRoute = route => {
  const body = String(route).replace(/\([^)]*\)/g, m => m.replace(/,/g, "⁣"));
  const stops = [];
  for (let t of body.split(/\s*(?:-{1,2}>|=>|→|⟶|[–—]>|,|;|\s[-–—]\s)\s*/)) {
    t = t.replace(/⁣/g, ",");
    const anchor = /⚓/.test(t);
    t = t.replace(/\[\s*⚓︎?️?\s*\]/g, "").replace(/⚓︎?️?/g, "").replace(/\[\s*\]/g, "").replace(/\s+/g, " ").trim();
    if (!t || /^\(?\s*todo\s*\)?$/i.test(t) || /^\.+$/.test(t)) continue;
    stops.push({raw: t, anchor});
  }
  return stops;
};
const parseSheet = text => {
  const rq = [], bq = [], errors = [], skipped = [];
  for (const line of String(text).replace(/\r/g, "").split("\n")) {
    if (!line.trim()) continue;
    const c = line.split("\t").map(x => x.trim());
    if (c.length >= 3 && (DATE_RE.test(c[0]) || c[0] === "") && c[2]) rq.push({start: pdate(c[0]), end: pdate(c[1]), rawDates: `${c[0]} – ${c[1] || ""}`, voy: c[2].replace(/\s+/g, " "), route: c[3] || ""});
    else if (c[0] && c.length >= 2 && !DATE_RE.test(c[0])) bq.push({name: c[0], h: num(c[1]), nm: num(c[2]), crew: num(c[3]) == null ? null : Math.round(num(c[3]))});
    else skipped.push(line);
  }
  if (!rq.length) errors.push("Nie znaleziono wierszy z trasami. Każdy wiersz trasy to: data początku, data końca, nazwa wyprawy, trasa — rozdzielone tabulatorem (tak kopiuje się z arkusza).");
  if (rq.length !== bq.length) errors.push(`Liczba wierszy z trasami (${rq.length}) nie zgadza się z liczbą wierszy z jachtami (${bq.length}). Każdej trasie odpowiada jeden wiersz: jacht, godziny, mile, liczba osób — w tej samej kolejności.`);
  const rows = [];
  rq.forEach((r, i) => { const b = bq[i]; if (!b || !r.route.trim() || b.h == null || b.nm == null) return;
    const stops = splitRoute(r.route);
    if (stops.length < 2) { errors.push(`Za mało portów w trasie: „${r.route}”.`); return; }
    const ok = !!(r.start && r.end && r.end >= r.start && (new Date(r.end) - new Date(r.start)) / 864e5 <= 60);
    rows.push({...r, ok, stops, boat: b, i: rows.length}); });
  return {rows, errors, skipped};
};
// group rows into voyages (by name) and legs (by overlapping dates; a row with bad dates joins the neighbouring leg with the same route)
const groupRows = rows => {
  const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;
  const overlap = (a, b) => { const lo = a.start > b.start ? a.start : b.start, hi = a.end < b.end ? a.end : b.end;
    return hi > lo && days(lo, hi) >= 0.5 * Math.min(days(a.start, a.end), days(b.start, b.end)); };
  const out = [];
  for (const r of rows) { let V = out.find(v => fold(v.title) === fold(r.voy)); if (!V) out.push(V = {title: r.voy, legs: [], rows: []}); V.rows.push(r); }
  for (const V of out) {
    for (const r of V.rows.filter(r => r.ok)) {
      const L = V.legs.find(L => L.start && overlap(L, r));
      if (L) { L.rows.push(r); if (r.start < L.start) L.start = r.start; if (r.end > L.end) L.end = r.end; }
      else V.legs.push({start: r.start, end: r.end, rows: [r], first: r.i});
    }
    for (const r of V.rows.filter(r => !r.ok)) {
      const sig = r.names.join(">");
      const L = V.legs.find(L => L.rows.some(x => Math.abs(x.i - r.i) === 1 && x.names.join(">") === sig));
      r.joined = !!L;
      if (L) L.rows.push(r); else V.legs.push({start: null, end: null, rows: [r], first: r.i});
    }
    V.legs.sort((a, b) => a.first - b.first);
  }
  return out;
};
window.VOYAGE_LIB = {parseSheet, splitRoute, pdate, fold, baseName, enc, dec};

// ---------- start ----------
const stepsEl = $("#steps"), nav = $(".nav"), cnt = $("#cnt"), prev = $("#prev"), next = $("#next"), homebtn = $("#homebtn");
const lb = $("#lb"), lbi = lb.querySelector("img");

const showErr = msg => { let b = document.getElementById("errbox"); if (!b) { b = document.createElement("div"); b.id = "errbox"; b.setAttribute("role", "alert"); document.body.append(b); } b.textContent = "Błąd strony: " + msg; };
addEventListener("error", e => showErr(e.message || "nieznany"));
addEventListener("unhandledrejection", e => showErr((e.reason && (e.reason.message || e.reason.code)) || String(e.reason)));
new Promise((res, rej) => { if (window.SEED && window.BASE && window.maplibregl) res([window.SEED, window.BASE]); else rej(new Error("nie wczytano danych mapy")); }).then(([SEED, land]) => {
  if (maplibregl.setWorkerUrl) maplibregl.setWorkerUrl("maplibre-gl-csp-worker.js");
  let DBV = [], META = {}, VOY = [];
  let PORTFIX = {};   // corrected port positions (ports/<id>: {name, lon, lat}), applied to every voyage using that port
  let db = null, assets = null, isAdmin = false;
  // voyage -> legs -> {routes: [{stops, hops}], boats: [{name, crew, h, nm, route}]}; older saved voyages are converted
  const norm = v => {
    if (!v.legs || !v.legs.length || v.legs[0].routes) return v;
    const ys = v.yachts || [];
    return {...v, legs: v.legs.map((l, li) => ({start: null, end: null, routes: [{stops: l.stops, hops: l.hops}],
      boats: ys.map(y => ({name: y.name || "", crew: y.crew ?? null, h: y.log[li]?.[0] || 0, nm: y.log[li]?.[1] || 0, route: 0}))}))};
  };
  const rebuild = () => {
    const vs = [...SEED.map(v => ({...v, seed: true})), ...DBV];
    VOY = vs.map(v => { const m = META[v.id] || {};
      const fresh = x => !v.seed || !v.rev || (x && x === v.rev);
      const b = norm(m.override && fresh(m.override.rev) ? {...v, ...m.override, rev: v.rev} : v);
      const crew = m.crew && fresh(m.crewRev) ? m.crew : null;
      const legs = (b.legs || []).map((L, li) => ({...L, boats: L.boats.map((x, bi) => { const k = li + ":" + bi; return crew && k in crew ? {...x, crew: crew[k]} : x; })}));
      return {...b, legs, photos: m.photos || {}, cover: m.cover || null, slides: m.slides || {}, credits: m.credits || {}, hidden: !!m.hidden}; })
      .filter(v => !v.hidden && v.legs && v.legs.length);
    VOY.forEach(V => {
      V.legs.forEach(L => { if (!L.routes || !L.routes.length) L.routes = [{stops: [], hops: []}]; L.stops = L.routes[0].stops; L.nm = L.boats.reduce((a, b) => a + b.nm, 0); L.h = L.boats.reduce((a, b) => a + b.h, 0);
        L.crew = L.boats.reduce((a, b) => a + (b.crew || 0), 0); L.crewKnown = L.boats.every(b => b.crew != null); });
      // moved ports: new position, and the tracks touching them end there
      V.portsOrig = V.ports;
      const moved = Object.keys(V.ports || {}).filter(n => PORTFIX[n]);
      if (moved.length) { V.ports = {...V.ports}; moved.forEach(n => { V.ports[n] = [PORTFIX[n].lon, PORTFIX[n].lat]; });
        V.legs.forEach(L => { L.routes = L.routes.map(R => ({...R, hops: (R.hops || []).map(h => { const a = PORTFIX[h.from], z = PORTFIX[h.to]; if (!a && !z) return h;
          const c = coordsOf(h).map(q => q.slice()); if (!c.length) return h; if (a) c[0] = [a.lon, a.lat]; if (z) c[c.length - 1] = [z.lon, z.lat]; return {...h, coords: c, enc: undefined}; })})); L.stops = L.routes[0].stops; }); }
      V.totNm = V.legs.reduce((a, L) => a + L.nm, 0); V.totH = V.legs.reduce((a, L) => a + L.h, 0);
      V.crew = V.legs.reduce((a, L) => a + L.crew, 0); V.crewKnown = V.legs.every(L => L.crewKnown);
      const by = new Map();
      V.legs.forEach(L => L.boats.forEach(b => { const k = b.name; const e = by.get(k) || {name: b.name, legs: 0, h: 0, nm: 0, crew: 0, crewKnown: true};
        e.legs++; e.h += b.h; e.nm += b.nm; e.crew += b.crew || 0; if (b.crew == null) e.crewKnown = false; by.set(k, e); }));
      V.boatTot = [...by.values()];
      const st = V.legs.map(L => L.start).filter(Boolean).sort(), en = V.legs.map(L => L.end).filter(Boolean).sort();
      V.start = V.start || st[0] || null; V.end = V.end || en[en.length - 1] || null;
      V.allStops = [...new Set(V.legs.flatMap(L => L.routes.flatMap(R => R.stops)))];
    });
    VOY.sort((a, b) => (b.start || "").localeCompare(a.start || ""));
  };
  rebuild();
  // editions held every year; a voyage belongs to one by its name (or an explicit "series" field)
  const SERIES = [
    {key: "sylwester", name: "Sylwester", re: /sylwest/},
    {key: "wsex", name: "WSEx", full: "Winter Sail Expedition", re: /\bwsex\b|winter sail/},
    {key: "may-i-sail", name: "May I Sail", re: /may i sail/},
    {key: "nne", name: "NNE", full: "Navigare Necesse Est", re: /\bnne\b|navigare/},
    {key: "sun-sail-experience", name: "Sun Sail Experience", re: /sun sail|\bssex\b/},
    {key: "znaczy-agh", name: "Znaczy AGH", re: /znaczy agh/},
    {key: "south-sail-sensation", name: "South Sail Sensation", re: /south sail|\bsss\b/},
    {key: "lange-wochenende", name: "Lange Wochenende", re: /\blange\b/}];
  const seriesOf = V => V.series || (SERIES.find(x => x.re.test(fold(V.title))) || {key: "inne"}).key;
  const seriesList = () => { const out = SERIES.map(x => ({...x, Vs: VOY.filter(v => seriesOf(v) === x.key)}));
    const other = VOY.filter(v => !SERIES.some(x => x.key === seriesOf(v))); if (other.length) out.push({key: "inne", name: "Inne rejsy", Vs: other}); return out; };
  const gFull = g => { const t = ((typeof TEXTS === "object" && TEXTS.series) || {})[g.key]; return t && t.full != null && t.full !== "" ? t.full : g.full || ""; };
  const yearOf = V => V.start ? V.start.slice(0, 4) : "";
  const vt = V => { const y = yearOf(V); return y && !String(V.title).includes(y) ? `${V.title} ${y}` : V.title; };

  // ---- map ----
  const grat = {type: "FeatureCollection", features: []};
  for (let x = -180; x <= 180; x += 10) grat.features.push({type: "Feature", geometry: {type: "LineString", coordinates: [[x, -80], [x, 85]]}});
  for (let y = -80; y <= 80; y += 10) grat.features.push({type: "Feature", geometry: {type: "LineString", coordinates: [[-180, y], [180, y]]}});
  const PAL = {
    chart: {sea:"#d3e6ee",deep:"#b9d4e2",land:"#f0e5c6",coast:"#8f7f57",lake:"#d3e6ee",river:"#9fc4d4",border:"#b29f75",grat:"#4d7488",plan:"#7d2a2a",wake:"#13375c",glow:"rgba(255,255,255,0.75)",pin:"#d62828",v:["#13375c","#b2391c","#2f6b3a","#6b3a8c","#8a5a12","#1f6f7a"]},
    night: {sea:"#0f2636",deep:"#0b1d2a",land:"#2a2b24",coast:"#6c8790",lake:"#0f2636",river:"#2c4b5c",border:"#555a4d",grat:"#8fb3c7",plan:"#fff1cf",wake:"#fff1cf",glow:"rgba(255,241,207,0.35)",pin:"#ff4a3d",v:["#fff1cf","#ff8a5c","#8fd19e","#c9a4ff","#f2c46d","#7fd6e0"]}};
  const P = PAL.chart; document.documentElement.dataset.map = "chart";
  const k = v => ["==", ["get", "k"], v];
  const empty = {type: "FeatureCollection", features: []}, NONE = "rgba(0,0,0,0)";
  const style = {version: 8, sources: {base: {type: "geojson", data: land, attribution: "Natural Earth"}, grat: {type: "geojson", data: grat},
      plan: {type: "geojson", data: empty}, others: {type: "geojson", data: empty}, fleet: {type: "geojson", data: empty}, wake: {type: "geojson", data: empty, lineMetrics: true}, ports: {type: "geojson", data: empty}},
    layers: [{id: "sea", type: "background", paint: {"background-color": P.sea}}, {id: "deep", type: "fill", source: "base", filter: k("deep"), paint: {"fill-color": P.deep}}]};
  if (SATELLITE) { style.sources.sat = {type: "raster", tileSize: 256, attribution: "Esri World Imagery", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"]}; style.layers.push({id: "sat", type: "raster", source: "sat"}); }
  else style.layers.push(
    {id: "land", type: "fill", source: "base", filter: k("land"), paint: {"fill-color": P.land}},
    {id: "lake", type: "fill", source: "base", filter: k("lake"), paint: {"fill-color": P.lake}},
    {id: "river", type: "line", source: "base", filter: k("river"), paint: {"line-color": P.river, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.6, 9, 1.6]}},
    {id: "border", type: "line", source: "base", filter: k("border"), paint: {"line-color": P.border, "line-width": 1, "line-dasharray": [3, 2]}},
    {id: "coast", type: "line", source: "base", filter: k("land"), paint: {"line-color": P.coast, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.6, 9, 1.4]}});
  style.layers.push(
    {id: "grat", type: "line", source: "grat", paint: {"line-color": P.grat, "line-opacity": 0.14, "line-width": 0.6}},
    {id: "others", type: "line", source: "others", layout: {"line-cap": "round", "line-join": "round"}, paint: {"line-color": ["get", "c"], "line-opacity": ["case", ["==", ["get", "h"], 1], 0.95, 0.55], "line-width": ["case", ["==", ["get", "h"], 1], 4, 2]}},
    {id: "others-hit", type: "line", source: "others", layout: {"line-cap": "round", "line-join": "round"}, paint: {"line-color": "#000", "line-opacity": 0, "line-width": 14}},
    {id: "fleet", type: "line", source: "fleet", layout: {"line-cap": "round", "line-join": "round"}, paint: {"line-color": ["get", "c"], "line-width": 2.4, "line-opacity": 0.85}},
    {id: "plan", type: "line", source: "plan", paint: {"line-color": P.plan, "line-opacity": 0.45, "line-width": 1.4, "line-dasharray": [2, 3]}},
    {id: "glow", type: "line", source: "wake", layout: {"line-cap": "round", "line-join": "round"}, paint: {"line-width": 8, "line-blur": 4, "line-gradient": ["step", ["line-progress"], NONE, 0.5, NONE]}},
    {id: "wake", type: "line", source: "wake", layout: {"line-cap": "round", "line-join": "round"}, paint: {"line-width": 2.8, "line-gradient": ["step", ["line-progress"], NONE, 0.5, NONE]}},
    {id: "pins", type: "circle", source: "ports", paint: {"circle-color": ["case", ["==", ["get", "a"], 1], "#fff", P.pin], "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 3, 9, 7], "circle-stroke-color": ["case", ["==", ["get", "a"], 1], P.pin, "#fff"], "circle-stroke-width": ["case", ["==", ["get", "a"], 1], 2.5, 1.5]}});
  const EUROPE = [[-12, 35], [36, 72]];
  const map = new maplibregl.Map({container: "map", style, bounds: EUROPE, minZoom: 0, maxZoom: 13, attributionControl: {compact: true}, dragRotate: false, pitchWithRotate: false, scrollZoom: false});
  map.addControl(new maplibregl.NavigationControl({showCompass: false}), "top-right");
  window.akzMap = map;   // for debugging and tests
  map.on("error", e => { if (e && e.error && !/abort/i.test(String(e.error.message))) showErr("mapa: " + e.error.message); });
  const mapEl = $("#map");
  // Ctrl (⌘ on a Mac) + scroll zooms the map around the cursor; plain scroll keeps moving through the slides.
  // A trackpad pinch arrives as a wheel event with ctrlKey, so pinching works too.
  const zoomHint = document.createElement("div"); zoomHint.className = "zoomhint"; zoomHint.hidden = true;
  zoomHint.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? "Przytrzymaj ⌘ i przewiń, aby przybliżyć mapę" : "Przytrzymaj Ctrl i przewiń, aby przybliżyć mapę";
  $("#map").appendChild(zoomHint);
  let hintT = null;
  $("#map").addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey)) { if (S) return; zoomHint.hidden = false; clearTimeout(hintT); hintT = setTimeout(() => { zoomHint.hidden = true; }, 1400); return; }
    e.preventDefault(); zoomHint.hidden = true;
    const r = map.getCanvas().getBoundingClientRect(), at = map.unproject([e.clientX - r.left, e.clientY - r.top]);
    const dz = -e.deltaY * (e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.004);
    map.stop(); map.easeTo({zoom: Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + dz)), around: at, duration: 0});
  }, {passive: false});
  const farChk = () => mapEl.classList.toggle("far", map.getZoom() < 5); map.on("zoom", farChk); map.on("moveend", farChk); farChk();
  [["Morze Północne",3.2,55.6],["Kanał La Manche",-0.6,50.35],["Skagerrak",9.2,57.85],["Kattegat",11.4,56.75],["Morze Bałtyckie",16.6,55.6],["Zatoka Niemiecka",7.0,54.4],["Morze Norweskie",4.5,66.5],["Morze Barentsa",28,73.5],["Morze Grenlandzkie",3,77.5],["Vestfjorden",13.6,67.75],["Cieśnina Hinlopen",18.6,79.25],["Isfjorden",14.6,78.32]].forEach(([n, x, y]) => {
    const el = document.createElement("div"); el.className = "seaname"; el.textContent = n; new maplibregl.Marker({element: el}).setLngLat([x, y]).addTo(map); });
  const bel = document.createElement("div"); bel.className = "boat";
  const boat = new maplibregl.Marker({element: bel}).setLngLat([0, 0]);
  let markers = [], labels = {};
  const setPorts = (portList, anchors = [], withLabels = true) => {
    markers.forEach(m => m.remove()); markers = []; labels = {};
    map.getSource("ports").setData({type: "FeatureCollection", features: portList.map(([p, c]) => ({type: "Feature", properties: {a: anchors.includes(p) ? 1 : 0}, geometry: {type: "Point", coordinates: c}}))});
    if (withLabels) for (const [p, c] of portList) { if (labels[p]) continue;
      const el = document.createElement("div"); el.className = "lbl"; el.textContent = p; labels[p] = el;
      markers.push(new maplibregl.Marker({element: el, anchor: "left"}).setLngLat(c).addTo(map)); }
  };
  const portsOf = Vs => Vs.flatMap(V => Object.entries(V.ports));
  const anchorsOf = Vs => Vs.flatMap(V => V.anchor || []);

  // ---- tracks ----
  const coordsOf = h => h.coords || dec(h.enc || "");
  // the animated wake follows each leg's main route (the one most boats sailed)
  const flatten = Vs => {
    const all = [], breaks = [], hops = [], legRange = [];
    Vs.forEach((V, vi) => V.legs.forEach((leg, li) => { const R = leg.routes[0], ls = all.length;
      R.hops.forEach((h, hi) => {
        const cs = coordsOf(h);
        const last = all[all.length - 1], gap = last && hi === 0 && (last[0] !== cs[0][0] || last[1] !== cs[0][1]);
        if (gap) breaks.push(all.length);
        const start = gap || !last ? all.length : all.length - 1;
        cs.forEach((c, j) => { if (gap || !last || j > 0) all.push(c); });
        hops.push({from: h.from, to: h.to, v: vi, leg: li, idx: hi, n: R.hops.length, start, end: all.length - 1});
      });
      const lh = hops.filter(h => h.v === vi && h.leg === li);
      if (lh.length) legRange.push({v: vi, leg: li, start: lh[0].start, end: lh[lh.length - 1].end}); }));
    const M = all.map(merc), m = [0];
    for (let i = 1; i < M.length; i++) m.push(m[i - 1] + Math.hypot(M[i][0] - M[i - 1][0], M[i][1] - M[i - 1][1]));
    const T = m[m.length - 1] || 1;
    return {Vs, all, M, m, T, breaks, hops, legRange, prog: i => m[i] / T};
  };
  // route variants of one leg, each in its own colour (boats that sailed a different way)
  const FC = ["#d62828", "#2a9d8f", "#f77f00", "#6a4c93", "#0077b6", "#8ab17d", "#b5179e", "#bc6c25", "#457b9d", "#e9c46a"];
  const legFleet = L => ({type: "FeatureCollection", features: L.routes.flatMap((R, i) => R.hops.map(h => ({type: "Feature", properties: {c: FC[i % FC.length]}, geometry: {type: "LineString", coordinates: coordsOf(h)}})))});
  const legPts = L => L.routes.flatMap(R => R.hops.flatMap(coordsOf));
  const parts = S => { const out = []; let run = [S.all[0]];
    for (let i = 1; i < S.all.length; i++) { if (S.breaks.includes(i)) { if (run.length > 1) out.push(run); run = [S.all[i]]; } else run.push(S.all[i]); }
    if (run.length > 1) out.push(run); return out; };
  const othersData = (Vs, hi = null) => ({type: "FeatureCollection", features: Vs.flatMap(V => { const i = VOY.indexOf(V);
    return parts(flatten([V])).map(c => ({type: "Feature", properties: {c: P.v[(i < 0 ? 0 : i) % P.v.length], h: (Array.isArray(hi) ? hi.includes(V) : V === hi) ? 1 : 0, id: V.id, n: vt(V)}, geometry: {type: "LineString", coordinates: c}})); })});
  let othersList = [], othersHi = null;
  const setOthers = (Vs, hi = null) => { othersList = Vs; othersHi = hi; map.getSource("others").setData(othersData(Vs, hi)); };
  const colorOf = V => P.v[Math.max(0, VOY.indexOf(V)) % P.v.length];
  // hovering a track names its voyage, clicking opens it (not during a presentation)
  const tip = document.createElement("div"); tip.className = "maptip"; tip.hidden = true; document.body.appendChild(tip);
  let tipId = null;
  map.on("mousemove", "others-hit", e => { if (mode === "present" || !e.features.length) return;
    const f = e.features[0].properties; map.getCanvas().style.cursor = "pointer";
    tip.textContent = f.n; tip.hidden = false; tip.style.left = e.originalEvent.clientX + 14 + "px"; tip.style.top = e.originalEvent.clientY + 14 + "px";
    if (tipId !== f.id) { tipId = f.id; const V = VOY.find(v => v.id === f.id); if (V) map.getSource("others").setData(othersData(othersList, V)); } });
  map.on("mouseleave", "others-hit", () => { map.getCanvas().style.cursor = ""; tip.hidden = true;
    if (tipId) { tipId = null; map.getSource("others").setData(othersData(othersList, othersHi)); } });
  map.on("click", "others-hit", e => { if (mode === "present" || !e.features.length) return; tip.hidden = true; tipId = null; location.hash = e.features[0].properties.id; });
  const bounds = cs => cs.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(cs[0], cs[0]));

  let S = null, curP = 0, anim = 0, lastDur = 0, instant = false;   // instant: jump the boat and the camera (redrawing the same slide)
  const grad = (p, col) => {
    const st = []; const add = (x, c) => { if (st.length && x <= st[st.length - 2] + 1e-9) st.splice(-2, 2); st.push(x, c); };
    for (const b of S.breaks) { const a = S.prog(b - 1), c = S.prog(b); if (a >= p) break; add(a, NONE); if (c < p) add(c, col); }
    add(Math.max(p, 1e-7), NONE);
    return ["step", ["line-progress"], p > 0 ? col : NONE, ...st];
  };
  const at = p => { const d = p * S.T; let lo = 0, hi = S.m.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S.m[mid] <= d) lo = mid; else hi = mid; }
    const seg = S.m[hi] - S.m[lo] || 1, t = Math.min(1, Math.max(0, (d - S.m[lo]) / seg));
    return {m: [S.M[lo][0] + (S.M[hi][0] - S.M[lo][0]) * t, S.M[lo][1] + (S.M[hi][1] - S.M[lo][1]) * t], hidden: S.breaks.includes(hi) && t > 0 && t < 1}; };
  const paint = p => { map.setPaintProperty("wake", "line-gradient", grad(p, P.wake)); map.setPaintProperty("glow", "line-gradient", grad(p, P.glow));
    const b = at(p); boat.setLngLat(unmerc(b.m)); bel.style.opacity = b.hidden ? 0 : 1; return b; };
  const animate = (p1, cam) => {
    cancelAnimationFrame(anim);
    const p0 = curP, c0 = merc(map.getCenter().toArray()), z0 = map.getZoom();
    const end = cam.chase ? at(p1).m : merc(cam.center), z1 = cam.zoom;
    const diag = Math.hypot(mapEl.clientWidth, mapEl.clientHeight), world = 512 * 2 ** Math.min(z0, z1);
    const travel = Math.max(Math.hypot(end[0] - c0[0], end[1] - c0[1]), Math.abs(p1 - p0) * S.T) * world / diag;
    const bump = travel > 1.2 ? Math.min(3, Math.log2(travel) + 0.3) : 0;
    const dur = reduce || instant ? 0 : Math.min(4200, 1000 + 900 * Math.log2(1 + travel)), t0 = performance.now(); lastDur = dur;
    const frame = now => {
      const t = dur ? Math.min(1, (now - t0) / dur) : 1, e = ease(t);
      curP = p0 + (p1 - p0) * e; const b = paint(curP);
      let c; if (cam.chase) { const w = ease(Math.min(1, t / 0.35)); c = [c0[0] + (b.m[0] - c0[0]) * w, c0[1] + (b.m[1] - c0[1]) * w]; }
      else c = [c0[0] + (end[0] - c0[0]) * e, c0[1] + (end[1] - c0[1]) * e];
      map.jumpTo({center: unmerc(c), zoom: z0 + (z1 - z0) * e - bump * Math.sin(Math.PI * e)});
      if (t < 1) anim = requestAnimationFrame(frame);
    };
    anim = requestAnimationFrame(frame);
  };

  // ---- photos ----
  const realPhotos = (V, stop) => (V.photos[stop] || []).map(id => "/_blob/" + id);
  const coverOf = (V, i) => V.cover ? "/_blob/" + V.cover : (Object.values(V.photos).flat()[0] ? "/_blob/" + Object.values(V.photos).flat()[0] : PH(i * 13));
  // photos on a slide: the admin's choice and layout for that slide, else photos filed under the port, else placeholders
  // framing of a photo on one slide: focal point x/y in %, zoom z, fit = show the whole photo
  const pidOf = src => src.startsWith("/_blob/") ? src.slice(7) : "";
  const frameCss = p => { const x = p ? p.x : 50, y = p ? p.y : 50;
    return `object-position:${x}% ${y}%;transform-origin:${x}% ${y}%;--z:${p ? p.z || 1 : 1}${p && p.fit ? ";object-fit:contain" : ""}`; };
  const credit = (V, id) => id && (V.credits || {})[id] ? String(V.credits[id]) : "";
  const imgTag = (V, key, src, cls, extra = "") => { const id = pidOf(src), p = id ? (((V.slides || {})[key] || {}).pos || {})[id] : null;
    return `<img ${cls}src="${src}"${id ? ` data-pid="${esc(id)}" data-credit="${esc(credit(V, id))}"` : ""} style="${frameCss(p)}" alt=""${extra}>`; };
  // ---- photo boards: photos placed freely on a slide. x, y, w are fractions of the board width, h = height / width ----
  let CANVAS = {}, OPEN_UNTIL = null, boardEditing = null;
  const openNow = () => !!OPEN_UNTIL && Date.parse(OPEN_UNTIL) > Date.now();
  const canArrange = () => editOn() || (SELF && openNow());
  const boardId = (V, key) => V.id + "__" + key.replace(/:/g, "-");
  // A board fills the slide below its text. Each photo box is a fraction of the board's width (x, w) and height (y, h),
  // so the whole arrangement grows with the panel. Photos fill their box (cover): never stretched, at most cropped a little.
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const fitItem = it => { it.w = Math.max(0.04, Math.min(1, it.w)); it.h = Math.max(0.04, Math.min(1, it.h));
    it.x = clamp01(Math.min(1 - it.w, it.x)); it.y = clamp01(Math.min(1 - it.h, it.y)); return it; };
  // boards saved by the earlier version (x, y, w relative to the width, b.h = height / width) are converted when read
  const normBoard = b => { if (!b) return null; const bh = b.h || 0.75;
    return {v: 2, items: (b.items || []).map(it => fitItem(b.v === 2 && it.h != null ? {...it} : {...it, y: it.y / bh, h: it.w * it.ar / bh}))}; };
  // a slide without its own board shows the photos chosen there earlier (or filed under its port) laid out in a grid;
  // the first save in the board editor turns that into a real board
  const legacyBoard = (V, key) => { const cfg = (V.slides || {})[key]; let ids = cfg && cfg.layout !== "none" && cfg.photos ? cfg.photos.slice() : [];
    if (!ids.length && key.startsWith("hop:")) { const [, li, hi] = key.split(":"), L = V.legs[+li], h = L && L.routes[0] && L.routes[0].hops[+hi]; if (h) ids = (V.photos[h.to] || []).slice(0, 7); }
    if (!ids.length) return null;
    const n = ids.length, cols = n === 1 ? 1 : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), g = 0.02, w = (1 - g * (cols - 1)) / cols, h = (1 - g * (rows - 1)) / rows;
    return {v: 2, legacy: true, items: ids.map((id, i) => ({id, x: (i % cols) * (w + g), y: Math.floor(i / cols) * (h + g), w, h, ar: 0.6667, z: i + 1,
      author: credit(V, id) || (SUBS.find(x => x.id === id) || {}).author || undefined}))}; };
  const uniq = b => { if (!b) return b; const seen = new Set(); return {...b, items: b.items.filter(it => it && !seen.has(it.id) && seen.add(it.id))}; };
  const boardOf = (V, key) => uniq(normBoard(CANVAS[boardId(V, key)]) || legacyBoard(V, key));
  const itemCss = it => `left:${it.x * 100}%;top:${it.y * 100}%;width:${it.w * 100}%;height:${it.h * 100}%;z-index:${(it.z || 0) + 10}${it.rot ? `;transform:rotate(${it.rot}deg)` : ""}`;
  const authorOf = (V, it) => it.author != null ? it.author : credit(V, it.id) || (SUBS.find(x => x.id === it.id) || {}).author || "";
  const boardHtml = (V, key) => { const b = boardOf(V, key); if (!b || !b.items.length) return "";
    return `<div class="board">${[...b.items].sort((a, c) => (a.z || 0) - (c.z || 0)).map(it => { const au = authorOf(V, it);
      return `<button type="button" class="bi" style="${itemCss(it)}" aria-label="Powiększ zdjęcie${au ? ", fot. " + esc(au) : ""}"><img loading="lazy" src="/_blob/${esc(it.id)}" alt="" data-credit="${esc(au)}">${au ? `<span class="bcr">fot. ${esc(au)}</span>` : ""}</button>`; }).join("")}</div>`; };
  // the shape (height / width) the board has on its slide right now: the editor uses the same shape, just larger
  const slideAspect = key => { const sec = stepsEl.querySelector(`[data-key="${CSS.escape(key)}"]`); if (!sec) return 0.75;
    let bd = sec.querySelector(".board"), probe = null, grid = null;
    if (!bd) { const host = sec.querySelector(":scope > .over") || sec; grid = sec.querySelector(":scope > .ph"); if (grid) grid.style.display = "none";
      probe = bd = document.createElement("div"); bd.className = "board"; host.insertBefore(bd, host.querySelector(":scope > .stools")); }
    const r = bd.getBoundingClientRect(); if (probe) { probe.remove(); if (grid) grid.style.display = ""; }
    return r.width > 60 && r.height > 60 ? r.height / r.width : 0.75; };
  const slidePhotos = (V, key) => boardHtml(V, key);
  // full-bleed background of hero/leg slides, with the author in the corner
  const bgImg = (V, key, src, lazy) => { const by = credit(V, pidOf(src));
    return imgTag(V, key, src, lazy ? 'loading="lazy" class="bg" ' : 'class="bg" ') + (by ? `<span class="credit">fot. ${esc(by)}</span>` : ""); };
  const tools = (V, key, upload = true) => mode === "present" ? "" : `<div class="stools">${upload && !editOn() && canArrange()
      ? `<button type="button" class="tbtn open" data-board="${esc(V.id)}|${key}">Dodaj i ułóż zdjęcia</button>`
      : upload ? `<button type="button" class="tbtn up" data-up="${esc(V.id)}|${key}">📷 Dodaj zdjęcia</button>` : ""}${upload && editOn() ? `<button type="button" class="tbtn ed" data-board="${esc(V.id)}|${key}">Układaj zdjęcia</button>` : ""}${(key === "hero" || key.startsWith("leg:")) && canArrange() && Object.keys(V.ports || {}).length ? `<button type="button" class="tbtn${editOn() ? " ed" : " open"}" data-ports="${esc(V.id)}">Popraw porty</button>` : ""}${editOn() && key !== "log" ? `<button type="button" class="tbtn ed" data-ed="${esc(V.id)}|${key}">Edytuj</button>` : ""}</div>`;

  // ---- story ----
  let steps = [], secs = [], cur = -1, io = null, mode = "home";
  const stats = (nm, h, extra = "") => `<div class="big"><div>${nm} Mm<small>mil morskich</small></div><div>${h} h<small>żeglugi</small></div>${extra}</div>`;
  const route = stops => !stops.length ? "Trasa nieznana" : stops.length === 1 ? esc(stops[0]) : `${esc(stops[0])} – ${esc(stops[stops.length - 1])}`;
  const nOs = n => `${n} ${plural(n, "osoba", "osoby", "osób")}`;
  const crewTxt = (n, known) => known ? fmt(n) : (n ? fmt(n) + "+" : "—");
  const legDates = L => L.start ? dates(L) : "";
  const fleet = V => V.boatTot.length ? `<div class="fleet"><span class="kick">${V.boatTot.length > 1 ? nJacht(V.boatTot.length) : "Jacht"}</span>${V.boatTot.map(y => `<span class="chip">${esc(y.name)}</span>`).join("")}</div>` : "";
  const table = (head, rows, tot) => `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}${tot ? `<tr class="tot">${tot.map(c => `<td><b>${c}</b></td>`).join("")}</tr>` : ""}</tbody></table></div>`;
  const sw = i => `<span class="sw" style="background:${FC[i % FC.length]}"></span>`;

  const build = S => {
    const out = [], multi = S.Vs.length > 1;
    if (mode === "present") { const nm = S.Vs.reduce((a, v) => a + v.totNm, 0), h = S.Vs.reduce((a, v) => a + v.totH, 0);
      out.push({html: `<section class="step overview"><div class="kick">Prezentacja · ${S.Vs.length} ${plural(S.Vs.length, "wyprawa", "wyprawy", "wypraw")} · ${nRejs(S.Vs.reduce((a, v) => a + v.legs.length, 0))}</div>
      <h1>${esc(presOpts.title || "Co dziś pokażemy")}</h1>
      <ol class="plan">${S.Vs.map(v => `<li><span class="sw" style="background:${colorOf(v)}"></span><span><b>${esc(vt(v))}</b><span class="hint2">${[dates(v), nRejs(v.legs.length), nJacht(v.boatTot.length), fmt(v.totNm) + " Mm"].filter(Boolean).join(" · ")}</span></span></li>`).join("")}</ol>
      ${stats(fmt(nm), fmt(h))}<div class="hint">Naciśnij ↓ lub przewiń, aby zacząć</div></section>`, cam: {all: true}, upto: 0, port: null, overview: true}); }
    S.Vs.forEach((V, vi) => {
      let pi = VOY.indexOf(V) * 13; const ph = () => PH(pi++);
      const vh = S.hops.filter(h => h.v === vi), vfirst = vh[0], vlast = vh[vh.length - 1];
      // voyages or legs without a known route: no track, the map shows their ports (if any) instead
      const vcam = vfirst ? {from: vfirst.start, to: vlast.end} : {pts: Object.values(V.ports)};
      const stopPts = L => L.stops.map(p => V.ports[p]).filter(Boolean);
      let last = vfirst ? vfirst.start : (out.length ? out[out.length - 1].upto : 0);
      out.push({key: "hero", html: `<section class="step hero">${bgImg(V, "hero", coverOf(V, VOY.indexOf(V)))}<div class="over">
        <div class="kick">${multi ? `Wyprawa ${vi + 1} z ${S.Vs.length} · ` : ""}${nRejs(V.legs.length)}${dates(V) ? " · " + dates(V) : ""}</div>
        <h1>${esc(vt(V))}</h1>${V.sub ? `<p class="sub">${esc(V.sub)}</p>` : ""}
        ${stats(fmt(V.totNm), fmt(V.totH), `<div>${V.boatTot.length}<small>${plural(V.boatTot.length, "jacht", "jachty", "jachtów")}</small></div>${V.crew ? `<div>${crewTxt(V.crew, V.crewKnown)}<small>osób w załogach</small></div>` : ""}`)}
        ${fleet(V)}${multi ? "" : `<div class="hint">Przewiń lub naciśnij ↓, aby płynąć</div>`}${boardHtml(V, "hero")}${tools(V, "hero")}</div></section>`,
        cam: vcam, upto: last, port: null});
      V.legs.forEach((L, li) => {
        const lr = S.legRange.find(r => r.v === vi && r.leg === li), lh = vh.filter(h => h.leg === li);
        const one = L.boats.length === 1, b0 = L.boats[0];
        out.push({key: "leg:" + li, html: `<section class="step leg">${bgImg(V, "leg:" + li, realPhotos(V, L.stops[0])[0] || ph(), true)}<div class="over">
          <div class="kick">${multi ? esc(vt(V)) + " · " : ""}Rejs ${li + 1} z ${V.legs.length}${legDates(L) ? " · " + legDates(L) : ""}</div><h2>${route(L.stops)}</h2>
          ${stats(fmt(L.nm), fmt(L.h), one ? `<div>${b0.crew == null ? "—" : fmt(b0.crew)}<small>${b0.crew == null ? "załoga: brak danych" : plural(b0.crew, "osoba", "osoby", "osób") + " w załodze"}</small></div><div>${kn(L.nm / L.h)} w<small>średnio</small></div>` : `<div>${L.boats.length}<small>${plural(L.boats.length, "jacht", "jachty", "jachtów")}</small></div>`)}
          ${one ? `<div class="fleet"><span class="kick">Jacht</span><span class="chip">${esc(b0.name)}</span></div>` : ""}
          <div class="facts"><span class="w">${esc(L.stops.join(" · "))}</span></div>${boardHtml(V, "leg:" + li)}${tools(V, "leg:" + li)}${one && editOn() && mode !== "present" ? `<div class="stools"><button type="button" class="tbtn ed" data-ed="${esc(V.id)}|boats:${li}">Edytuj jacht i załogę</button></div>` : ""}</div></section>`,
          cam: lr ? {from: lr.start, to: lr.end} : {pts: stopPts(L)}, upto: lr ? lr.start : last, port: L.stops[0] || null});
        // short page: who sailed this leg (only for flotillas; one boat is shown on the leg slide itself)
        const vars = L.routes.length > 1;
        if (!one || vars) {
        const rows = L.boats.map(b => [`${vars ? sw(b.route) : ""}${esc(b.name)}`, b.crew == null ? "—" : fmt(b.crew), fmt(b.h) + " h", fmt(b.nm) + " Mm", kn(b.nm / b.h) + " w"]);
        out.push({key: "boats:" + li, html: `<section class="step boats"><div class="kick">Rejs ${li + 1} · ${one ? "jacht i załoga" : "jachty i załogi"}</div>
          <h2 class="name">${one ? esc(b0.name) : nJacht(L.boats.length)}</h2>
          ${one ? stats(fmt(b0.nm), fmt(b0.h), `<div>${b0.crew == null ? "—" : fmt(b0.crew)}<small>${b0.crew == null ? "załoga: brak danych" : plural(b0.crew, "osoba", "osoby", "osób") + " w załodze"}</small></div>`)
            : table(["Jacht", "Załoga", "Godziny", "Mile", "Średnio"], rows, ["Razem", crewTxt(L.crew, L.crewKnown), fmt(L.h) + " h", fmt(L.nm) + " Mm", kn(L.nm / L.h) + " w"])}
          ${vars ? `<div class="vars"><b>Warianty trasy</b>${L.routes.map((R, i) => `<p>${sw(i)}<span>${esc(R.stops.join(" → "))}<small> · ${nJacht(L.boats.filter(b => b.route === i).length)}</small></span></p>`).join("")}</div>` : ""}
          ${!L.crewKnown ? `<p class="note">Brak danych o liczbie osób — administrator może je uzupełnić.</p>` : ""}${tools(V, "boats:" + li, false)}</section>`,
          cam: {pts: legPts(L).length ? legPts(L) : stopPts(L)}, upto: lr ? lr.start : last, port: null, fleet: vars ? [vi, li] : null}); }
        if (lr) last = lr.end;
        lh.forEach(h => out.push({key: `hop:${li}:${h.idx}`, html: `<section class="step"><div class="kick">Rejs ${li + 1} · etap ${h.idx + 1} z ${h.n}</div>
          <h2 class="name">${esc(h.to)}</h2>
          <div class="facts"><b>poprzedni port: ${esc(h.from)}</b>${(V.anchor || []).includes(h.to) ? "<span>na kotwicy</span>" : ""}${country(h.to, V.ports[h.to]) ? `<span>${country(h.to, V.ports[h.to])}</span>` : ""}<span>${pos(V.ports[h.to])}</span></div>${slidePhotos(V, `hop:${li}:${h.idx}`)}${tools(V, `hop:${li}:${h.idx}`)}</section>`,
          cam: {chase: true}, upto: h.end, port: h.to, fleet: vars ? [vi, li] : null}));
      });
      const legRows = V.legs.map((L, i) => [`${i + 1}. ${route(L.stops)}${legDates(L) ? `<small class="d">${legDates(L)}</small>` : ""}`, L.boats.length > 3 ? nJacht(L.boats.length) : esc(L.boats.map(b => b.name).join(", ")), fmt(L.h) + " h", fmt(L.nm) + " Mm"]);
      const boatRows = V.boatTot.map(b => [esc(b.name), nRejs(b.legs), crewTxt(b.crew, b.crewKnown), fmt(b.h) + " h", fmt(b.nm) + " Mm"]);
      out.push({key: "log", html: `<section class="step"><div class="kick">${esc(vt(V))} · dziennik</div><h2 class="name">${fmt(V.totNm)} Mm za rufą</h2>
        ${table(["Rejs", "Jachty", "Godziny", "Mile"], legRows, ["Razem", nJacht(V.boatTot.length), fmt(V.totH) + " h", fmt(V.totNm) + " Mm"])}
        <h3>Jachty</h3>${table(["Jacht", "Rejsy", "Załogi", "Godziny", "Mile"], boatRows, V.boatTot.length > 1 ? ["Razem", "", crewTxt(V.crew, V.crewKnown), fmt(V.totH) + " h", fmt(V.totNm) + " Mm"] : null)}
        ${slidePhotos(V, "log")}${tools(V, "log")}</section>`,
        cam: vcam, upto: vlast ? vlast.end : last, port: vlast ? vlast.to : null});
    });
    if (multi) { const nm = S.Vs.reduce((a, v) => a + v.totNm, 0), h = S.Vs.reduce((a, v) => a + v.totH, 0);
      out.push({html: `<section class="step"><div class="kick">Podsumowanie</div><h2 class="name">${fmt(nm)} Mm pod żaglami</h2>
      ${table(["Wyprawa", "Jachty", "Godziny", "Mile"], S.Vs.map(v => [`${esc(vt(v))} <small class="d">${nRejs(v.legs.length)}</small>`, String(v.boatTot.length), fmt(v.totH) + " h", fmt(v.totNm) + " Mm"]), ["Razem", "", fmt(h) + " h", fmt(nm) + " Mm"])}</section>`,
      cam: {all: true}, upto: Math.max(0, S.all.length - 1), port: null}); }
    out[out.length - 1].html = out[out.length - 1].html.replace(/<\/section>$/, `<p class="note">Godziny i mile pochodzą z dzienników jachtowych; przy kilku jachtach to suma wszystkich jachtów. Ślad na mapie odtworzono z tras plotera i żeglugi między portami. Tam, gdzie brakuje zdjęć, pokazano grafiki poglądowe.</p>
      <div><button type="button" class="btn ghost" data-home>${mode === "present" ? "Zakończ prezentację" : "← Wszystkie wyprawy"}</button></div></section>`);
    return out;
  };
  const go = i => {
    if (!S || i === cur) return; cur = i; const s = steps[i]; closeSpot();
    const wide = innerWidth > 860, track = S.all.length > 1, p1 = track ? S.prog(Math.min(s.upto, S.all.length - 1)) : 0;
    let moving = 0;
    if (s.cam.chase && track) { animate(p1, {chase: true, zoom: wide ? 7.3 : 6.4}); moving = lastDur; }
    else { const pts = s.cam.pts || (s.cam.all ? S.all : S.all.slice(s.cam.from, s.cam.to + 1));
      if (pts.length) { const c = map.cameraForBounds(bounds(pts), {padding: wide ? 70 : 36});
        const cam = {center: c.center.toArray ? c.center.toArray() : [c.center.lng, c.center.lat], zoom: Math.min(pts.length > 1 ? 8.6 : 7, c.zoom)};
        if (track) { animate(p1, cam); moving = lastDur; } else { map.easeTo({...cam, duration: reduce || instant ? 0 : 1200}); moving = reduce || instant ? 0 : 1200; } } }
    // presentation: once the boat has arrived, the slide's photos come up big over everything
    if (mode === "present" && presOpts.zoom !== false && secs[i] && secs[i].querySelector(".board .bi")) spotT = setTimeout(() => openSpot(i), moving + (reduce ? 0 : 350));
    Object.entries(labels).forEach(([p, el]) => el.classList.toggle("on", p === s.port));
    map.getSource("fleet").setData(s.fleet ? legFleet(S.Vs[s.fleet[0]].legs[s.fleet[1]]) : empty);
    if (mode === "present") { const ov = !!s.overview;
      map.getSource("others").setData(ov ? othersData(S.Vs) : empty); map.setLayoutProperty("plan", "visibility", ov ? "none" : "visible");
      bel.style.visibility = ov ? "hidden" : ""; mapEl.classList.toggle("nolabels", ov); }
    cnt.textContent = `${i + 1} / ${steps.length}`; if (!tocEl.hidden) renderToc(); prev.disabled = i === 0; next.disabled = i === steps.length - 1;
    scheduleAuto();
  };
  // ---- presentation: the slide's photo board, zoomed in over the map and the panel ----
  let spot = null, spotT = 0;
  const spotEl = document.createElement("div"); spotEl.className = "spot"; spotEl.hidden = true; spotEl.setAttribute("role", "dialog"); spotEl.setAttribute("aria-label", "Zdjęcia ze slajdu");
  document.body.appendChild(spotEl);
  const closeSpot = (fast = true) => { clearTimeout(spotT); if (!spot) return; const el = spotEl; spot = null;
    el.classList.remove("in"); el.classList.add("out"); setTimeout(() => { if (!spot) { el.hidden = true; el.classList.remove("out"); el.innerHTML = ""; } }, fast ? 220 : 400); };
  // the photos as justified rows that fill the screen (each keeps the shape of its frame on the slide);
  // tries every number of rows and keeps the one with the biggest photos
  const collage = (ars, W, H, gap) => { const n = ars.length; let best = null;
    for (let r = 1; r <= n; r++) { const tot = ars.reduce((a, b) => a + b, 0), rows = []; let row = [], sum = 0, left = tot;
      ars.forEach((a, k) => { row.push(k); sum += a; const want = left / (r - rows.length);
        if (rows.length < r - 1 && sum >= want * 0.92 && n - k - 1 >= r - rows.length - 1) { rows.push(row); left -= sum; row = []; sum = 0; } });
      if (row.length) rows.push(row); if (rows.length !== r) continue;
      const hs = rows.map(rw => (W - gap * (rw.length - 1)) / rw.reduce((a, k) => a + ars[k], 0));
      const th = hs.reduce((a, b) => a + b, 0) + gap * (rows.length - 1), f = Math.min(1, (H - gap * (rows.length - 1)) / (th - gap * (rows.length - 1)));
      const area = rows.reduce((a, rw, ri) => a + rw.reduce((b, k) => b + (hs[ri] * f) ** 2 * ars[k], 0), 0);
      if (!best || area > best.area) best = {rows, hs: hs.map(h => h * f), area}; }
    const out = [], th = best.hs.reduce((a, b) => a + b, 0) + gap * (best.rows.length - 1); let y = (H - th) / 2;
    best.rows.forEach((rw, ri) => { const h = best.hs[ri], rwW = rw.reduce((a, k) => a + ars[k] * h, 0) + gap * (rw.length - 1); let x = (W - rwW) / 2;
      rw.forEach(k => { out[k] = {x, y, w: ars[k] * h, h}; x += ars[k] * h + gap; }); y += h + gap; });
    return out; };
  const openSpot = i => { const src = secs[i] && secs[i].querySelector(".board"); if (!src || i !== cur || mode !== "present") return;
    // reading order on the slide: top to bottom, left to right
    const its = [...src.querySelectorAll(".bi")].map(el => ({el, r: el.getBoundingClientRect()})).filter(o => o.r.width > 4 && o.r.height > 4)
      .sort((a, b) => Math.abs(a.r.top - b.r.top) > Math.min(a.r.height, b.r.height) / 2 ? a.r.top - b.r.top : a.r.left - b.r.left);
    if (!its.length) return;
    const top = 68, side = innerWidth > 860 ? 40 : 12, W = innerWidth - 2 * side, H = innerHeight - top - (innerWidth > 860 ? 100 : 90);
    // big, the whole photo is shown (its own shape, not the crop of the small frame)
    const ar = o => { const im = o.el.querySelector("img"); return im && im.naturalWidth ? im.naturalWidth / im.naturalHeight : o.r.width / o.r.height; };
    const L = collage(its.map(ar), W, H, innerWidth > 860 ? 14 : 8);
    const name = secs[i].querySelector(".name"), kick = secs[i].querySelector(".kick");
    spotEl.innerHTML = `<div class="spot-bg"></div><div class="spot-cap" style="left:${side}px;bottom:${innerWidth > 860 ? 46 : 30}px">${kick ? `<span>${esc(kick.textContent)}</span>` : ""}${name ? `<b>${esc(name.textContent)}</b>` : ""}</div>` +
      its.map((o, k) => { const im = o.el.querySelector("img"), cr = im.dataset.credit || "", p = L[k];
        return `<button type="button" class="spi" style="left:${side + p.x}px;top:${top + p.y}px;width:${p.w}px;height:${p.h}px" aria-label="Powiększ zdjęcie${cr ? ", fot. " + esc(cr) : ""}">
          <img src="${esc(im.src)}" alt="" data-credit="${esc(cr)}">${cr ? `<span class="bcr">fot. ${esc(cr)}</span>` : ""}</button>`; }).join("");
    // every photo starts exactly over its small frame on the slide, then flies to its place
    const els = [...spotEl.querySelectorAll(".spi")];
    els.forEach((e, k) => { const r = its[k].r, p = L[k]; e.style.transform = `translate(${r.left - side - p.x}px,${r.top - top - p.y}px) scale(${r.width / p.w},${r.height / p.h})`;
      e.style.transitionDelay = (reduce ? 0 : Math.min(k * 40, 300)) + "ms"; });
    spotEl.hidden = false; spotEl.classList.remove("out"); spot = {i}; void spotEl.offsetWidth;
    spotEl.classList.add("in"); els.forEach(e => { e.style.transform = ""; }); };
  spotEl.addEventListener("click", e => { const bi = e.target.closest(".spi");
    if (bi) { const im = bi.querySelector("img"); lbi.src = im.src; $("#lbc").textContent = im.dataset.credit ? "fot. " + im.dataset.credit : ""; lb.classList.add("open"); $("#lbx").focus(); return; }
    closeSpot(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && spot && !lb.classList.contains("open")) closeSpot(); });
  addEventListener("resize", () => closeSpot());

  // ---- automatic slides: the next slide comes N seconds after the boat reaches the current one ----
  let presOpts = {title: "", auto: false, sec: 8, zoom: true}, autoT = 0, autoPaused = false;
  try { presOpts = {...presOpts, ...JSON.parse(sessionStorage.getItem("akz-pres") || "{}")}; } catch (e) {}
  const autobtn = $("#autobtn");
  const scheduleAuto = () => { clearTimeout(autoT);
    const on = mode === "present" && presOpts.auto; autobtn.hidden = !on;
    autobtn.textContent = autoPaused ? "▶ Wznów" : `⏸ Pauza (${presOpts.sec} s)`;
    if (!on || autoPaused || !S || cur >= steps.length - 1) return;
    autoT = setTimeout(() => jump(1), lastDur + presOpts.sec * 1000); };
  autobtn.addEventListener("click", () => { autoPaused = !autoPaused; scheduleAuto(); });
  addEventListener("keydown", e => { if (mode === "present" && presOpts.auto && (e.key === "p" || e.key === "P") && !e.target.closest("input,textarea,select")) { autoPaused = !autoPaused; scheduleAuto(); } });
  let lock = false, lockT = 0;
  addEventListener("scroll", () => { if (lock) { clearTimeout(lockT); lockT = setTimeout(() => { lock = false; }, 250); } }, {passive: true});
  const jump = d => { if (!S) return; const i = Math.max(0, Math.min(secs.length - 1, cur + d)); if (i === cur) return;
    lock = true; clearTimeout(lockT); lockT = setTimeout(() => { lock = false; }, 1500);
    go(i); secs[i].scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "start"}); };
  prev.addEventListener("click", () => jump(-1)); next.addEventListener("click", () => jump(1));
  // ---- list of slides (click the counter): every sailing with its stops, click to go there ----
  const tocEl = document.createElement("div"); tocEl.className = "toc"; tocEl.hidden = true; tocEl.setAttribute("role", "dialog"); tocEl.setAttribute("aria-label", "Spis slajdów");
  document.body.appendChild(tocEl);
  const goTo = i => { if (!S || !secs[i]) return; lock = true; clearTimeout(lockT); lockT = setTimeout(() => { lock = false; }, 1500);
    go(i); secs[i].scrollIntoView({behavior: "auto", block: "start"}); };
  const renderToc = () => { if (!S) return;
    const rows = secs.map((sec, i) => { const k = steps[i].key || "", h = sec.querySelector("h1,h2"), t = h ? h.textContent.trim() : "", kk = sec.querySelector(".kick");
      const kind = k.startsWith("leg:") ? "t-leg" : k.startsWith("hop:") || k.startsWith("boats:") ? "t-sub" : "t-top";
      const label = k.startsWith("leg:") ? (kk ? kk.textContent.split("·").slice(0, 2).join("·").trim() + " — " : "") + t
        : k.startsWith("boats:") ? "Jachty i załogi" : k === "log" ? "Dziennik: " + t : t || (kk ? kk.textContent : "Slajd " + (i + 1));
      return `<li class="${kind}${i === cur ? " on" : ""}"><button type="button" data-i="${i}"${i === cur ? ' aria-current="true"' : ""}><span class="n">${i + 1}</span>${esc(label)}</button></li>`; }).join("");
    tocEl.innerHTML = `<div class="toc-h"><b>Spis slajdów</b><button type="button" class="btn ghost sm" data-x>Zamknij</button></div><ol>${rows}</ol>`;
    const on = tocEl.querySelector("li.on"); if (on) on.scrollIntoView({block: "center"}); };
  const openToc = () => { renderToc(); tocEl.hidden = false; const b = tocEl.querySelector("li.on button") || tocEl.querySelector("button"); if (b) b.focus({preventScroll: true}); };
  const closeToc = () => { if (tocEl.hidden) return; tocEl.hidden = true; cnt.focus({preventScroll: true}); };
  cnt.addEventListener("click", () => tocEl.hidden ? openToc() : closeToc());
  tocEl.addEventListener("click", e => { if (e.target.closest("[data-x]")) return closeToc(); const b = e.target.closest("[data-i]"); if (b) { goTo(+b.dataset.i); renderToc(); } });
  addEventListener("keydown", e => { if (e.key === "Escape" && !tocEl.hidden) closeToc(); });
  addEventListener("click", e => { if (!tocEl.hidden && !e.target.closest(".toc,#cnt")) closeToc(); });
  // discrete scrolling inside a voyage or a presentation: the slightest wheel or swipe goes to the next/previous slide,
  // never stopping between two. One gesture (a trackpad flick keeps sending events for a while) moves one slide.
  // A slide taller than the screen is first scrolled to its end, then the next gesture moves on.
  const freeScroll = t => t && t.closest && t.closest(".toc,.dlg,.drawer,.bed,.ped,#lb,.modal,[role=dialog],textarea,select,.maplibregl-ctrl");
  let gestT = 0, gestBusy = false, gestAt = 0;
  const endGesture = () => { clearTimeout(gestT); gestT = setTimeout(() => { if (performance.now() - gestAt > 650) gestBusy = false; else endGesture(); }, 180); };
  const overflowLeft = d => { const sec = secs[cur]; if (!sec) return 0; const r = sec.getBoundingClientRect();
    return d > 0 ? r.bottom - innerHeight : -r.top; };
  const step1 = (d, e) => {
    if (overflowLeft(d) > 4 && !gestBusy) return false;            // let the browser scroll through a long slide
    if (e) e.preventDefault();
    if (gestBusy) { endGesture(); return true; }
    gestBusy = true; gestAt = performance.now(); endGesture(); jump(d); return true; };
  addEventListener("wheel", e => { if (!S || e.ctrlKey || e.metaKey || freeScroll(e.target) || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
    if (!e.deltaY) return; step1(e.deltaY > 0 ? 1 : -1, e); }, {passive: false});
  let touchY = null;
  addEventListener("touchstart", e => { touchY = S && e.touches.length === 1 && !freeScroll(e.target) && !e.target.closest("#map") ? e.touches[0].clientY : null; }, {passive: true});
  addEventListener("touchmove", e => { if (touchY == null) return; const dy = touchY - e.touches[0].clientY, d = dy > 0 ? 1 : -1;
    if (overflowLeft(d) > 4) return; e.preventDefault();
    if (Math.abs(dy) > 24) { touchY = null; if (!gestBusy) { gestBusy = true; gestAt = performance.now(); endGesture(); jump(d); } } }, {passive: false});
  addEventListener("touchend", () => { touchY = null; }, {passive: true});
  addEventListener("keydown", e => {
    if (lb.classList.contains("open") || !S || !$("#presdlg").hidden || e.target.closest("input,textarea,select,.toc")) return;
    if (e.key === " " && e.target.closest("button")) return;
    if (["ArrowDown", "ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); jump(1); }
    if (["ArrowUp", "ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); jump(-1); }
  });

  // ---- views ----
  let picked = new Set();
  const navMode = m => { [cnt, prev, next].forEach(el => el.hidden = m !== "story"); homebtn.hidden = m === "landing"; setNoMap(m === "landing" || m === "events");
    const pres = m === "story" && mode === "present"; $("#fsbtn").hidden = !pres; $("#cleanbtn").hidden = !pres;
    if (!pres) { document.body.classList.remove("clean", "peek"); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } };
  const stopStory = () => { closeSpot(); tocEl.hidden = true; clearTimeout(autoT); autoPaused = false; autobtn.hidden = true; if (typeof endPick === "function" && picking) endPick(); draftMarkers.forEach(m => m.remove()); draftMarkers = []; S = null; if (io) io.disconnect(); cancelAnimationFrame(anim); boat.remove(); cur = -1;
    if (map.getSource("wake")) { map.getSource("wake").setData(empty); map.getSource("plan").setData(empty); map.getSource("fleet").setData(empty); } };
  const card = (v, i) => `<div class="vcard" data-i="${i}">
    <button type="button" class="vopen"><img src="${coverOf(v, VOY.indexOf(v))}" alt="">
    <span class="in"><span class="kick">${[dates(v), nRejs(v.legs.length), nJacht(v.boatTot.length)].filter(Boolean).join(" · ")}</span><h2>${esc(vt(v))}</h2>${v.sub ? `<p>${esc(v.sub)}</p>` : ""}${stats(fmt(v.totNm), fmt(v.totH))}</span></button></div>`;
  const totals = Vs => ({nm: Vs.reduce((a, v) => a + v.totNm, 0), h: Vs.reduce((a, v) => a + v.totH, 0), legs: Vs.reduce((a, v) => a + v.legs.length, 0), boats: new Set(Vs.flatMap(v => v.boatTot.map(b => b.name))).size});
  const showHome = () => {
    mode = "home"; stopStory(); navMode("home"); homebtn.textContent = "← Strona główna"; homebtn.dataset.to = "";
    const t = totals(VOY), groups = seriesList();
    stepsEl.innerHTML = `<section class="step home"><div class="kick">${esc(TEXTS.title || "AKŻ AGH")}</div><h1>Rejsy morskie</h1>
      ${stats(fmt(t.nm), fmt(t.h), `<div>${t.legs}<small>${plural(t.legs, "rejs", "rejsy", "rejsów")}</small></div><div>${t.boats}<small>${plural(t.boats, "jacht", "jachty", "jachtów")}</small></div>`)}
      ${db ? "" : `<p class="hint2" id="dbnote">${SELF ? "Wczytuję wyprawy z serwera…" : "Pokazano wyprawy zapisane na stronie. Zaloguj się do Claude, aby zobaczyć też te dodane przez administratorów."}</p>`}
      <div class="series">${groups.map(g => g.Vs.length ? `<button type="button" class="stile" data-s="${g.key}"><img src="${coverOf(g.Vs[0], VOY.indexOf(g.Vs[0]))}" alt="">
        <span class="in"><span class="kick">${g.Vs.length} ${plural(g.Vs.length, "edycja", "edycje", "edycji")}</span><b>${esc(g.name)}</b>${gFull(g) ? `<span class="full">${esc(gFull(g))}</span>` : ""}
        <span class="sline">${fmt(totals(g.Vs).nm)} Mm · ${nRejs(totals(g.Vs).legs)}</span></span></button>`
        : `<div class="stile empty"><span class="in"><b>${esc(g.name)}</b>${gFull(g) ? `<span class="full">${esc(gFull(g))}</span>` : ""}<span class="sline">brak wypraw w archiwum</span></span></div>`).join("")}</div></section>`;
    setOthers(VOY); setPorts(portsOf(VOY), anchorsOf(VOY), false);
    map.fitBounds(EUROPE, {padding: 10, duration: 0});
    stepsEl.querySelectorAll(".stile[data-s]").forEach(b => { const g = groups.find(x => x.key === b.dataset.s);
      b.addEventListener("click", () => { location.hash = "edycja-" + g.key; });
      b.addEventListener("mouseenter", () => setOthers(VOY, g.Vs)); b.addEventListener("mouseleave", () => setOthers(VOY)); });
    scrollTo(0, 0);
  };
  const showSeries = g => {
    mode = "series"; stopStory(); navMode("series"); homebtn.textContent = "← Rejsy morskie"; homebtn.dataset.to = "rejsy";
    const t = totals(g.Vs);
    const sd = (TEXTS.series || {})[g.key] || {};
    stepsEl.innerHTML = `<section class="step home"><div class="kick">${esc(TEXTS.title || "AKŻ AGH")} · edycje</div><h1>${esc(g.name)}</h1>${gFull(g) ? `<p class="sub">${esc(gFull(g))}</p>` : ""}${sd.desc ? `<p class="desc">${esc(sd.desc)}</p>` : ""}
      ${editOn() ? `<div class="stools"><button type="button" class="tbtn ed" data-te="${g.key}">Edytuj opis edycji</button></div>` : ""}
      ${stats(fmt(t.nm), fmt(t.h), `<div>${t.legs}<small>${plural(t.legs, "rejs", "rejsy", "rejsów")}</small></div><div>${t.boats}<small>${plural(t.boats, "jacht", "jachty", "jachtów")}</small></div>`)}
      <div class="cards">${g.Vs.map(card).join("")}</div></section>`;
    setOthers(g.Vs); setPorts(portsOf(g.Vs), anchorsOf(g.Vs), false);
    const pts = g.Vs.flatMap(v => v.legs.flatMap(legPts)); if (pts.length) map.fitBounds(bounds(pts), {padding: innerWidth > 860 ? 60 : 24, maxZoom: 8, duration: reduce ? 0 : 900});
    stepsEl.querySelectorAll(".vcard").forEach(c => { const V = g.Vs[+c.dataset.i];
      c.querySelector(".vopen").addEventListener("click", () => { location.hash = V.id; });
      c.addEventListener("mouseenter", () => setOthers(g.Vs, V)); c.addEventListener("mouseleave", () => setOthers(g.Vs)); });
    scrollTo(0, 0);
  };
  const showStory = (Vs, present, startAt = 0) => {
    mode = present ? "present" : "archive"; stopStory(); curP = 0; navMode("story"); mapEl.classList.remove("nolabels"); bel.style.visibility = "";
    map.setLayoutProperty("plan", "visibility", "visible");
    const g = seriesList().find(x => x.key === seriesOf(Vs[0]));
    homebtn.textContent = present ? "Zakończ prezentację" : "← " + (g ? g.name : "Rejsy morskie"); homebtn.dataset.to = present || !g ? "rejsy" : "edycja-" + g.key;
    S = flatten(Vs); steps = build(S);
    stepsEl.innerHTML = steps.map(s => s.html).join(""); secs = [...stepsEl.querySelectorAll(".step")]; secs.forEach((el, i) => { if (steps[i].key) el.dataset.key = steps[i].key; });
    map.getSource("wake").setData(S.all.length > 1 ? {type: "Feature", geometry: {type: "LineString", coordinates: S.all}} : empty);
    map.getSource("plan").setData({type: "FeatureCollection", features: parts(S).map(c => ({type: "Feature", geometry: {type: "LineString", coordinates: c}}))});
    othersList = []; othersHi = null; map.getSource("others").setData(empty);   // inside a voyage only its own track is drawn
    setPorts(portsOf(Vs), anchorsOf(Vs)); if (S.all.length > 1) { boat.addTo(map); paint(0); } scrollTo(0, 0);
    if (pendingSlide) { const key = pendingSlide; pendingSlide = null; requestAnimationFrame(() => { const i = secs.findIndex(x => x.dataset.key === key);
      if (i >= 0) { go(i); secs[i].scrollIntoView({block: "start"}); secs[i].classList.add("flash"); setTimeout(() => secs[i] && secs[i].classList.remove("flash"), 2600); } }); }
    io = new IntersectionObserver(es => { if (lock) return; es.forEach(e => { if (e.isIntersecting) go(secs.indexOf(e.target)); }); }, {rootMargin: "-58% 0px -40% 0px"});
    secs.forEach(s => io.observe(s));
    if (startAt > 0 && secs[startAt]) { lock = true; clearTimeout(lockT); lockT = setTimeout(() => { lock = false; }, 400);
      secs[startAt].scrollIntoView({block: "start"}); instant = true; try { go(startAt); } finally { instant = false; } }
    else go(0);
  };
  homebtn.addEventListener("click", () => { location.hash = homebtn.dataset.to || ""; });
  // the visible back button: an arrow in the top-left corner that mirrors the (hidden) text button
  try { localStorage.removeItem("akz-author"); } catch (e) {}
  const backbtn = $("#backbtn");
  const syncBack = () => { backbtn.hidden = homebtn.hidden; const t = homebtn.textContent.replace(/^←\s*/, "");
    backbtn.setAttribute("aria-label", t ? "Wróć: " + t : "Wróć"); backbtn.title = t || "Wróć"; };
  new MutationObserver(syncBack).observe(homebtn, {attributes: true, childList: true, characterData: true, subtree: true}); syncBack();
  backbtn.addEventListener("click", () => homebtn.click());
  // resizable side panel (like an editor's file explorer); the width is remembered and used in presentations too
  const split = $("#split"), root = document.documentElement;
  const clampW = w => Math.max(300, Math.min(innerWidth - 320, w));
  const setPW = (w, store) => { if (w == null) root.style.removeProperty("--pwx"); else root.style.setProperty("--pwx", clampW(w) + "px");
    if (store) try { w == null ? localStorage.removeItem("akz-pw") : localStorage.setItem("akz-pw", String(clampW(w))); } catch (e) {}
    requestAnimationFrame(() => map.resize()); };
  try { const w = +localStorage.getItem("akz-pw"); if (w) setPW(w); } catch (e) {}
  let sd = false;
  split.addEventListener("pointerdown", e => { e.preventDefault(); sd = true; split.setPointerCapture(e.pointerId); split.classList.add("drag"); document.body.classList.add("resizing"); });
  split.addEventListener("pointermove", e => { if (sd) setPW(e.clientX); });
  const sEnd = e => { if (!sd) return; sd = false; split.classList.remove("drag"); document.body.classList.remove("resizing"); setPW(e.clientX, true); };
  split.addEventListener("pointerup", sEnd); split.addEventListener("pointercancel", sEnd);
  split.addEventListener("dblclick", () => setPW(null, true));
  split.addEventListener("keydown", e => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault();
    setPW($("#steps").getBoundingClientRect().width + (e.key === "ArrowRight" ? 40 : -40), true); });
  addEventListener("resize", () => { try { const w = +localStorage.getItem("akz-pw"); if (w) setPW(w); } catch (e) {} });

  // ---- side menu (☰): presentation and admin live here ----
  const drawer = $("#drawer"), menubtn = $("#menubtn"), menuAdmin = $("#m-admin");
  const setMenu = open => { drawer.hidden = !open; menubtn.setAttribute("aria-expanded", String(open)); if (open) drawer.querySelector("button:not([hidden])").focus(); };
  menubtn.addEventListener("click", () => setMenu(drawer.hidden));
  drawer.addEventListener("click", e => { if (e.target === drawer) setMenu(false); });
  drawer.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); setMenu(false); menubtn.focus(); } });
  $("#m-home").addEventListener("click", () => { setMenu(false); location.hash = ""; });
  $("#m-pres").addEventListener("click", () => { setMenu(false); openDlg(); });
  menuAdmin.addEventListener("click", () => { setMenu(false); location.hash = "admin"; });
  const setMenuOpen = setMenu;

  // ---- presentation picker ----
  const dlg = $("#presdlg");
  const closeDlg = () => { dlg.hidden = true; menubtn.focus(); };
  const openDlg = () => {
    const cur = mode === "archive" && S ? S.Vs.map(v => v.id) : [...picked];
    $("#pd-list").innerHTML = seriesList().filter(g => g.Vs.length).map(g => `<div class="pd-g"><span class="kick">${esc(g.name)}</span>${g.Vs.map(v => `<label class="pd-i"><input type="checkbox" value="${esc(v.id)}"${cur.includes(v.id) ? " checked" : ""}>
      <span class="sw" style="background:${colorOf(v)}"></span><span><b>${esc(vt(v))}</b><span class="hint2">${[dates(v), nRejs(v.legs.length), nJacht(v.boatTot.length), fmt(v.totNm) + " Mm"].filter(Boolean).join(" · ")}</span></span></label>`).join("")}</div>`).join("");
    dlgStep = 1; $("#pd-t").textContent = "Prezentacja"; $("#pd-lead").textContent = "Zaznacz wyprawy do pokazania. Pozostałe trasy znikną z mapy. Kolejność jak na liście."; $("#pd-x").textContent = "Anuluj";
    const go2 = $("#pd-go"), boxes = [...dlg.querySelectorAll("#pd-list input")];
    const sync = () => { const n = boxes.filter(b => b.checked).length; go2.disabled = !n; go2.textContent = n ? `Dalej (${n}) →` : "Dalej →"; };
    boxes.forEach(b => b.addEventListener("change", sync)); sync();
    dlg.hidden = false; (boxes[0] || go2).focus();
  };
  let dlgStep = 1, dlgIds = [];
  $("#pd-x").addEventListener("click", () => { if (dlgStep === 2) openDlgKeep(); else closeDlg(); });
  const openDlgKeep = () => { const keep = new Set(dlgIds); picked = keep; openDlg(); };
  dlg.addEventListener("click", e => { if (e.target === dlg) closeDlg(); });
  dlg.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); closeDlg(); } });
  $("#pd-go").addEventListener("click", () => {
    if (dlgStep === 1) {
      dlgIds = [...dlg.querySelectorAll("#pd-list input:checked")].map(b => b.value); if (!dlgIds.length) return;
      dlgStep = 2; $("#pd-t").textContent = "Ustawienia prezentacji"; $("#pd-lead").textContent = `${dlgIds.length} ${plural(dlgIds.length, "wyprawa", "wyprawy", "wypraw")}: ${dlgIds.map(id => vt(VOY.find(v => v.id === id))).join(", ")}`;
      $("#pd-list").innerHTML = `<div class="form one">
        <label>Tytuł slajdu startowego<input id="po-title" value="${esc(presOpts.title || "Co dziś pokażemy")}" maxlength="80"></label>
        <label class="radio"><input type="checkbox" id="po-auto"${presOpts.auto ? " checked" : ""}> Automatyczne przechodzenie slajdów</label>
        <label id="po-secw">Ile sekund na slajd (po dopłynięciu łódki)<input id="po-sec" type="number" min="2" max="120" step="1" value="${presOpts.sec}"></label>
        <label class="radio"><input type="checkbox" id="po-zoom"${presOpts.zoom !== false ? " checked" : ""}> Po dopłynięciu łódki powiększaj zdjęcia na cały ekran</label>
        <p class="hint2">W trakcie: <b>P</b> — pauza, <b>Esc</b> lub kliknięcie obok — schowaj powiększone zdjęcia, <b>H</b> — ukryj przyciski, <b>F</b> — pełny ekran, strzałki — ręcznie dalej/wstecz.</p></div>`;
      const sync2 = () => { $("#po-sec").disabled = !$("#po-auto").checked; $("#po-secw").classList.toggle("off", !$("#po-auto").checked); };
      $("#po-auto").addEventListener("change", sync2); sync2();
      $("#pd-go").disabled = false; $("#pd-go").textContent = "Rozpocznij prezentację"; $("#pd-x").textContent = "← Wstecz"; $("#po-title").focus();
      return;
    }
    const sec = Math.max(2, Math.min(120, Math.round(+$("#po-sec").value || 8)));
    presOpts = {title: $("#po-title").value.trim() || "Co dziś pokażemy", auto: $("#po-auto").checked, sec, zoom: $("#po-zoom").checked};
    try { sessionStorage.setItem("akz-pres", JSON.stringify(presOpts)); } catch (e) {}
    picked = new Set(dlgIds); dlg.hidden = true; dlgStep = 1;
    const h = "prezentacja--" + dlgIds.join("--");
    if (location.hash.slice(1) === h) routeTo(); else location.hash = h; });

  const routeTo = () => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h === "admin") { if (adminOn()) return showAdmin(); showLanding(); return openLogin(); }
    if (h.startsWith("prezentacja--") || h.startsWith("present--")) {
      const Vs = h.split("--").slice(1).map(id => VOY.find(v => v.id === id)).filter(Boolean);
      if (Vs.length) { picked = new Set(Vs.map(v => v.id)); return showStory(Vs, true); }
    }
    if (h.startsWith("edycja-")) { const g = seriesList().find(x => x.key === h.slice(7)); if (g && g.Vs.length) return showSeries(g); }
    if (h === "rejsy") return showHome();
    if (h === "wydarzenia") return showEvents();
    if (h.startsWith("wydarzenia-") && ETYPES.some(x => x.key === h.slice(11))) return showEtype(h.slice(11));
    if (h.startsWith("wydarzenie-")) { const id = h.slice(11), E = EVT.find(x => x.id === id) || (/^typ-/.test(id) ? ENT(id) : null); if (E) return showEvent(E); if (!evLoaded) return showEvents(); }
    if (h === "konkurs") return showContest();
    const V = VOY.find(v => v.id === h); V ? showStory([V], false) : showLanding();
  };
  stepsEl.addEventListener("click", e => {
    if (e.target.closest("[data-home]")) { location.hash = "rejsy"; return; }
    const b = e.target.closest(".board .bi"); if (!b) return;
    openLbFrom(b.closest(".board"), b);
  });
  const closeLb = () => lb.classList.remove("open");
  lb.addEventListener("click", e => { if (e.target !== lbi) closeLb(); });
  addEventListener("keydown", e => { if (e.key === "Escape") closeLb(); });
  addEventListener("hashchange", routeTo);

  // ================= ADMIN =================
  let worker = null, workerReady = null;
  const getWorker = () => {
    if (worker) return workerReady;
    worker = new Worker("router-worker.js");
    const polys = land.features.filter(f => f.properties.k === "land").flatMap(f => f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates);
    workerReady = new Promise(res => { const h = e => { if (e.data.type === "ready") { worker.removeEventListener("message", h); res(worker); } }; worker.addEventListener("message", h); });
    worker.postMessage({type: "land", polys});
    return workerReady;
  };
  const routeHops = async (hops, gpx, onProgress) => {
    const w = await getWorker(); const id = Math.random().toString(36).slice(2);
    return new Promise(res => { const h = e => { if (e.data.type === "progress") onProgress(e.data.done, e.data.total); if (e.data.type === "done" && e.data.id === id) { w.removeEventListener("message", h); res(e.data.routes); } };
      w.addEventListener("message", h); w.postMessage({type: "route", id, hops, gpx}); });
  };
  const parseGpx = async files => { const lines = [];
    for (const f of files) { const x = new DOMParser().parseFromString(await f.text(), "application/xml");
      for (const tag of [["rte", "rtept"], ["trkseg", "trkpt"]]) for (const r of x.getElementsByTagName(tag[0])) {
        const pts = [...r.getElementsByTagName(tag[1])].map(p => [+p.getAttribute("lon"), +p.getAttribute("lat")]).filter(p => isFinite(p[0]) && isFinite(p[1]));
        if (pts.length > 1) lines.push(pts); } }
    return lines; };
  const registry = () => { const R = new Map();
    for (const V of VOY.concat(SEED)) for (const [n, c] of Object.entries(V.ports)) { const a = (V.anchor || []).includes(n);
      if (!R.has(fold(n))) R.set(fold(n), {name: n, c, a}); if (!R.has("b:" + baseName(n))) R.set("b:" + baseName(n), {name: n, c, a}); }
    return R; };
  const resolve = (R, raw) => { const f = fold(raw), b = baseName(raw);
    return R.get(f) || (ALIAS[f] && R.get(fold(ALIAS[f]))) || R.get("b:" + b) || (ALIAS[b] && R.get(fold(ALIAS[b]))) || null; };
  const signature = legs => legs.map(l => l.stops.map(baseName).join(">")).join("|");

  const showAdmin = () => {
    mode = "admin"; stopStory(); navMode("admin"); homebtn.textContent = "← Strona główna"; homebtn.dataset.to = "";
    stepsEl.innerHTML = `<section class="step admin">
      <div class="kick">${esc(TEXTS.title || "AKŻ AGH")}</div><h1>Panel administratora</h1>
      <nav class="atabs" role="tablist" aria-label="Sekcje panelu">${ATABS.map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" data-t="${k}" aria-controls="pane-${k}">${l}<span class="tc" data-tc="${k}"></span></button>`).join("")}</nav>
      <div class="atab" id="pane-news" role="tabpanel" aria-labelledby="tab-news" data-tab="news"><div id="a-news" class="news" aria-live="polite"></div></div>
      <div class="atab" id="pane-voyages" role="tabpanel" aria-labelledby="tab-voyages" data-tab="voyages">
      <h2 class="sec">Dodaj rejsy</h2>
      ${db ? "" : `<p class="warn">Baza danych jest niedostępna — zapis nie zadziała.${SELF ? " Sprawdź, czy serwer działa." : " Otwórz stronę w Claude jako edytor."}</p>`}
      <form id="af" class="form" novalidate>
        <label class="f2">Wklej wiersze z arkusza
          <textarea id="a-log" rows="12" spellcheck="false" placeholder="21.02.2026	28.02.2026	WSEx	Alimos (Ateny) -> Poros -> ⚓︎ Perdika -> Alimos (Ateny)
21.02.2026	28.02.2026	WSEx	Alimos (Ateny) -> Poros -> Hydra -> Alimos (Ateny)
SUPER PUMA	52	222	8
KYVELI	49	209,4	7"></textarea>
          <span class="help">Najpierw wiersze tras: <b>początek, koniec, nazwa wyprawy, trasa</b>. Potem — w tej samej kolejności — wiersze jachtów: <b>jacht, godziny, mile, liczba osób</b>. Kolumny rozdziela tabulator (tak kopiuje się z Excela). Porty rozdziel „->”, „=>” lub przecinkami; ⚓︎ oznacza kotwicowisko. Wiersze z tą samą nazwą wyprawy i nakładającymi się datami to jeden rejs kilku jachtów. Jeśli wyprawa o tej nazwie już istnieje, rejsy i jachty zostaną do niej dopisane.</span></label>
        <label class="f2">Ślad z plotera (GPX) <span class="opt">(opcjonalnie, można kilka plików)</span><input id="a-gpx" type="file" accept=".gpx,application/gpx+xml" multiple></label>
        <div class="f2 row"><button type="submit" class="btn">Sprawdź dane</button><span class="hint2" id="a-status" role="status"></span></div>
      </form>
      <div id="a-prev"></div>
      <h2 class="sec">Wyprawy w archiwum</h2>
      <div id="a-list"></div></div>
      <div class="atab" id="pane-photos" role="tabpanel" aria-labelledby="tab-photos" data-tab="photos">
      <p class="hint2">${SELF ? "Każdy odwiedzający" : "Każdy z dostępem „Współtwórca”"} może dodać zdjęcia przy rejsie lub wydarzeniu. Tu są te, których jeszcze nie wybrano ani nie odrzucono, pogrupowane według miejsca — kliknij grupę, aby ją rozwinąć.</p>
      <div class="row"><input type="search" id="a-qf" placeholder="Szukaj rejsu lub wydarzenia…" aria-label="Szukaj rejsu lub wydarzenia"></div>
      <div id="a-q"></div>
      <p class="row"><label class="btn ghost sm filebtn">Wczytaj paczkę zdjęć (.json)<input type="file" accept=".json,application/json" hidden id="a-pack"></label><span class="hint2" id="a-pack-s" role="status"></span></p></div>
      <div class="atab" id="pane-contest" role="tabpanel" aria-labelledby="tab-contest" data-tab="contest"><div id="a-contest"></div></div>
      <div class="atab" id="pane-bin" role="tabpanel" aria-labelledby="tab-bin" data-tab="bin">
      <p class="hint2">Zdjęcia usunięte ze slajdów i galerii (przez administratorów albo odwiedzających w trybie otwartym) i odrzucone zgłoszenia. Można je przywrócić${SELF ? " albo usunąć na zawsze" : ""}.</p>
      <div id="a-bin"></div></div>
      <div class="atab" id="pane-events" role="tabpanel" aria-labelledby="tab-events" data-tab="events"><div id="a-events"></div></div>
      <div class="atab" id="pane-settings" role="tabpanel" aria-labelledby="tab-settings" data-tab="settings">
      <h2 class="sec">Konta administratorów</h2>
      <div id="a-acc"></div>
      ${SELF ? `<h2 class="sec">Tryb otwarty</h2><p class="hint2" id="op-s" role="status"></p>
      <div class="row"><button type="button" class="btn ghost sm" data-op="24">Włącz na 24 h</button><button type="button" class="btn ghost sm" data-op="72">Na 3 dni</button>
      <button type="button" class="btn ghost sm" data-op="168">Na tydzień</button><button type="button" class="btn ghost sm" data-op="0">Wyłącz</button></div>
      <h2 class="sec">Miejsce na serwerze</h2><p class="hint2" id="disk" role="status">Sprawdzam…</p>
      <h2 class="sec">Kopia zapasowa</h2>
      <p class="hint2">Wszystko — wyprawy, układy slajdów, kadry, autorzy i zdjęcia — jest zapisane na serwerze. Pobierz kopię co jakiś czas i trzymaj ją w innym miejscu.</p>
      <div class="row"><a class="btn ghost sm" href="/api/export" download>Pobierz kopię (.tar)</a>
      <label class="btn ghost sm filebtn">Wczytaj kopię z pliku…<input type="file" id="bk-in" accept=".tar,.json,application/x-tar,application/json" hidden></label></div>
      <label class="f2">Albo wklej dane skopiowane z wersji strony w Claude<textarea id="bk-paste" rows="3" spellcheck="false" placeholder="Ctrl+V"></textarea></label>
      <div class="row"><button type="button" class="btn ghost sm" id="bk-go">Wczytaj wklejone dane</button></div>
      <p class="hint2" id="bk-s" role="status">Wczytanie kopii dodaje jej zawartość: wyprawy i ustawienia o tych samych nazwach zostaną zastąpione, reszta zostaje. Konta administratorów się nie zmieniają.</p>`
      : `<h2 class="sec">Przeniesienie na własny serwer</h2>
      <p class="hint2">Kopiuje wszystko — wyprawy, układy slajdów, kadry, autorów, zgłoszenia i zdjęcia — do schowka. Na własnym serwerze wklej to w panelu administratora, w sekcji „Kopia zapasowa”.</p>
      <div class="row"><button type="button" class="btn ghost sm" id="mv-prep">Przygotuj dane</button><button type="button" class="btn sm" id="mv-copy" hidden>Kopiuj do schowka</button></div>
      <p class="hint2" id="mv-s" role="status"></p>`}
    </div></section>`;
    stepsEl.querySelectorAll(".atabs [data-t]").forEach(b => b.addEventListener("click", () => setTab(b.dataset.t)));
    stepsEl.querySelector(".atabs").addEventListener("keydown", e => { const bs = [...stepsEl.querySelectorAll(".atabs [data-t]")], i = bs.indexOf(document.activeElement);
      if (i < 0 || !["ArrowLeft", "ArrowRight"].includes(e.key)) return; const n = bs[(i + (e.key === "ArrowRight" ? 1 : -1) + bs.length) % bs.length]; n.focus(); setTab(n.dataset.t); });
    let t0 = "news"; try { t0 = sessionStorage.getItem("akz-atab") || (newCount() ? "news" : "photos"); } catch (e) {} setTab(t0);
    $("#a-qf").addEventListener("input", renderQueue);
    renderOpen();
    document.querySelectorAll("[data-op]").forEach(b => b.addEventListener("click", async () => { const h = +b.dataset.op;
      try { await db.doc("site/open").set({until: h ? new Date(Date.now() + h * 3600e3).toISOString() : null, by: adminLogin || null}); OPEN_UNTIL = h ? new Date(Date.now() + h * 3600e3).toISOString() : null; renderOpen(); }
      catch (e) { $("#op-s").textContent = "Nie udało się zmienić — spróbuj ponownie."; } }));
    const bkLine = (b, name) => !b ? "" : !b.enabled ? `<br>${name}: wyłączona.` : `<br>${name} (${esc(b.target || b.repo || "")}): ${nZdj(b.photos)}` +
      (b.queued ? `, ${b.queued} w kolejce` : ", wszystkie wysłane") + (b.lastError ? ` · <b class="warn">ostatnia próba nieudana: ${esc(b.lastError)}</b>` : b.lastOk ? ` · ostatnio ${new Date(b.lastOk).toLocaleString("pl")}` : "") +
      (b.lastDaily ? ` · kopia danych z ${b.lastDaily}` : "");
    if (SELF) window.claude.me().then(m => { const d = m.disk, el = $("#disk"); if (!d || !el) return;
      const gb = b => (b / 1073741824).toLocaleString("pl", {maximumFractionDigits: 1}) + " GB", mb = b => Math.round(b / 1048576) + " MB";
      const low = d.free < d.reserve + 1073741824;
      el.innerHTML = `Wolne ${gb(d.free)} z ${gb(d.total)} · zdjęcia zajmują ${mb(d.photos)}.` +
        bkLine(m.backup && m.backup.s3, "Kopia w chmurze (bucket)") + bkLine(m.backup && m.backup.github, "Kopia na GitHubie") +
        (!(m.backup && ((m.backup.s3 || {}).enabled || (m.backup.github || {}).enabled)) ? ` <b class="warn">Żadna kopia poza serwerem nie jest włączona — zdjęcia są tylko na tym dysku.</b>` : "") +
        (low ? ` <b class="warn">Zostało mało miejsca — poniżej ${mb(d.reserve)} serwer przestanie przyjmować zdjęcia i zmiany. Zwolnij miejsce na dysku albo go powiększ.</b>` : "");
    }).catch(() => {});
    const bkSend = async (body, type) => { const st = $("#bk-s"); st.textContent = "Wczytuję kopię…";
      try { const r = await fetch("/api/import", {method: "POST", credentials: "same-origin", headers: {"X-AKZ": "1", "Content-Type": type}, body});
        if (!r.ok) throw new Error(); const j = await r.json(); st.textContent = `Wczytano: ${j.docs} ${plural(j.docs, "wpis", "wpisy", "wpisów")}, ${j.blobs} ${plural(j.blobs, "zdjęcie", "zdjęcia", "zdjęć")}.`; }
      catch (e) { st.textContent = "Nie udało się wczytać kopii — sprawdź, czy to cały skopiowany tekst albo plik kopii."; } };
    const bk = $("#bk-in"); if (bk) bk.addEventListener("change", async () => { const f = bk.files[0]; if (!f) return;
      await bkSend(f, /\.json$/i.test(f.name) ? "application/json" : "application/x-tar"); bk.value = ""; });
    const bkg = $("#bk-go"); if (bkg) bkg.addEventListener("click", async () => { const t = $("#bk-paste").value.trim(); if (!t) { $("#bk-s").textContent = "Najpierw wklej dane."; return; }
      await bkSend(t, "application/json"); $("#bk-paste").value = ""; });
    const mvp = $("#mv-prep"); if (mvp) { let payload = "";
      mvp.addEventListener("click", async () => { const st = $("#mv-s"); mvp.disabled = true; $("#mv-copy").hidden = true; st.textContent = "Zbieram dane…";
        try { payload = await buildBackup(n => { st.textContent = `Pobieram zdjęcia… ${n}`; });
          st.textContent = `Gotowe: ${(payload.length / 1048576).toFixed(1).replace(".", ",")} MB. Kliknij „Kopiuj do schowka”.`; $("#mv-copy").hidden = false; }
        catch (e) { st.textContent = "Nie udało się zebrać danych."; } mvp.disabled = false; });
      $("#mv-copy").addEventListener("click", async () => { const st = $("#mv-s");
        try { await navigator.clipboard.writeText(payload); st.textContent = "Skopiowano. Teraz wklej to na własnym serwerze: menu → Panel administratora → Kopia zapasowa."; }
        catch (e) { st.textContent = "Przeglądarka nie pozwoliła skopiować — spróbuj ponownie."; } }); }
    setOthers(VOY); setPorts([], []);
    $("#af").addEventListener("submit", e => { e.preventDefault(); preview(); });
    const pk = $("#a-pack"); if (pk) pk.addEventListener("change", async () => { const f = pk.files[0]; pk.value = ""; if (!f) return; const out = $("#a-pack-s");
      try { await importPack(f, t => { out.textContent = t; }); } catch (e) { out.textContent = e.status === 507 ? "Na serwerze skończyło się miejsce — przerwano." : "Nie udało się wczytać paczki — spróbuj ponownie (już wysłane zdjęcia się nie zdublują)."; } });
    renderList(); renderQueue(); renderBin(); renderAccounts(); renderNews(); renderEvents(); renderContestAdmin(); syncTabs(); scrollTo(0, 0);
    if (pendingNewType) { const k = pendingNewType; pendingNewType = null; openEventEditor(null, k); }
  };
  const ATABS = [["news", "Aktywność"], ["photos", "Zdjęcia"], ["contest", "Konkurs"], ["bin", "Kosz"], ["voyages", "Rejsy"], ["events", "Wydarzenia"], ["settings", "Ustawienia"]];
  const setTab = k => { if (!ATABS.some(t => t[0] === k)) k = "news";
    stepsEl.querySelectorAll(".atab").forEach(p => { p.hidden = p.dataset.tab !== k; });
    stepsEl.querySelectorAll(".atabs [data-t]").forEach(b => { const on = b.dataset.t === k; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    try { sessionStorage.setItem("akz-atab", k); } catch (e) {} };
  // counts on the tabs: new activity, photos waiting, contest entries, photos in the bin
  const syncTabs = () => { if (mode !== "admin") return; const set = (k, n, hot) => { const el = stepsEl.querySelector(`[data-tc="${k}"]`); if (el) { el.textContent = n ? n : ""; el.classList.toggle("hot", !!hot && !!n); } };
    set("news", newCount(), true); set("photos", [...VOY, ...allEv()].reduce((n, V) => n + pendingFor(V).length, 0), true); set("contest", contestEntries().length);
    set("bin", binItems().length); set("events", EVT.length); };
  const openSlide = (vid, key) => { if (EVT.some(x => x.id === vid) || /^typ-/.test(vid)) { location.hash = "wydarzenie-" + vid; return; } location.hash = vid;
    setTimeout(() => { const V = VOY.find(v => v.id === vid), i = steps.findIndex(x => x.key === key); if (!V || i < 0) return;
      secs[i].scrollIntoView({block: "start"}); cur = -1; go(i); openBoard(V, key); }, 400); };
  const openGroups = new Set();
  const renderQueue = () => { const el = $("#a-q"); if (!el) return;
    const f = fold(($("#a-qf") || {}).value || "").trim();
    const all = [...VOY, ...allEv()].map(V => ({V, items: pendingFor(V)})).filter(g => g.items.length).sort((a, b) => b.items.length - a.items.length);
    const groups = all.filter(g => !f || fold(vt(g.V)).includes(f)), total = all.reduce((n, g) => n + g.items.length, 0);
    const thumb = (V, s2, key) => `<figure class="qt" title="${esc([s2.caption, s2.author && "fot. " + s2.author, fmtWhen(s2.ts)].filter(Boolean).join(" · "))}"><img src="/_blob/${esc(s2.id)}" alt="" loading="lazy">${s2.contest ? `<i class="ctag">konkurs</i>` : ""}
      <figcaption>${s2.author ? "fot. " + esc(s2.author) : "bez autora"}</figcaption>
      <div class="qa"><button type="button" class="link" data-os="${esc(V.id)}|${esc(key)}">${V.isEvent ? "do galerii" : "otwórz slajd"}</button><button type="button" class="link" data-qr="${esc(s2.id)}">odrzuć</button></div></figure>`;
    el.innerHTML = !all.length ? `<p class="hint2">${SUBS.length ? "Wszystkie zgłoszone zdjęcia zostały już przejrzane." : "Na razie nikt nie dodał zdjęć."}</p>`
      : `<p class="qsum"><b>${nZdj(total)}</b> czeka na wybór w ${all.length} ${plural(all.length, "miejscu", "miejscach", "miejscach")}.${f && !groups.length ? " Nic nie pasuje do wyszukiwania." : ""}</p>` +
      groups.map(({V, items}) => { const byKey = {}; items.forEach(x => (byKey[x.key] = byKey[x.key] || []).push(x)); const nc = items.filter(x => x.contest).length;
        return `<details class="agroup" data-g="${esc(V.id)}"${openGroups.has(V.id) ? " open" : ""}><summary>
          <span class="sthumbs">${items.slice(0, 3).map(x => `<img src="/_blob/${esc(x.id)}" alt="" loading="lazy">`).join("")}</span>
          <span class="gname"><b>${esc(V.general ? etName(V.type) + " · inne zdjęcia" : vt(V))}</b><small>${V.isEvent ? esc(etName(V.type)) + " · wydarzenie" : "rejs morski"}${nc ? ` · ${nc} w konkursie` : ""}</small></span><span class="cnt">${items.length}</span></summary>
          <div class="qbody"><div class="row"><button type="button" class="btn sm" data-os="${esc(V.id)}|${esc(items[0].key)}">${V.isEvent ? "Otwórz galerię i dodaj zdjęcia" : "Otwórz wyprawę"}</button>
            <button type="button" class="link danger" data-qrall="${esc(V.id)}">odrzuć wszystkie (${items.length})</button></div>
            ${Object.entries(byKey).map(([key, its]) => `${V.isEvent ? "" : `<div class="qkl">${esc(keyLabel(V, key))} · ${its.length}</div>`}<div class="qgrid">${its.map(x => thumb(V, x, key)).join("")}</div>`).join("")}</div></details>`; }).join("");
    el.querySelectorAll("details.agroup").forEach(d => d.addEventListener("toggle", () => { if (d.open) openGroups.add(d.dataset.g); else openGroups.delete(d.dataset.g); }));
    el.querySelectorAll("[data-os]").forEach(b => b.addEventListener("click", () => { const [vid, key] = b.dataset.os.split("|"); openSlide(vid, key); }));
    el.querySelectorAll("[data-qr]").forEach(b => b.addEventListener("click", async () => { REJECTED = [...REJECTED, b.dataset.qr]; try { await db.doc("review/state").set({rejected: REJECTED}); } catch (e) {} renderQueue(); renderBin(); }));
    el.querySelectorAll("[data-qrall]").forEach(b => { let arm = false; b.addEventListener("click", async () => { const g = all.find(x => x.V.id === b.dataset.qrall); if (!g) return;
      if (!arm) { arm = true; b.textContent = "na pewno? kliknij jeszcze raz"; setTimeout(() => { arm = false; if (b.isConnected) b.textContent = `odrzuć wszystkie (${g.items.length})`; }, 5000); return; }
      REJECTED = [...new Set([...REJECTED, ...g.items.map(x => x.id)])]; try { await db.doc("review/state").set({rejected: REJECTED}); } catch (e) {} renderQueue(); renderBin(); }); });
    syncTabs();
  };
  // ---- photo pack: one .json file with photos and where they go (made e.g. from a WhatsApp export); every photo
  // is uploaded and laid out on its slide's board, after the photos already there ----
  const b64toBlob = (b64, type) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Blob([u], {type}); };
  const importPack = async (file, st) => {
    let P; try { P = JSON.parse(await file.text()); } catch (e) { st("To nie jest paczka zdjęć (plik JSON)."); return; }
    if (!P || P.kind !== "akz-photos" || !Array.isArray(P.items)) { st("To nie jest paczka zdjęć."); return; }
    const V = ENT(P.v); if (!V) { st("Nie ma wyprawy ani wydarzenia „" + P.v + "”."); return; }
    const keys = new Set(slideKeys(V)), bad = P.items.filter(x => !keys.has(x.key)); if (bad.length) { st("Nieznane slajdy w paczce: " + [...new Set(bad.map(x => x.key))].join(", ")); return; }
    const byKey = {}; P.items.forEach(x => (byKey[x.key] = byKey[x.key] || []).push(x));
    let done = 0;
    for (const [key, list] of Object.entries(byKey)) {
      const id = boardId(V, key), cur = boardOf(V, key), items = cur ? cur.items.map(x => ({...x})) : [], have = new Set(items.map(x => x.id));
      // the new photos in a grid below/over the existing ones: cols × rows cells, each photo fitted in its cell
      const n = list.length, cols = n <= 1 ? 1 : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), A = 1.25, g = 0.02, cw = (1 - g * (cols - 1)) / cols, ch = (1 - g * (rows - 1)) / rows;
      let z = Math.max(0, ...items.map(x => x.z || 0));
      for (let k = 0; k < n; k++) { const x = list[k];
        st(`Wysyłam ${done + 1} z ${P.items.length} (${keyLabel(V, key)})…`);
        // loading the same pack again (e.g. after an error) does not add photos that are already there
        if (x.sha && items.some(y => y.pk === String(x.sha).slice(0, 16))) { done++; continue; }
        if (String(x.data || "").length * 0.75 > 50 * 1048576) { done++; continue; }   // over the 50 MB per photo limit
        const r = await assets.upload(b64toBlob(x.data, x.type || "image/jpeg")); done++;
        if (have.has(r.id)) continue; have.add(r.id);
        const ar = x.ar || 0.75; let w = cw, h = w * ar / A; if (h > ch) { h = ch; w = h * A / ar; }
        const cx = (k % cols) * (cw + g), cy = Math.floor(k / cols) * (ch + g);
        // a pack may carry its own layout (fractions of the board); otherwise a simple grid
        const L = ["x", "y", "w", "h"].every(q => typeof x[q] === "number" && isFinite(x[q])) ? {x: x.x, y: x.y, w: x.w, h: x.h} : {x: cx + (cw - w) / 2, y: cy + (ch - h) / 2, w, h};
        items.push(fitItem({id: r.id, t: new Date().toISOString(), ...L, ar: +ar.toFixed(4), z: ++z, ...(x.author ? {author: x.author} : {}), ...(x.sha ? {pk: String(x.sha).slice(0, 16)} : {}), by: uid || undefined})); }
      await db.doc("canvas/" + id).set({v: 2, h: 1, items, updated: new Date().toISOString(), by: uid || null}); CANVAS[id] = {v: 2, h: 1, items}; }
    st(`Gotowe: ${done} ${plural(done, "zdjęcie", "zdjęcia", "zdjęć")} na ${Object.keys(byKey).length} ${plural(Object.keys(byKey).length, "slajdzie", "slajdach", "slajdach")} wyprawy ${vt(V)}.`);
    renderNews(); };
  // ---- the bin: photos taken off slides, and rejected submissions ----
  const fmtWhen = t => t ? new Date(t).toLocaleString("pl", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}) : "";
  const onSomeBoard = id => Object.values(CANVAS).some(b => (b.items || []).some(it => it.id === id));
  const binItems = () => { const out = BIN.filter(b => !onSomeBoard(b.id)).map(b => { const [vid, key] = keyOfBoard(b.from || ""); const V = ENT(vid);
      return {id: b.id, kind: "bin", V, key, t: b.t, where: V ? vt(V) + " · " + keyLabel(V, key) : "wyprawa już nie istnieje", note: "usunięte" + (b.by ? " · " + b.by : ""), author: b.author}; });
    const seen = new Set(out.map(x => x.id));
    for (const id of REJECTED) { if (seen.has(id) || onSomeBoard(id)) continue; const sub = SUBS.find(x => x.id === id); if (!sub) continue; seen.add(id);
      const V = ENT(sub.v); out.push({id, kind: "rej", V, key: sub.key, t: sub.ts, where: V ? vt(V) + " · " + keyLabel(V, sub.key) : "wyprawa już nie istnieje", note: "odrzucone zgłoszenie", author: sub.author}); }
    return out.sort((a, b) => String(b.t || "").localeCompare(String(a.t || ""))); };
  const renderBin = () => { const el = $("#a-bin"); if (!el) return; const items = binItems();
    const bg = {}; items.forEach(x => { const k = x.V ? x.V.id : "—"; (bg[k] = bg[k] || {V: x.V, items: []}).items.push(x); });
    el.innerHTML = items.length ? `<p class="hint2" id="bin-s" role="status"></p>` + Object.entries(bg).map(([k, g]) => `<details class="agroup"><summary>
        <span class="sthumbs">${g.items.slice(0, 3).map(x => `<img src="/_blob/${esc(x.id)}" alt="" loading="lazy">`).join("")}</span>
        <span class="gname"><b>${g.V ? esc(vt(g.V)) : "Usunięte wyprawy i wydarzenia"}</b><small>${g.V ? (g.V.isEvent ? "wydarzenie" : "rejs morski") : ""}</small></span><span class="cnt">${g.items.length}</span></summary>
      <div class="qgrid">${g.items.map(x => `<figure class="qt" title="${esc([x.where, x.author && "fot. " + x.author, x.note, fmtWhen(x.t)].filter(Boolean).join(" · "))}"><img src="/_blob/${esc(x.id)}" alt="" loading="lazy">
      <figcaption>${esc(x.note)}${x.t ? " · " + fmtWhen(x.t) : ""}</figcaption>
      <div class="qa">${x.V ? `<button type="button" class="link" data-br="${esc(x.id)}">przywróć</button>` : ""}${SELF ? `<button type="button" class="link danger" data-bd="${esc(x.id)}">usuń na zawsze</button>` : ""}</div></figure>`).join("")}</div></details>`).join("")
      : `<p class="hint2">Kosz jest pusty.</p>`;
    syncTabs();
    const st = () => $("#bin-s");
    el.querySelectorAll("[data-br]").forEach(b => b.addEventListener("click", async () => { const x = items.find(y => y.id === b.dataset.br); if (!x) return; b.disabled = true;
      try {
        if (x.kind === "rej") { REJECTED = REJECTED.filter(id => id !== x.id); await db.doc("review/state").set({rejected: REJECTED}); renderQueue(); st().textContent = "Wróciło do zdjęć czekających na wybór."; }
        else { const id = boardId(x.V, x.key), T = boardOf(x.V, x.key) || {v: 2, items: []}, n = T.items.length;
          const it = fitItem({id: x.id, t: new Date().toISOString(), x: 0.04 + (n % 6) * 0.08, y: 0.04 + (n % 6) * 0.06, w: 0.4, h: 0.4, ar: 0.6667, z: Math.max(0, ...T.items.map(y => y.z || 0)) + 1,
            ...(x.author ? {author: x.author} : {})});
          const items2 = [...T.items, it]; await db.doc("canvas/" + id).set({v: 2, h: 1, items: items2, updated: new Date().toISOString(), by: uid || null});
          CANVAS[id] = {v: 2, h: 1, items: items2}; BIN = BIN.filter(y => y.id !== x.id); st().textContent = "Przywrócono: " + x.where; }
        renderBin(); renderNews();
      } catch (e) { b.disabled = false; st().textContent = "Nie udało się przywrócić — spróbuj ponownie."; } }));
    el.querySelectorAll("[data-bd]").forEach(b => { let arm = false; b.addEventListener("click", async () => {
      if (!arm) { arm = true; b.textContent = "na pewno? nie da się cofnąć"; setTimeout(() => { arm = false; if (b.isConnected) b.textContent = "usuń na zawsze"; }, 5000); return; }
      b.disabled = true;
      try { const r = await fetch("/api/blob?id=" + encodeURIComponent(b.dataset.bd), {method: "DELETE", credentials: "same-origin", headers: {"X-AKZ": "1"}});
        if (r.status === 409) throw Object.assign(new Error(), {inUse: true}); if (!r.ok) throw new Error();
        BIN = BIN.filter(y => y.id !== b.dataset.bd); REJECTED = REJECTED.filter(id => id !== b.dataset.bd); renderBin(); }
      catch (e) { b.disabled = false; st().textContent = e.inUse ? "To zdjęcie jest znów na którymś slajdzie — nie usunięto." : "Nie udało się usunąć — spróbuj ponownie."; } }); });
  };
  const renderAccounts = async () => { const el = $("#a-acc"); if (!el || !db) return;
    let acc = []; try { const sn = await db.doc("config/admins").get(); acc = sn.exists ? sn.data().accounts || [] : []; } catch (e) {}
    el.innerHTML = `<ul class="ylist">${acc.map((a, i) => `<li>${esc(a.login)}${a.login === adminLogin ? " (ty)" : ""} ${acc.length > 1 ? `<button type="button" class="link" data-ra="${i}">usuń</button>` : ""}</li>`).join("")}</ul>
      <form id="acc-f" class="form" novalidate><label>Nowy login<input id="acc-u" autocomplete="off"></label><label>Hasło (min. 8 znaków)<input id="acc-p" type="password" autocomplete="new-password"></label>
      <div class="f2 row"><button type="submit" class="btn sm">Dodaj konto</button><span class="hint2" id="acc-s" role="status"></span></div></form>
      ${SELF ? "" : `<p class="hint2">Logować się mogą tylko osoby, którym udostępniono stronę w Claude z dostępem „Edytor”.</p>`}`;
    el.querySelectorAll("[data-ra]").forEach(b => { let arm = false; b.addEventListener("click", async () => { if (!arm) { arm = true; b.textContent = "na pewno?"; return; }
      acc.splice(+b.dataset.ra, 1); await db.doc("config/admins").set({accounts: acc}); renderAccounts(); }); });
    $("#acc-f").addEventListener("submit", async e => { e.preventDefault(); const u = $("#acc-u").value.trim(), p = $("#acc-p").value, st = $("#acc-s");
      if (!u || p.length < 8) { st.textContent = "Podaj login i hasło (min. 8 znaków)."; return; }
      if (acc.some(a => a.login.toLowerCase() === u.toLowerCase())) { st.textContent = "Taki login już istnieje."; return; }
      const salt = newSalt(); acc.push({login: u, salt, hash: await hashPw(p, salt), iter: 150000});
      try { await db.doc("config/admins").set({accounts: acc}); renderAccounts(); } catch (err) { st.textContent = "Nie udało się zapisać."; } });
  };

  // ---- preview of pasted sheet rows ----
  let draft = null;
  const sameDates = (a, b) => a.start && b.start && a.start < b.end && b.start < a.end;
  const preview = async () => {
    const status = $("#a-status"), box = $("#a-prev");
    const P0 = parseSheet($("#a-log").value);
    if (P0.errors.length || !P0.rows.length) { box.innerHTML = `<div class="warn"><b>Do poprawy:</b><ul>${(P0.errors.length ? P0.errors : ["Brak kompletnych wierszy (trasa + jacht z godzinami i milami)."]).map(e => `<li>${esc(e)}</li>`).join("")}</ul></div>`; status.textContent = ""; return; }
    const R = registry(), unknown = new Map();
    for (const r of P0.rows) {
      r.st = r.stops.map(s => { const hit = resolve(R, s.raw); const name = hit ? hit.name : s.raw.replace(/\s*\(.*?\)\s*/g, " ").trim() || s.raw;
        if (!hit && !unknown.has(name)) unknown.set(name, {name, raw: s.raw, anchor: s.anchor, c: null, cands: []});
        if (!hit && s.anchor) unknown.get(name).anchor = true;
        return {name, c: hit ? hit.c : null, a: s.anchor || !!(hit && hit.a)}; });
      r.names = r.st.map(s => s.name);
    }
    const gpx = await parseGpx($("#a-gpx").files);
    if (unknown.size) { status.textContent = "Szukam miejsc w bazie portów…";
      try { await loadGaz(); } catch (e) { status.textContent = e.message; }
      const known = P0.rows.flatMap(r => r.st.filter(s => s.c).map(s => s.c));
      const near = known.length ? [known.reduce((a, c) => a + c[0], 0) / known.length, known.reduce((a, c) => a + c[1], 0) / known.length] : null;
      for (const u of unknown.values()) { u.cands = GZ ? findPlace(u, near) : []; if (u.cands.length) { u.pick = 0; u.c = [u.cands[0][2], u.cands[0][1]]; u.how = "gaz"; } } }
    const groups = groupRows(P0.rows);
    for (const G of groups) {
      G.target = VOY.find(v => fold(v.title) === fold(G.title)) || null;
      for (const L of G.legs) { const sig = L.rows[0].names.join(">");
        L.match = G.target ? G.target.legs.findIndex(x => (L.start && x.start) ? sameDates(L, x) : (!L.start && !x.start && x.routes.some(R2 => R2.stops.join(">") === sig))) : -1; }
    }
    draft = {groups, unknown, gpx, legs: P0.rows.map(r => ({stops: r.st})), bad: P0.rows.filter(r => !r.ok)};
    renderPreview(); status.textContent = P0.skipped.length ? `Pominięto ${P0.skipped.length} ${plural(P0.skipped.length, "wiersz", "wiersze", "wierszy")}, których nie rozpoznano.` : "";
  };
  const renderPreview = (fit = true) => {
    const d = draft, box = $("#a-prev"); const unk = [...d.unknown.values()];
    box.innerHTML = `<div class="card2">
      ${d.groups.map(G => `<div class="pv"><h2>${esc(G.title)}</h2><span class="kick">Edycja: ${esc((seriesList().find(x => x.key === seriesOf(G.target || {title: G.title})) || {name: "Inne rejsy"}).name)}</span>
        <p class="hint2">${G.target ? `Wyprawa już istnieje — ${G.legs.filter(L => L.match >= 0).length ? "jachty zostaną dopisane do istniejących rejsów, " : ""}nowe rejsy zostaną dodane.` : "Nowa wyprawa."}</p>
        ${table(["Rejs", "Jachty (h · Mm · osoby)"], G.legs.map((L, i) => [`${i + 1}. ${route(L.rows[0].names)}<small class="d">${L.start ? dates(L) : "brak poprawnych dat"}${L.match >= 0 ? ` · dopisze do rejsu ${L.match + 1}` : G.target ? " · nowy rejs" : ""}</small>${[...new Set(L.rows.map(r => r.names.join(">")))].length > 1 ? `<small class="d">${[...new Set(L.rows.map(r => r.names.join(">")))].length} warianty trasy</small>` : ""}`,
          L.rows.map(r => `${esc(r.boat.name)} <span class="hint2">${fmt(r.boat.h)} · ${fmt(r.boat.nm)} · ${r.boat.crew == null ? "—" : r.boat.crew}</span>`).join("<br>")]))}</div>`).join("")}
      ${d.bad.length ? `<div class="match"><b>Błędne daty (${d.bad.length})</b>${d.bad.map(r => `<p>${esc(r.voy)}: ${esc(r.rawDates)} — ${esc(route(r.names))}, ${esc(r.boat.name)} → ${r.joined ? "dołączono do sąsiedniego rejsu z tą samą trasą" : "zapisany bez dat"}</p>`).join("")}</div>` : ""}
      ${d.groups.some(G => G.legs.some(L => L.rows.some(r => r.boat.crew == null))) ? `<p class="hint2">Część jachtów nie ma liczby osób (4. kolumna) — można ją uzupełnić później w „Szczegółach”.</p>` : ""}
      ${d.gpx.length ? `<p class="hint2">GPX: ${d.gpx.length} ${plural(d.gpx.length, "trasa", "trasy", "tras")} z plotera — ślad pójdzie po nich.</p>` : ""}
      ${unk.length ? `<div class="unk"><h3>Nowe miejsca (${unk.length})</h3>
        <p class="hint2">Dopasowano je do bazy ok. 28 000 portów i nadmorskich miejscowości. Jeśli miejsca nie ma (np. kotwicowisko) albo dopasowanie jest złe — kliknij „Postaw na mapie” i wskaż je kliknięciem. Każdą czerwoną pinezkę można przeciągnąć.</p>
        <ul class="plist">${unk.map((u, i) => `<li><div class="pl-h"><b>${esc(u.name)}</b><span class="${u.c ? "ok" : "no"}">${u.c ? (u.how === "map" ? "postawiono na mapie" : u.how === "drag" ? "przesunięto ręcznie" : "znaleziono") : "brak — wskaż na mapie"}</span></div>
          <div class="row">${u.cands.length ? `<select data-cand="${i}" aria-label="Dopasowanie dla ${esc(u.name)}">${u.cands.map((c, j) => `<option value="${j}"${u.pick === j ? " selected" : ""}>${esc(c[0])} — ${esc(ccName(c[3]))}${c[4] ? ", port" : ""}</option>`).join("")}${u.how === "map" || u.how === "drag" ? `<option value="-1" selected>własna pinezka</option>` : ""}</select>` : ""}
          <button type="button" class="btn ghost sm" data-pickmap="${i}">Postaw na mapie</button>
          <label class="radio"><input type="checkbox" data-ua="${i}"${u.anchor ? " checked" : ""}> kotwicowisko</label></div>
          ${u.c ? `<span class="hint2">${pos(u.c)}</span>` : ""}</li>`).join("")}</ul></div>` : ""}
      <div class="row"><button type="button" class="btn" id="save">Wyznacz trasy i zapisz</button><span class="hint2" id="save-s" role="status"></span></div>
      <div class="bar" id="bar" hidden><i></i></div></div>`;
    box.querySelectorAll("[data-cand]").forEach(sel => sel.addEventListener("change", () => { const u = unk[+sel.dataset.cand], j = +sel.value;
      if (j >= 0) { const c = u.cands[j]; u.pick = j; u.c = [c[2], c[1]]; u.how = "gaz"; renderPreview(false); flyToPin(u); } }));
    box.querySelectorAll("[data-pickmap]").forEach(b => b.addEventListener("click", () => startPick(unk[+b.dataset.pickmap])));
    box.querySelectorAll("[data-ua]").forEach(cb => cb.addEventListener("change", () => { unk[+cb.dataset.ua].anchor = cb.checked; }));
    $("#save").addEventListener("click", save);
    showDraftPins(fit);
    if (fit) box.scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "start"});
  };
  const draftPorts = () => { const out = [];
    for (const l of draft.legs) for (const s of l.stops) { const c = s.c || draft.unknown.get(s.name)?.c; if (c && isFinite(c[0]) && isFinite(c[1])) out.push([s.name, c]); } return out; };
  let draftMarkers = [], picking = null;
  const pinEl = (name, own) => { const e = document.createElement("div"); e.className = own ? "dpin own" : "dpin"; e.title = name; return e; };
  const showDraftPins = (fit) => {
    draftMarkers.forEach(m => m.remove()); draftMarkers = [];
    const pp = draftPorts(); setPorts(pp.filter(([n]) => !draft.unknown.has(n)), []);
    for (const u of draft.unknown.values()) { if (!u.c) continue;
      const m = new maplibregl.Marker({element: pinEl(u.name, true), draggable: true}).setLngLat(u.c).addTo(map);
      const lab = document.createElement("div"); lab.className = "lbl on"; lab.textContent = u.name;
      const lm = new maplibregl.Marker({element: lab, anchor: "left"}).setLngLat(u.c).addTo(map);
      m.on("drag", () => lm.setLngLat(m.getLngLat()));
      m.on("dragend", () => { const p = m.getLngLat(); u.c = [+p.lng.toFixed(4), +p.lat.toFixed(4)]; u.how = "drag"; renderPreview(false); });
      draftMarkers.push(m, lm); }
    if (fit && pp.length) map.fitBounds(bounds(pp.map(p => p[1])), {padding: 60, maxZoom: 7, duration: reduce ? 0 : 800});
  };
  const flyToPin = u => { if (u.c) map.flyTo({center: u.c, zoom: Math.max(map.getZoom(), 8), duration: reduce ? 0 : 900}); };
  // where to look for a place that is not in the gazetteer: between its known neighbours on the route
  const guessArea = u => { for (const l of draft.legs) { const i = l.stops.findIndex(s => s.name === u.name); if (i < 0) continue;
      const known = j => { const s = l.stops[j]; if (!s) return null; return s.c || draft.unknown.get(s.name)?.c || null; };
      let a = null, b = null; for (let j = i - 1; j >= 0 && !a; j--) a = known(j); for (let j = i + 1; j < l.stops.length && !b; j++) b = known(j);
      if (a && b) return {center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], pts: [a, b]}; if (a || b) return {center: a || b, pts: [a || b]}; }
    return null; };
  const startPick = u => {
    picking = u; mapEl.classList.add("picking");
    const h = $("#pickhint"); h.hidden = false; h.querySelector("b").textContent = u.name;
    const g = u.c ? {center: u.c, pts: [u.c]} : guessArea(u);
    if (g) { if (g.pts.length > 1) map.fitBounds(bounds(g.pts), {padding: 80, maxZoom: 9, duration: reduce ? 0 : 900}); else map.flyTo({center: g.center, zoom: 9, duration: reduce ? 0 : 900}); }
    if (innerWidth <= 860) scrollTo({top: 0, behavior: reduce ? "auto" : "smooth"});
  };
  const endPick = () => { picking = null; mapEl.classList.remove("picking"); $("#pickhint").hidden = true; };
  $("#pickhint button").addEventListener("click", endPick);
  map.on("click", e => { if (!picking || !draft) return; const u = picking; endPick();
    u.c = [+e.lngLat.lng.toFixed(4), +e.lngLat.lat.toFixed(4)]; u.how = "map"; renderPreview(false); });
  // gazetteer: club ports first, then UN/LOCODE seaports and coastal towns (loaded only for admins)
  let GZ = null;
  const loadGaz = () => GZ ? Promise.resolve(GZ) : new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = "gaz.js";
    sc.onload = () => { GZ = new Map(); for (const g of window.GAZ) { for (const k of new Set([fold(g[0]), baseName(g[0])])) { if (!GZ.has(k)) GZ.set(k, []); GZ.get(k).push(g); } } res(GZ); };
    sc.onerror = () => rej(new Error("nie wczytano bazy portów")); document.head.append(sc); });
  const CC = {NO:"Norwegia",SE:"Szwecja",DK:"Dania",DE:"Niemcy",PL:"Polska",GB:"Wielka Brytania",FR:"Francja",NL:"Holandia",BE:"Belgia",SJ:"Svalbard",FI:"Finlandia",EE:"Estonia",LV:"Łotwa",LT:"Litwa",RU:"Rosja",IS:"Islandia",IE:"Irlandia",ES:"Hiszpania",PT:"Portugalia",IT:"Włochy",HR:"Chorwacja",GR:"Grecja",TR:"Turcja",ME:"Czarnogóra",FO:"Wyspy Owcze",GL:"Grenlandia",US:"USA",CA:"Kanada"};
  const ccName = c => CC[c] || c;
  const findPlace = (u, near) => { const k1 = fold(u.raw), k2 = baseName(u.raw), al = ALIAS[k1] || ALIAS[k2];
    const list = [...(GZ.get(k1) || []), ...(GZ.get(k2) || []), ...(al ? GZ.get(fold(al)) || [] : [])];
    const uniq = []; for (const g of list) if (!uniq.some(x => Math.abs(x[1] - g[1]) < 0.05 && Math.abs(x[2] - g[2]) < 0.1)) uniq.push(g);
    const d2 = g => near ? (g[1] - near[1]) ** 2 + ((g[2] - near[0]) * Math.cos(near[1] * Math.PI / 180)) ** 2 : 0;
    return uniq.sort((a, b) => d2(a) - d2(b) || a[4] - b[4]).slice(0, 6); };
  // stored form of a voyage: tracks polyline-encoded so a whole voyage fits one record
  const packLegs = legs => legs.map(L => ({start: L.start || null, end: L.end || null,
    routes: L.routes.map(R => ({stops: R.stops, hops: R.hops.map(h => ({from: h.from, to: h.to, enc: h.enc || enc(h.coords)}))})),
    boats: L.boats.map(b => ({name: b.name, crew: b.crew ?? null, h: b.h, nm: b.nm, route: b.route}))}));
  const save = async () => {
    const d = draft, s = $("#save-s"), btn = $("#save");
    if (!db) { s.textContent = "Brak dostępu do bazy danych."; return; }
    for (const u of d.unknown.values()) if (!u.c || !isFinite(u.c[0]) || !isFinite(u.c[1])) { s.textContent = `Brak położenia: ${u.name} — wskaż je na mapie.`; return; }
    btn.disabled = true;
    try {
      // known tracks are reused; only new passages are routed
      const known = new Map(); const key = (a, b) => a + "\u0000" + b;
      for (const V of VOY) for (const L of V.legs) for (const R of L.routes) for (const h of R.hops) { known.set(key(h.from, h.to), h); }
      const coordOf = n => { const u = d.unknown.get(n); if (u) return u.c; for (const r of d.legs) for (const x of r.stops) if (x.name === n && x.c) return x.c; return null; };
      const need = [], needIdx = new Map();
      for (const r of d.legs) for (let i = 0; i < r.stops.length - 1; i++) { const a = r.stops[i].name, b = r.stops[i + 1].name;
        if (known.has(key(a, b)) || known.has(key(b, a)) || needIdx.has(key(a, b)) || needIdx.has(key(b, a))) continue;
        needIdx.set(key(a, b), need.length); need.push([coordOf(a), coordOf(b)]); }
      let routed = [];
      if (need.length) { $("#bar").hidden = false; s.textContent = "Wyznaczam trasy po morzu…";
        routed = await routeHops(need, d.gpx, (k2, n) => { $("#bar i").style.width = (100 * k2 / n) + "%"; s.textContent = `Wyznaczam trasy po morzu… ${k2}/${n}`; }); }
      const hopOf = (a, b) => { if (known.has(key(a, b))) { const h = known.get(key(a, b)); return {from: a, to: b, enc: h.enc || enc(coordsOf(h))}; }
        if (known.has(key(b, a))) return {from: a, to: b, enc: enc(coordsOf(known.get(key(b, a))).slice().reverse())};
        if (needIdx.has(key(a, b))) return {from: a, to: b, enc: enc(routed[needIdx.get(key(a, b))])};
        return {from: a, to: b, enc: enc(routed[needIdx.get(key(b, a))].slice().reverse())}; };
      const mkRoute = names => ({stops: names, hops: names.slice(0, -1).map((a, i) => hopOf(a, names[i + 1]))});
      let firstId = null;
      for (const G of d.groups) {
        const T = G.target;
        const legs = T ? T.legs.map(L => ({start: L.start, end: L.end, routes: L.routes.map(R => ({stops: R.stops, hops: R.hops})), boats: L.boats.map(b => ({...b}))})) : [];
        for (const NL of G.legs) {
          const L = NL.match >= 0 ? legs[NL.match] : {start: NL.start, end: NL.end, routes: [], boats: []};
          if (NL.match < 0) legs.push(L);
          if (NL.start && (!L.start || NL.start < L.start)) L.start = NL.start;
          if (NL.end && (!L.end || NL.end > L.end)) L.end = NL.end;
          for (const r of NL.rows) {
            let ri = L.routes.findIndex(R => R.stops.join(">") === r.names.join(">"));
            if (ri < 0) { L.routes.push(mkRoute(r.names)); ri = L.routes.length - 1; }
            const boat = {name: r.boat.name, crew: r.boat.crew, h: r.boat.h, nm: r.boat.nm, route: ri};
            const bi = L.boats.findIndex(b => b.name === boat.name);
            if (bi >= 0) L.boats[bi] = boat; else L.boats.push(boat);
          }
        }
        // the route most boats sailed comes first: the animation follows it
        for (const L of legs) { const cnt2 = L.routes.map((_, i) => L.boats.filter(b => b.route === i).length);
          const order = L.routes.map((_, i) => i).sort((a, b) => cnt2[b] - cnt2[a] || a - b);
          L.routes = order.map(i => L.routes[i]); L.boats.forEach(b => { b.route = order.indexOf(b.route); }); }
        legs.sort((a, b) => (a.start && b.start) ? a.start.localeCompare(b.start) : 0);
        const ports = {...(T ? T.ports : {})}, anchor = new Set(T ? T.anchor || [] : []);
        for (const r of G.rows) for (const x of r.st) { ports[x.name] = d.unknown.get(x.name)?.c || x.c; if (d.unknown.get(x.name)?.anchor || x.a) anchor.add(x.name); }
        const body = {title: T ? T.title : G.title, sub: T ? T.sub || "" : "", start: null, end: null, ports, anchor: [...anchor], legs: packLegs(legs)};
        const st = legs.map(L => L.start).filter(Boolean).sort(), en = legs.map(L => L.end).filter(Boolean).sort();
        body.start = st[0] || null; body.end = en[en.length - 1] || null;
        if (JSON.stringify(body).length > 240000) throw {code: "too_big", title: body.title};
        s.textContent = `Zapisuję „${body.title}”…`;
        if (T && T.seed) { const m = {...(META[T.id] || {})}; m.override = body; delete m.crew; await db.doc("meta/" + T.id).set(m); firstId = firstId || T.id; }
        else if (T) { await db.doc("voyages/" + T.id).set({...body, created: T.created || new Date().toISOString()});
          if (META[T.id] && META[T.id].crew) { const m = {...META[T.id]}; delete m.crew; await db.doc("meta/" + T.id).set(m); } firstId = firstId || T.id; }
        else { const id = slug(body.title) + "-" + Math.random().toString(36).slice(2, 6); await db.doc("voyages/" + id).set({...body, created: new Date().toISOString()}); firstId = firstId || id; }
      }
      s.textContent = "Zapisano."; location.hash = firstId;
    } catch (e) {
      s.textContent = e && e.code === "too_big" ? `Wyprawa „${e.title}” jest za duża do zapisu w jednym rekordzie.` : e && e.code === "quota_exceeded" ? "Baza jest pełna — usuń zbędne wpisy." : e && e.code === "invalid_argument" ? "Brak uprawnień do zapisu (potrzebny dostęp edytora)." : "Zapis nie powiódł się — spróbuj ponownie.";
      btn.disabled = false;
    }
  };

  // ---- archive list: crew, photos, removal ----
  let openPane = null, paneMsg = "";
  const renderList = () => {
    const el = $("#a-list"); if (!el) return;
    const all = [...SEED.map(v => ({...v, seed: true})), ...DBV].map(v => VOY.find(x => x.id === v.id) || {...norm(v), seed: !!SEED.find(s => s.id === v.id), hidden: true, photos: (META[v.id] || {}).photos || {}});
    el.innerHTML = all.map(V => `<div class="aitem${V.hidden ? " off" : ""}" data-id="${esc(V.id)}">
      <div class="ahead"><div><b>${esc(vt(V))}</b><span class="hint2">${nRejs(V.legs.length)}${V.boatTot ? " · " + nJacht(V.boatTot.length) : ""}${dates(V) ? " · " + dates(V) : ""}${V.hidden ? " · ukryta" : ""}</span></div>
      <div class="row">${V.hidden ? "" : `<a class="btn ghost sm" href="#${esc(V.id)}">Otwórz</a>`}<button type="button" class="btn ghost sm" data-act="edit">Załogi i widoczność</button></div></div>
      <div class="apanel" hidden></div></div>`).join("") || `<p class="hint2">Brak wypraw.</p>`;
    el.querySelectorAll(".aitem").forEach(it => { const V = all.find(v => v.id === it.dataset.id), pane = it.querySelector(".apanel");
      const open = kind => { const same = !pane.hidden && pane.dataset.k === kind; pane.hidden = same; pane.dataset.k = kind; paneMsg = "";
        openPane = same ? null : {id: V.id, k: kind}; if (!same) editPane(V, pane); };
      it.querySelector("[data-act=edit]").addEventListener("click", () => open("e"));
      if (openPane && openPane.id === V.id) { pane.hidden = false; pane.dataset.k = openPane.k; editPane(V, pane); }
      it.addEventListener("mouseenter", () => { if (!V.hidden) setOthers(VOY, VOY.find(x => x.id === V.id)); });
    });
  };
  // destructive actions: in a closed red section, confirmed twice (button, then typing the voyage name)
  const dangerZone = acts => acts.length ? `<details class="danger"><summary>Strefa niebezpieczna</summary>
    ${acts.map(a => `<div class="dz"><p>${a.desc}</p><button type="button" class="btn red sm" data-dz="${a.id}">${a.label}</button></div>`).join("")}
    <div class="dz-c" hidden><p class="dz-q"></p><input class="dz-in" autocomplete="off" spellcheck="false" aria-label="Nazwa wyprawy do potwierdzenia">
    <div class="row"><button type="button" class="btn red sm dz-go" disabled></button><button type="button" class="btn ghost sm dz-no">Anuluj</button></div><p class="hint2 dz-s" role="status"></p></div></details>` : "";
  const wireDanger = (root, V, acts) => { const dz = root.querySelector("details.danger"); if (!dz) return;
    const c = dz.querySelector(".dz-c"), inp = c.querySelector(".dz-in"), go = c.querySelector(".dz-go"), name = vt(V);
    let act = null;
    dz.querySelectorAll("[data-dz]").forEach(b => b.addEventListener("click", () => { act = acts.find(a => a.id === b.dataset.dz);
      c.hidden = false; inp.value = ""; go.disabled = true; go.textContent = act.confirm; c.querySelector(".dz-s").textContent = "";
      c.querySelector(".dz-q").innerHTML = `${act.warn} Aby potwierdzić, wpisz nazwę wyprawy: <b>${esc(name)}</b>`; inp.focus(); }));
    inp.addEventListener("input", () => { go.disabled = inp.value.trim().toLowerCase() !== name.toLowerCase(); });
    c.querySelector(".dz-no").addEventListener("click", () => { c.hidden = true; act = null; });
    go.addEventListener("click", async () => { if (go.disabled || !act) return; go.disabled = true; c.querySelector(".dz-s").textContent = "Pracuję…";
      try { await act.run(); } catch (e) { c.querySelector(".dz-s").textContent = "Nie udało się."; go.disabled = false; } });
  };
  const removeVoyage = async V => { if (V.seed) await metaSet(V.id, {hidden: true}); else { await db.doc("voyages/" + V.id).delete(); await db.doc("meta/" + V.id).delete(); } };
  const voyageActs = (V, after) => [{id: "del", label: V.seed ? "Ukryj wyprawę" : "Usuń wyprawę", confirm: V.seed ? "Ukryj wyprawę" : "Usuń na zawsze",
    desc: V.seed ? "Wyprawa zniknie ze strony. Można ją potem przywrócić w panelu administratora." : "Usuwa wyprawę razem z ustawieniami slajdów. Tego nie da się cofnąć.",
    warn: V.seed ? "Wyprawa zniknie ze strony." : "Wyprawa zostanie usunięta na zawsze.", run: async () => { await removeVoyage(V); after(); }}];
  const metaSet = async (id, patch) => { const m = {...(META[id] || {}), ...patch}; await db.doc("meta/" + id).set(m); META[id] = m; rebuild(); };
  const editPane = (V, pane) => {
    pane.innerHTML = `<div class="form">
      <div class="f2"><b>Liczba osób na jachtach</b>
        ${V.legs.map((L, li) => `<div class="crewleg"><span class="hint2">Rejs ${li + 1}: ${esc(route(L.routes[0].stops))}${L.start ? " · " + dates(L) : ""}</span>
          ${L.boats.map((b, bi) => `<label class="crew"><span>${esc(b.name)}</span><input type="number" min="0" max="99" inputmode="numeric" data-crew="${li}:${bi}" value="${b.crew ?? ""}" aria-label="Liczba osób: ${esc(b.name)}, rejs ${li + 1}"></label>`).join("")}</div>`).join("")}</div>
      <div class="f2 row"><button type="button" class="btn sm" data-a="crew">Zapisz załogi</button>
      ${V.hidden ? `<button type="button" class="btn ghost sm" data-a="hide">Przywróć wyprawę</button>` : ""}<span class="hint2" role="status"></span></div>
      ${V.hidden ? "" : dangerZone(voyageActs(V, () => {}))}</div>`;
    const st = pane.querySelector("[role=status]");
    st.textContent = paneMsg;
    const run = async (fn, okMsg) => { if (!db) { st.textContent = "Brak dostępu do bazy."; return; } try { await fn(); paneMsg = okMsg; } catch (e) { paneMsg = "Nie udało się zapisać."; }
      const st2 = document.querySelector(`.aitem[data-id="${CSS.escape(V.id)}"] .apanel [role=status]`); if (st2) st2.textContent = paneMsg; };
    pane.querySelector("[data-a=crew]").addEventListener("click", () => run(async () => {
      const crew = {}; pane.querySelectorAll("[data-crew]").forEach(i => { const v = i.value.trim(); if (v !== "") crew[i.dataset.crew] = Math.max(0, Math.round(+v)); });
      await metaSet(V.id, {crew, crewRev: V.rev || null});
    }, "Zapisano załogi."));
    const rb = pane.querySelector("[data-a=hide]"); if (rb) rb.addEventListener("click", () => run(() => metaSet(V.id, {hidden: false}), "Przywrócono."));
    wireDanger(pane, V, voyageActs(V, () => { paneMsg = "Gotowe."; }));
  };
  // ================= LOGIN, SUBMISSIONS, EDITING, PRESENTATION CONTROLS =================
  // Real write protection is the page's sharing level (only Editors can change data).
  // The login is a second lock on top of it: admin tools appear only after logging in.
  let canEditor = false, isOwnerU = false, uid = null, userCap = null;
  const SELF = !!(window.claude && window.claude.selfHosted);
  let adminLogin = null; try { adminLogin = sessionStorage.getItem("akz-admin"); } catch (e) {}
  let editMode = true; try { editMode = sessionStorage.getItem("akz-edit") !== "0"; } catch (e) {}
  const adminOn = () => !!(canEditor && adminLogin);
  const editOn = () => adminOn() && editMode;
  let SUBS = [], REJECTED = [], TEXTS = {};
  let EVT = [], AWARDS = {};   // club events (events/<id>) and contest awards (site/contest)
  const ETYPES = [{key: "wrm", name: "WRM"}, {key: "bean", name: "BEAN"}, {key: "beskidy", name: "Beskidzkie Szczytowanie"}, {key: "siedziba", name: "Siedziba"},
    {key: "majowka", name: "Majówka"}, {key: "czerwcowka", name: "Czerwcówka"}, {key: "rozpoczecie", name: "Rozpoczęcie sezonu"}, {key: "zakonczenie", name: "Zakończenie sezonu"}];
  const normE = (id, d) => ({id, type: d.type || "wrm", name: d.name || "", title: d.name || `${etName(d.type || "wrm")}${d.start ? " " + String(d.start).slice(0, 4) : ""}`,
    start: d.start || null, end: d.end || null, place: d.place || "", desc: d.desc || "", created: d.created || null, isEvent: true,
    slides: {}, photos: {}, credits: {}, legs: [], ports: {}, boatTot: []});
  const sortEvt = () => EVT.sort((a, b) => String(b.start || "").localeCompare(String(a.start || "")));
  const typeEv = k => ({...normE("typ-" + k, {type: k, name: etName(k)}), general: true});
  const ENT = id => VOY.find(v => v.id === id) || EVT.find(e => e.id === id) || (/^typ-/.test(id) && ETYPES.some(t => "typ-" + t.key === id) ? typeEv(id.slice(4)) : null);
  const allEv = () => [...EVT, ...ETYPES.map(t => typeEv(t.key))];
  const b64e = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const hashPw = async (pw, salt, iter = 150000) => {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
    return b64e(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt: b64d(salt), iterations: iter}, key, 256)); };
  const newSalt = () => b64e(crypto.getRandomValues(new Uint8Array(16)));
  const setSession = login => { adminLogin = login; try { login ? sessionStorage.setItem("akz-admin", login) : sessionStorage.removeItem("akz-admin"); } catch (e) {} syncMenu(); };

  // ---- generic modal ----
  const modal = $("#modal"), mBody = $("#m-body");
  let modalClose = null;
  const openModal = (html, onClose) => { mBody.innerHTML = html; modal.hidden = false; modalClose = onClose || null;
    const f = mBody.querySelector("input:not([type=hidden]),select,textarea,button"); if (f) f.focus(); };
  const closeModal = () => { if (mBody.querySelector("[data-busy]") && !confirm("Zdjęcia jeszcze się wysyłają. Przerwać?")) return; modal.hidden = true; mBody.innerHTML = ""; const c = modalClose; modalClose = null; if (c) c(); };
  modal.addEventListener("click", e => { if (e.target === modal || e.target.closest("[data-mclose]")) closeModal(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) { e.stopPropagation(); closeModal(); } }, true);

  // ---- menu state ----
  const syncMenu = () => { const on = adminOn();
    $("#m-login").hidden = on; $("#m-admin").hidden = !on; $("#m-edit").hidden = !on; $("#m-logout").hidden = !on;
    $("#m-edit").firstChild.textContent = editMode ? "Tryb edycji: włączony" : "Tryb edycji: wyłączony";
    isAdmin = on; if (typeof syncBadge === "function") try { syncBadge(); } catch (e) {} };
  $("#m-login").addEventListener("click", () => { setMenu(false); openLogin(); });
  $("#m-logout").addEventListener("click", () => { setMenu(false); if (SELF) { window.claude.logout(); canEditor = false; } setSession(null); if (mode === "admin") location.hash = ""; else rerender(); });
  $("#m-edit").addEventListener("click", () => { editMode = !editMode; try { sessionStorage.setItem("akz-edit", editMode ? "1" : "0"); } catch (e) {} syncMenu(); setMenu(false); rerender(); });

  const openLogin = () => {
    openModal(`<h2>Logowanie administratora</h2>
      <form id="lf" class="form one" novalidate>
        <label>Login<input id="lg-u" autocomplete="username" required></label>
        <label>Hasło<input id="lg-p" type="password" autocomplete="current-password" required></label>
        <label id="lg-p2w" hidden>Powtórz hasło<input id="lg-p2" type="password" autocomplete="new-password"></label>
        <div class="row"><button type="submit" class="btn" id="lg-go">Zaloguj</button><button type="button" class="btn ghost" data-mclose>Anuluj</button></div>
        <p class="hint2" id="lg-s" role="status"></p></form>`);
    let setup = false;
    $("#lf").addEventListener("submit", async e => { e.preventDefault();
      const st = $("#lg-s"), u = $("#lg-u").value.trim(), p = $("#lg-p").value;
      if (!u || !p) { st.textContent = "Podaj login i hasło."; return; }
      if (SELF) { st.textContent = "Sprawdzam…";
        try { const r = await window.claude.login(u, p); canEditor = true; startSubs(); setSession(r.login); closeModal(); rerender(); }
        catch (err) { st.textContent = err.status === 401 ? "Nieprawidłowy login lub hasło." : err.status === 429 ? "Za dużo prób — spróbuj ponownie za kwadrans."
          : err.status === 409 ? "Na serwerze nie ma jeszcze konta. Uruchom kontener ze zmiennymi ADMIN_LOGIN i ADMIN_PASSWORD." : "Nie udało się połączyć z serwerem."; }
        return; }
      if (!db || !canEditor) { st.textContent = "Logowanie jest dostępne tylko dla osób z dostępem „Edytor” do tej strony w Claude. Poproś właściciela strony o taki dostęp."; return; }
      if (!crypto.subtle) { st.textContent = "Ta przeglądarka nie obsługuje bezpiecznego logowania."; return; }
      st.textContent = "Sprawdzam…";
      try {
        const snap = await db.doc("config/admins").get(); const acc = snap.exists ? (snap.data().accounts || []) : [];
        if (!acc.length) {
          if (!isOwnerU) { st.textContent = "Nie ma jeszcze żadnego konta. Pierwsze konto zakłada właściciel strony."; return; }
          if (!setup) { setup = true; $("#lg-p2w").hidden = false; $("#lg-go").textContent = "Utwórz konto i zaloguj"; st.textContent = "To pierwsze logowanie: ustal login i hasło administratora (min. 8 znaków) i powtórz hasło."; $("#lg-p2").focus(); return; }
          if (p.length < 8) { st.textContent = "Hasło musi mieć co najmniej 8 znaków."; return; }
          if (p !== $("#lg-p2").value) { st.textContent = "Hasła się różnią."; return; }
          const salt = newSalt(); await db.doc("config/admins").set({accounts: [{login: u, salt, hash: await hashPw(p, salt), iter: 150000}]});
          setSession(u); closeModal(); rerender(); return;
        }
        const a = acc.find(x => x.login.toLowerCase() === u.toLowerCase());
        if (!a || await hashPw(p, a.salt, a.iter || 150000) !== a.hash) { st.textContent = "Nieprawidłowy login lub hasło."; return; }
        setSession(a.login); closeModal(); rerender();
      } catch (err) { st.textContent = "Nie udało się zalogować — spróbuj ponownie."; }
    });
  };

  // ---- photo submissions (anyone with Contributor access) ----
  const urlOf = id => "/_blob/" + id;
  const usedPhotos = V => new Set([...Object.values(V.slides || {}).flatMap(s => s.photos || []),
    ...Object.entries(CANVAS).filter(([k]) => k.startsWith(V.id + "__")).flatMap(([, b]) => (b.items || []).map(it => it.id))]);
  const pendingFor = (V, key) => { const used = usedPhotos(V); return SUBS.filter(s => s.v === V.id && (!key || s.key === key) && !REJECTED.includes(s.id) && !used.has(s.id) && !BIN.some(b => b.id === s.id)); };
  const MAX_MB = 50, tooBig = f => f.size > MAX_MB * 1048576;
  const bigNote = fs => fs.length ? `${plural(fs.length, "Pominięto plik większy", "Pominięto pliki większe", "Pominięto pliki większe")} niż ${MAX_MB} MB: ${fs.map(f => f.name).join(", ")}. ` : "";
  const shrink = async file => {
    let bmp; try { bmp = await createImageBitmap(file); } catch (e) { return file; } const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(b => r(b || file), "image/jpeg", 0.85));
  };
  // ---- upload form: drop zone, previews, where to show, remembered author, status per photo, a clear end ----
  const upErr = (err, name) => err && err.status === 507 ? "na serwerze skończyło się miejsce" : err && err.status === 415 ? "to nie jest zdjęcie JPG, PNG, WebP ani GIF"
    : err && err.status === 413 ? `plik większy niż ${MAX_MB} MB` : "nie udało się wysłać";
  const mb = n => (n / 1048576).toLocaleString("pl", {maximumFractionDigits: 1}) + " MB";
  const savedAuthor = () => { try { return localStorage.getItem("akz-author") || ""; } catch (e) { return ""; } };
  const keepAuthor = a => { try { a ? localStorage.setItem("akz-author", a) : localStorage.removeItem("akz-author"); } catch (e) {} };
  const isImg = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name);
  const openUpload = (V, key, label, firstFiles) => {
    const can = !!(db && assets && uid), direct = !!V.isEvent && canArrange();
    const where = V.isEvent ? [] : slideKeys(V).filter(k => k !== "log").map(k => [k, keyLabel(V, k)]);
    if (!can) { openModal(`<h2>Dodaj zdjęcia</h2><p class="hint2">${esc(vt(V))}</p>${SELF ? `<p>Nie udało się połączyć z serwerem — spróbuj za chwilę.</p>`
      : `<p>Aby dodawać zdjęcia, zaloguj się do Claude i poproś właściciela strony o dostęp „Współtwórca” (Contributor) lub wyższy.</p>`}<div class="row"><button type="button" class="btn ghost" data-mclose>Zamknij</button></div>`); return; }
    let picked = [];   // {f, url, st: ""|"busy"|"ok"|"err", why}
    openModal(`<h2>Dodaj zdjęcia</h2><p class="hint2">${esc(vt(V))}${V.isEvent ? "" : ""}</p>
      <form id="uf" class="form one upf" novalidate>
        <label class="drop" id="uf-drop"><input id="uf-f" type="file" accept="image/*" multiple hidden>
          <span class="dico" aria-hidden="true">📷</span>
          <b class="first"><span class="dsk">Przeciągnij zdjęcia tutaj</span><span class="mob">Dotknij, żeby wybrać zdjęcia</span></b>
          <span class="first"><span class="dsk">albo <u>kliknij, żeby wybrać</u> z komputera</span><span class="mob">z galerii albo prosto z aparatu</span></span>
          <b class="more"><span class="dsk">Dodaj więcej — przeciągnij albo kliknij</span><span class="mob">Dotknij, żeby dodać więcej</span></b>
          <small>JPG, PNG, WebP, HEIC · do ${MAX_MB} MB każde · możesz wybrać wiele naraz</small></label>
        <div class="upgrid" id="uf-g" hidden></div>
        <p class="hint2" id="uf-sum" hidden></p>
        ${where.length ? `<label>Gdzie je pokazać<select id="uf-w">${where.map(([k, l]) => `<option value="${esc(k)}"${k === key ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>` : ""}
        <label><span>Autor zdjęć <span class="opt">— podpis „fot. …” na zdjęciach</span></span><input id="uf-a" maxlength="80" autocomplete="name" placeholder="Imię i nazwisko" value="${esc(savedAuthor())}"></label>
        <label><span>Opis <span class="opt">(opcjonalnie)</span></span><input id="uf-c" maxlength="200" placeholder="np. wejście do portu w Bergen"></label>
        <label class="chk"><input type="checkbox" id="uf-k"> 🏆 Zgłaszam te zdjęcia do konkursu fotograficznego</label>
        <p class="hint2 upinfo">${direct ? "Zdjęcia od razu pojawią się w galerii." : "Zdjęcia trafią do administratorów — po akceptacji pojawią się na stronie."}</p>
        <div class="bar" id="uf-bar" hidden><i></i></div><p class="hint2" id="uf-s" role="status" aria-live="polite"></p>
        <div class="row"><button type="submit" class="btn" id="uf-go" disabled>Wybierz zdjęcia</button><button type="button" class="btn ghost" data-mclose>Anuluj</button></div></form>`,
      () => picked.forEach(p => URL.revokeObjectURL(p.url)));
    const form = $("#uf"), inp = $("#uf-f"), drop = $("#uf-drop"), grid = $("#uf-g"), go = $("#uf-go"), st = $("#uf-s"), auth = $("#uf-a"), kon = $("#uf-k");
    const todo = () => picked.filter(p => p.st !== "ok" && !p.bad);
    const paint = () => {
      grid.hidden = !picked.length; drop.classList.toggle("small", !!picked.length);
      grid.innerHTML = picked.map((p, i) => `<div class="upt ${p.st}${p.bad ? " bad" : ""}" title="${esc(p.f.name)}"><img src="${p.url}" alt="">
        ${p.st === "busy" ? `<span class="ups">…</span>` : p.st === "ok" ? `<span class="ups">✓</span>` : p.bad || p.st === "err" ? `<span class="upw">${esc(p.bad || p.why)}</span>` : ""}
        ${p.st !== "ok" && p.st !== "busy" && !form.dataset.busy ? `<button type="button" class="upx" data-rm="${i}" aria-label="Usuń ${esc(p.f.name)}">✕</button>` : ""}</div>`).join("");
      const n = todo().length, size = todo().reduce((a, p) => a + p.f.size, 0), done = picked.filter(p => p.st === "ok").length, bad = picked.filter(p => p.bad).length;
      const sum = $("#uf-sum"); sum.hidden = !picked.length;
      sum.textContent = [n ? `Do wysłania: ${nZdj(n)} (${mb(size)})` : "", done ? `wysłano ${done}` : "", bad ? `${bad} ${plural(bad, "plik pominięty", "pliki pominięte", "plików pominiętych")}` : ""].filter(Boolean).join(" · ");
      go.disabled = !n || !!form.dataset.busy; go.textContent = form.dataset.busy ? "Wysyłam…" : n ? `Wyślij ${nZdj(n)}` : done ? "Wysłano" : "Wybierz zdjęcia"; };
    const add = files => { for (const f of files) { if (picked.some(p => p.f.name === f.name && p.f.size === f.size)) continue;
        picked.push({f, url: URL.createObjectURL(f), st: "", bad: !isImg(f) ? "to nie jest zdjęcie" : tooBig(f) ? `większe niż ${MAX_MB} MB` : ""}); }
      st.textContent = ""; paint(); };
    inp.addEventListener("change", () => { add([...inp.files]); inp.value = ""; });
    ["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach(t => drop.addEventListener(t, () => drop.classList.remove("over")));
    form.addEventListener("dragover", e => e.preventDefault());
    form.addEventListener("drop", e => { e.preventDefault(); if (!form.dataset.busy && e.dataTransfer.files.length) add([...e.dataTransfer.files]); });
    grid.addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (!b) return; const [p] = picked.splice(+b.dataset.rm, 1); URL.revokeObjectURL(p.url); paint(); });
    kon.addEventListener("change", () => { if (kon.checked && !auth.value.trim()) { st.textContent = "Do konkursu potrzebny jest autor — wpisz imię i nazwisko."; auth.focus(); } else st.textContent = ""; });
    if (firstFiles && firstFiles.length) add(firstFiles);
    form.addEventListener("submit", async e => { e.preventDefault();
      const author = auth.value.trim(), contest = kon.checked, list = todo(), k2 = $("#uf-w") ? $("#uf-w").value : key, label2 = V.isEvent ? label : keyLabel(V, k2);
      if (!list.length) { st.textContent = "Najpierw wybierz zdjęcia."; return; }
      if (contest && !author) { st.textContent = "Wpisz autora zdjęć — bez tego zdjęcia nie mogą wziąć udziału w konkursie."; auth.focus(); return; }
      keepAuthor(author); form.dataset.busy = "1"; $("#uf-bar").hidden = false; paint();
      const items = [], L = direct ? (evDraft && evDraft.E.id === V.id ? evDraft.items : galItems(V).map(x => ({...x}))) : null; let fail = 0;
      for (let i = 0; i < list.length; i++) { const p = list[i]; p.st = "busy"; paint(); st.textContent = `Wysyłam ${i + 1} z ${list.length}…`; $("#uf-bar i").style.width = (100 * i / list.length) + "%";
        try { const blob = await shrink(p.f), r = await assets.upload(blob);
          if (direct) { const bmp = await createImageBitmap(blob).catch(() => null); if (!L.some(x => x.id === r.id)) L.push(newGalItem(r.id, bmp ? bmp.height / bmp.width : 0.75, author, contest)); }
          else items.push({id: r.id, v: V.id, key: k2, label: label2, caption: $("#uf-c").value.trim(), author, ...(contest ? {contest: true} : {}), ts: new Date().toISOString()});
          p.st = "ok"; }
        catch (err) { p.st = "err"; p.why = upErr(err); fail++; } }
      $("#uf-bar i").style.width = "100%"; let saved = true;
      try { if (direct) { if (list.some(p => p.st === "ok")) await saveGallery(V, L, true); }
        else if (items.length) { const ref = db.doc("submissions/" + uid), cur0 = await ref.get();
          await ref.set({items: [...(cur0.exists ? cur0.data().items || [] : []), ...items].slice(-800)}); } }
      catch (err) { saved = false; list.forEach(p => { if (p.st === "ok") { p.st = "err"; p.why = "nie zapisano — spróbuj jeszcze raz"; } }); }
      delete form.dataset.busy; paint();
      const ok = list.filter(p => p.st === "ok").length;
      if (ok && !fail && saved) { if (direct && mode === "event") showEvent(V, true);
        mBody.innerHTML = `<div class="updone"><div class="big">✓</div><h2>${direct ? `Dodano ${nZdj(ok)}` : `Dziękujemy! Wysłano ${nZdj(ok)}`}</h2>
          <p>${direct ? "Są już w galerii." : "Administratorzy przejrzą je i pokażą na stronie — zwykle w ciągu kilku dni."}${contest ? " Zdjęcia biorą udział w konkursie 🏆." : ""}</p>
          <div class="row"><button type="button" class="btn" id="uf-more">Dodaj kolejne</button><button type="button" class="btn ghost" data-mclose>Zamknij</button></div></div>`;
        $("#uf-more").addEventListener("click", () => openUpload(V, k2, label)); $("#uf-more").focus(); return; }
      st.textContent = !saved ? "Nie udało się zapisać — sprawdź połączenie i kliknij „Wyślij” jeszcze raz."
        : `Wysłano ${ok} z ${list.length}. ${fail ? "Zdjęcia oznaczone na czerwono nie przeszły — kliknij „Wyślij”, żeby spróbować ponownie, albo usuń je ✕." : ""}`;
      if (direct && ok && mode === "event") showEvent(V, true); });
    if (!firstFiles || !firstFiles.length) drop.focus();
  };
  // drop photos straight onto a slide or an event page: opens the form with them already picked
  { let dropSec = null; const secOf = e => { const s = e.target.closest && e.target.closest(".step"); return s && s.querySelector("[data-up]") ? s : null; };
    const hasFiles = e => [...(e.dataTransfer && e.dataTransfer.types || [])].includes("Files");
    const mark = s => { if (dropSec === s) return; if (dropSec) dropSec.classList.remove("dropping"); dropSec = s; if (s) s.classList.add("dropping"); };
    addEventListener("dragover", e => { if (!hasFiles(e) || !modal.hidden || boardEditing) return; e.preventDefault(); const s = secOf(e); e.dataTransfer.dropEffect = s ? "copy" : "none"; mark(s); });
    addEventListener("dragleave", e => { if (!e.relatedTarget) mark(null); });
    addEventListener("drop", e => { if (!hasFiles(e) || !modal.hidden || boardEditing) return; e.preventDefault(); const s = secOf(e); mark(null); if (!s) return;
      const [vid, key] = s.querySelector("[data-up]").dataset.up.split("|"), V = ENT(vid); if (V) openUpload(V, key, keyLabel(V, key), [...e.dataTransfer.files]); }); }

  // ---- persisting edits ----
  const persistVoyage = async (V, mutate) => {
    const doc = {title: V.title, sub: V.sub || "", series: V.series || null, ports: {...V.ports}, anchor: [...(V.anchor || [])],
      legs: V.legs.map(L => ({start: L.start || null, end: L.end || null, routes: L.routes.map(R => ({stops: [...R.stops], hops: R.hops.map(h => ({...h}))})), boats: L.boats.map(b => ({...b}))}))};
    await mutate(doc);
    const st = doc.legs.map(L => L.start).filter(Boolean).sort(), en = doc.legs.map(L => L.end).filter(Boolean).sort();
    const body = {...doc, start: st[0] || null, end: en[en.length - 1] || null, legs: packLegs(doc.legs)};
    if (JSON.stringify(body).length > 240000) throw new Error("za duże");
    const m = {...(META[V.id] || {})}; const hadCrew = !!m.crew; delete m.crew;
    if (V.seed) { m.override = {...body, rev: V.rev || null}; await db.doc("meta/" + V.id).set(m); }
    else { await db.doc("voyages/" + V.id).set({...body, created: V.created || new Date().toISOString()}); if (hadCrew) await db.doc("meta/" + V.id).set(m); }
    META[V.id] = m; if (!V.seed) { const i = DBV.findIndex(x => x.id === V.id); if (i >= 0) DBV[i] = {id: V.id, ...body}; }
    rebuild();
  };
  const saveSlide = async (V, key, cfg, credits) => { const patch = {slides: {...(META[V.id]?.slides || {}), [key]: cfg}};
    if (credits) { const c = {...(META[V.id]?.credits || {})}; for (const [id, a] of Object.entries(credits)) { if (a) c[id] = a; else delete c[id]; } patch.credits = c; }
    await metaSet(V.id, patch); };

  // ---- per-slide editor ----
  const keyLabel = (V, key) => { if (V.isEvent) return "zdjęcia"; const p = key.split(":");
    if (key === "hero") return "strona tytułowa"; if (key === "log") return "dziennik";
    const legName = i => { const st = (V.legs[i] || {}).stops || []; return `rejs ${i + 1}` + (st.length ? ` · ${st[0]}${st.length > 1 ? " – " + st[st.length - 1] : ""}` : ""); };
    if (p[0] === "leg") return legName(+p[1]); if (p[0] === "boats") return legName(+p[1]) + " · jachty";
    if (p[0] === "hop") { const h = V.legs[+p[1]].routes[0].hops[+p[2]]; return `rejs ${+p[1] + 1} · ${h ? h.from + " → " + h.to : ""}`; } return key; };
  const openEditor = (V, key) => {
    const p = key.split(":"), li = +p[1], L = V.legs[li];
    let form = "";
    if (key === "hero") form = `<label>Nazwa wyprawy<input id="e-title" value="${esc(V.title)}"></label><label>Opis<input id="e-sub" value="${esc(V.sub || "")}"></label>
      <label>Edycja<select id="e-series">${seriesList().filter(g => g.key !== "inne").map(g => `<option value="${g.key}"${seriesOf(V) === g.key ? " selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>
      <p class="hint2">Rok w nazwie dopisuje się sam z dat rejsów.</p>`;
    else if (p[0] === "leg") form = `<div class="row2"><label>Początek<input id="e-s" type="date" value="${L.start || ""}"></label><label>Koniec<input id="e-e" type="date" value="${L.end || ""}"></label></div>`;
    else if (p[0] === "boats") form = `<div class="scroll"><table class="grid"><thead><tr><th>Jacht</th><th>Osoby</th><th>Godziny</th><th>Mile</th><th></th></tr></thead><tbody id="e-b">${L.boats.map((b, bi) => `<tr data-bi="${bi}"><td><input data-f="name" value="${esc(b.name)}" aria-label="Nazwa jachtu"></td><td><input data-f="crew" type="number" min="0" value="${b.crew ?? ""}" aria-label="Liczba osób"></td><td><input data-f="h" inputmode="decimal" value="${String(b.h).replace(".", ",")}" aria-label="Godziny"></td><td><input data-f="nm" inputmode="decimal" value="${String(b.nm).replace(".", ",")}" aria-label="Mile"></td><td><button type="button" class="link" data-delb="${bi}">usuń</button></td></tr>`).join("")}</tbody></table></div>
      <button type="button" class="btn ghost sm" id="e-addb">Dodaj jacht</button>`;
    else if (p[0] === "hop") { const h = L.routes[0].hops[+p[2]], name = h.to, c = V.ports[name];
      form = `<label>Nazwa miejsca<input id="e-pn" value="${esc(name)}"></label>
      <div class="row2"><label>Szer. (N)<input id="e-lat" inputmode="decimal" value="${String(c[1]).replace(".", ",")}"></label><label>Dł. (E)<input id="e-lon" inputmode="decimal" value="${String(c[0]).replace(".", ",")}"></label></div>
      <label class="radio"><input type="checkbox" id="e-anc"${(V.anchor || []).includes(name) ? " checked" : ""}> kotwicowisko</label>
      <p class="hint2">Zmiana nazwy obowiązuje w całej wyprawie. Po zmianie położenia odcinki do i z tego miejsca zostaną wyznaczone na nowo.</p>`; }
    const done = () => { closeModal(); location.hash = ""; };
    const dActs = key === "hero" ? voyageActs(V, done) : p[0] === "leg" && V.legs.length > 1 ? [{id: "dell", label: "Usuń ten rejs", confirm: "Usuń rejs na zawsze",
      desc: `Usuwa rejs ${li + 1} (${esc(route(L.stops))}) z tej wyprawy. Tego nie da się cofnąć.`, warn: `Rejs ${li + 1} zostanie usunięty na zawsze.`,
      run: async () => { await persistVoyage(V, d => { d.legs.splice(li, 1); }); done(); }}] : [];
    openModal(`<h2>Edycja · ${esc(keyLabel(V, key))}</h2><p class="hint2">${esc(vt(V))}</p>
      <div class="form one">${form}</div>
      <div class="row sticky-b"><button type="button" class="btn" id="e-save">Zapisz</button><button type="button" class="btn ghost" data-mclose>Anuluj</button>
      <span class="hint2" id="e-st" role="status"></span></div>${dangerZone(dActs)}`);
    wireDanger(mBody, V, dActs);
    const st = $("#e-st");
    if (p[0] === "boats") {
      mBody.addEventListener("click", e => { if (e.target.dataset.delb != null) e.target.closest("tr").remove(); });
      $("#e-addb").addEventListener("click", () => { const tr = document.createElement("tr"); tr.dataset.bi = "new";
        tr.innerHTML = `<td><input data-f="name" aria-label="Nazwa jachtu"></td><td><input data-f="crew" type="number" min="0" aria-label="Liczba osób"></td><td><input data-f="h" inputmode="decimal" aria-label="Godziny"></td><td><input data-f="nm" inputmode="decimal" aria-label="Mile"></td><td><button type="button" class="link" data-delb="x">usuń</button></td>`;
        $("#e-b").append(tr); tr.querySelector("input").focus(); });
    }
    $("#e-save").addEventListener("click", async () => {
      if (!db) { st.textContent = "Brak dostępu do bazy."; return; }
      const btn = $("#e-save"); btn.disabled = true; st.textContent = "Zapisuję…";
      try {
        if (key === "hero") { const t = $("#e-title").value.trim(); if (!t) throw new Error("Nazwa nie może być pusta.");
          await persistVoyage(V, d => { d.title = t; d.sub = $("#e-sub").value.trim(); d.series = $("#e-series").value; }); }
        else if (p[0] === "leg") { const s1 = $("#e-s").value || null, e1 = $("#e-e").value || null; if (s1 && e1 && e1 < s1) throw new Error("Koniec przed początkiem.");
          await persistVoyage(V, d => { d.legs[li].start = s1; d.legs[li].end = e1; }); }
        else if (p[0] === "boats") { const rows = [...$("#e-b").querySelectorAll("tr")].map(tr => { const g = f => tr.querySelector(`[data-f=${f}]`).value.trim();
            return {bi: tr.dataset.bi, name: g("name"), crew: g("crew") === "" ? null : Math.round(+g("crew")), h: num(g("h")), nm: num(g("nm"))}; });
          if (rows.some(r => !r.name || r.h == null || r.nm == null)) throw new Error("Każdy jacht musi mieć nazwę, godziny i mile.");
          if (!rows.length) throw new Error("Rejs musi mieć co najmniej jeden jacht.");
          await persistVoyage(V, d => { const old = d.legs[li].boats; d.legs[li].boats = rows.map(r => ({...(r.bi === "new" ? {route: 0} : old[+r.bi]), name: r.name, crew: r.crew, h: r.h, nm: r.nm})); }); }
        else if (p[0] === "hop") { const h = L.routes[0].hops[+p[2]], old = h.to, nn = $("#e-pn").value.trim(), lat = num($("#e-lat").value), lon = num($("#e-lon").value);
          if (!nn || lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Podaj nazwę i poprawne współrzędne.");
          const moved = Math.abs(lat - V.ports[old][1]) > 1e-5 || Math.abs(lon - V.ports[old][0]) > 1e-5;
          if (nn !== old && V.ports[nn]) throw new Error("Miejsce o tej nazwie już jest w wyprawie.");
          let rerouted = null;
          if (moved) { const pairs = []; const ref = [];
            V.legs.forEach((L2, a) => L2.routes.forEach((R, b) => R.hops.forEach((x, c) => { if (x.from === old || x.to === old) { ref.push([a, b, c]);
              const A = x.from === old ? [lon, lat] : V.ports[x.from], B = x.to === old ? [lon, lat] : V.ports[x.to]; pairs.push([A, B]); } })));
            st.textContent = "Wyznaczam odcinki na nowo…"; const rs = await routeHops(pairs, [], () => {}); rerouted = ref.map((r, i) => [r, rs[i]]); }
          await persistVoyage(V, d => {
            if (rerouted) for (const [[a, b, c], cs] of rerouted) { const x = d.legs[a].routes[b].hops[c]; delete x.coords; x.enc = enc(cs); }
            d.ports[nn] = [lon, lat]; if (nn !== old) delete d.ports[old];
            d.anchor = d.anchor.filter(x => x !== old && x !== nn); if ($("#e-anc").checked) d.anchor.push(nn);
            if (nn !== old) d.legs.forEach(L2 => L2.routes.forEach(R => { R.stops = R.stops.map(x => x === old ? nn : x); R.hops.forEach(x => { if (x.from === old) x.from = nn; if (x.to === old) x.to = nn; }); }));
          }); }
        closeModal(); rerender(true);
      } catch (e) { st.textContent = e && e.message && !/^\w+$/.test(e.code || "") ? e.message : "Nie udało się zapisać."; btn.disabled = false; }
    });
  };
  // home and edition texts
  // landing page pictures: chosen by an admin (site/texts.doors), otherwise automatic
  const DOORS = {rejsy: "Rejsy morskie", wydarzenia: "Inne wydarzenia"};
  // stored as site/texts.doors[k] = {id?, author?, x?, y?}  (older copies: just the photo id)
  const doorCfg = k => { const c = ((TEXTS || {}).doors || {})[k]; return typeof c === "string" ? {id: c} : {...(c || {})}; };
  const doorAuto = {};
  const doorPos = c => `${c.x ?? 50}% ${c.y ?? 50}%`;
  const doorPic = (k, auto) => { doorAuto[k] = auto; const c = doorCfg(k), src = c.id ? urlOf(c.id) : auto;
    return `<span class="dpic"><img src="${esc(src)}" alt="" style="object-position:${doorPos(c)}">${c.author ? `<span class="bcr">fot. ${esc(c.author)}</span>` : ""}</span>`; };
  const openDoorImg = k => { let c = doorCfg(k);
    openModal(`<h2>Zdjęcie · ${esc(DOORS[k])}</h2><div class="form one upf">
      <div class="doorprev" id="d-box"><img id="d-prev" src="${esc(c.id ? urlOf(c.id) : doorAuto[k] || "")}" alt="" draggable="false" style="object-position:${doorPos(c)}"><span class="bcr" id="d-cr"${c.author ? "" : " hidden"}>fot. ${esc(c.author || "")}</span></div>
      <p class="hint2" id="d-info"></p>
      <label><span>Autor zdjęcia <span class="opt">— podpis „fot. …” na kafelku</span></span><input id="d-a" maxlength="80" placeholder="Imię i nazwisko" value="${esc(c.author || "")}"></label>
      <label class="drop small"><input id="d-f" type="file" accept="image/*" hidden><span class="dico" aria-hidden="true">📷</span><b>Wybierz inne zdjęcie z komputera lub telefonu</b></label>
      <p class="hint2" id="d-st" role="status"></p>
      <div class="row"><button type="button" class="btn ghost" id="d-auto"${c.id ? "" : " hidden"}>Przywróć automatyczne</button><button type="button" class="btn" data-mclose>Gotowe</button></div></div>`,
      () => routeTo());
    const box = $("#d-box"), img = $("#d-prev"), st = $("#d-st");
    const info = () => { $("#d-info").textContent = (c.id ? "Zdjęcie wybrane przez administratora." : "Teraz zdjęcie wybierane automatycznie (okładka najnowszego " + (k === "rejsy" ? "rejsu" : "wydarzenia") + ").")
      + " Przeciągnij zdjęcie myszką albo palcem, żeby ustawić kadr — zapisuje się samo."; };
    info();
    let saveT = null;
    const save = (now) => { clearTimeout(saveT); saveT = setTimeout(async () => {
      const n = JSON.parse(JSON.stringify(TEXTS || {})); n.doors = {...(n.doors || {})};
      const v = {}; if (c.id) v.id = c.id; if (c.author) v.author = c.author; if (c.x != null && c.x !== 50) v.x = c.x; if (c.y != null && c.y !== 50) v.y = c.y;
      if (Object.keys(v).length) n.doors[k] = v; else delete n.doors[k];
      try { await db.doc("site/texts").set(n); TEXTS = n; st.textContent = "Zapisano ✓"; } catch (e) { st.textContent = "Nie udało się zapisać — spróbuj jeszcze raz."; } }, now ? 0 : 500); };
    // drag to reframe: move object-position by the share of the overflowing side
    let drag = null;
    box.addEventListener("pointerdown", e => { if (e.button !== 0 || !img.naturalWidth) return; e.preventDefault(); box.setPointerCapture(e.pointerId);
      const bw = box.clientWidth, bh = box.clientHeight, sc = Math.max(bw / img.naturalWidth, bh / img.naturalHeight);
      drag = {x0: e.clientX, y0: e.clientY, cx: c.x ?? 50, cy: c.y ?? 50, ox: img.naturalWidth * sc - bw, oy: img.naturalHeight * sc - bh}; box.classList.add("dragging"); });
    box.addEventListener("pointermove", e => { if (!drag) return;
      const cl = v => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
      if (drag.ox > 1) c.x = cl(drag.cx - (e.clientX - drag.x0) / drag.ox * 100);
      if (drag.oy > 1) c.y = cl(drag.cy - (e.clientY - drag.y0) / drag.oy * 100);
      img.style.objectPosition = doorPos(c); });
    const end = () => { if (!drag) return; drag = null; box.classList.remove("dragging"); st.textContent = "Zapisuję…"; save(true); };
    box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
    $("#d-a").addEventListener("input", e => { c.author = e.target.value.trim(); $("#d-cr").hidden = !c.author; $("#d-cr").textContent = "fot. " + c.author; st.textContent = ""; save(); });
    $("#d-f").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return;
      if (tooBig(f)) { st.textContent = `Plik większy niż ${MAX_MB} MB.`; return; }
      st.textContent = "Wysyłam…";
      try { const r = await assets.upload(await shrink(f)); c = {id: r.id, author: c.author}; img.src = urlOf(r.id); img.style.objectPosition = doorPos(c);
        $("#d-auto").hidden = false; info(); save(true); }
      catch (err) { st.textContent = "Nie udało się: " + upErr(err) + "."; } });
    $("#d-auto").addEventListener("click", () => { c = {}; $("#d-a").value = ""; $("#d-cr").hidden = true; img.src = doorAuto[k] || ""; img.style.objectPosition = doorPos(c);
      $("#d-auto").hidden = true; info(); st.textContent = "Zapisuję…"; save(true); });
  };
  const openTextEditor = gkey => {
    const g = gkey ? seriesList().find(x => x.key === gkey) : null, T = TEXTS || {}, ser = (T.series || {})[gkey] || {};
    openModal(`<h2>Edycja · ${g ? esc(g.name) : "strona główna"}</h2><div class="form one">
      ${g ? `<label>Pełna nazwa<input id="t-full" value="${esc(ser.full ?? g.full ?? "")}"></label><label>Opis edycji<textarea id="t-desc" rows="4">${esc(ser.desc || "")}</textarea></label>`
          : `<label>Nadtytuł<input id="t-kick" value="${esc(T.kick || "Dziennik klubowy")}"></label><label>Tytuł<input id="t-title" value="${esc(T.title || "AKŻ AGH")}"></label><label>Wstęp<textarea id="t-intro" rows="4">${esc(T.intro || "")}</textarea></label>`}
      <div class="row"><button type="button" class="btn" id="t-save">Zapisz</button><button type="button" class="btn ghost" data-mclose>Anuluj</button><span class="hint2" id="t-st" role="status"></span></div></div>`);
    $("#t-save").addEventListener("click", async () => { const n = JSON.parse(JSON.stringify(TEXTS || {}));
      if (g) { n.series = n.series || {}; n.series[gkey] = {full: $("#t-full").value.trim(), desc: $("#t-desc").value.trim()}; }
      else { n.kick = $("#t-kick").value.trim(); n.title = $("#t-title").value.trim(); n.intro = $("#t-intro").value.trim(); }
      try { await db.doc("site/texts").set(n); TEXTS = n; closeModal(); rerender(); } catch (e) { $("#t-st").textContent = "Nie udało się zapisać."; } });
  };
  stepsEl.addEventListener("click", e => {
    const up = e.target.closest("[data-up]"), ed = e.target.closest("[data-ed]"), te = e.target.closest("[data-te]");
    if (up) { const [vid, key] = up.dataset.up.split("|"); const V = ENT(vid); if (V) openUpload(V, key, keyLabel(V, key)); }
    if (ed) { const [vid, key] = ed.dataset.ed.split("|"); const V = VOY.find(v => v.id === vid); if (V) openEditor(V, key); }
    if (te) openTextEditor(te.dataset.te);
    const dr = e.target.closest("[data-door]"); if (dr) openDoorImg(dr.dataset.door);
    const po = e.target.closest("[data-ports]");
    if (po) { const V = VOY.find(v => v.id === po.dataset.ports); if (V) openPorts(V.id); }
    const bo = e.target.closest("[data-board]");
    if (bo) { const [vid, key] = bo.dataset.board.split("|"); const V = ENT(vid); if (V) openBoard(V, key); }
  });

  // ---- port editor: drag a port on the map, click "wskaż na mapie" then the map, or type coordinates ----
  const portDoc = name => { let h = 5381; for (const ch of name) h = (h * 33 + ch.codePointAt(0)) >>> 0;
    return (fold(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "port") + "-" + h.toString(36); };
  let portEdit = null;
  // redraw the current voyage's track and ports in place (no camera move); hops keep their length, so slide steps stay valid
  const redraw = () => { if (!S || (mode !== "archive" && mode !== "present")) return;
    const Vs = S.Vs.map(v => VOY.find(x => x.id === v.id)).filter(Boolean); if (Vs.length !== S.Vs.length) return;
    S = flatten(Vs);
    map.getSource("wake").setData(S.all.length > 1 ? {type: "Feature", geometry: {type: "LineString", coordinates: S.all}} : empty);
    map.getSource("plan").setData({type: "FeatureCollection", features: parts(S).map(c => ({type: "Feature", geometry: {type: "LineString", coordinates: c}}))});
    setPorts(portsOf(Vs), anchorsOf(Vs)); if (S.all.length > 1) paint(curP); };
  const openPorts = vid => {
    if (portEdit || !db) return;
    portEdit = {vid, sel: null, marks: {}, pick: false};
    document.body.classList.add("pedit");
    const el = document.createElement("div"); el.className = "ped"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Poprawianie położenia portów");
    document.body.appendChild(el); portEdit.el = el;
    const V0 = () => VOY.find(v => v.id === vid);
    const num = v => parseFloat(String(v).replace(",", ".").replace(/[^0-9.\-]/g, ""));
    const fmtC = (lon, lat) => [lat, lon].map(x => (+x).toFixed(5));
    const panel = () => { const V = V0(); if (!V) return; const n = portEdit.sel, c = n ? V.ports[n] : null, o = n ? (V.portsOrig || {})[n] : null;
      el.innerHTML = `<div class="ped-h"><b>Popraw położenie portów</b><span>${esc(vt(V))}</span><button type="button" class="btn sm" id="ped-x">Gotowe</button></div>
        ${!n ? `<p class="hint2">Przeciągnij port na mapie w dobre miejsce albo kliknij go, żeby wpisać współrzędne lub wskazać miejsce kliknięciem. Zmiana dotyczy tego portu we wszystkich wyprawach${editOn() ? "" : " i od razu widzą ją wszyscy"}.</p>`
        : `<div class="ped-p"><b>${esc(n)}</b>${isMoved(n) ? `<small>poprawiony</small>` : ""}</div>
          <div class="ped-f"><label>Szerokość (N +, S −)<input id="ped-lat" inputmode="decimal" value="${fmtC(c[0], c[1])[0]}"></label>
          <label>Długość (E +, W −)<input id="ped-lon" inputmode="decimal" value="${fmtC(c[0], c[1])[1]}"></label></div>
          <div class="row"><button type="button" class="btn sm" id="ped-save">Zapisz współrzędne</button>
          <button type="button" class="btn ghost sm" id="ped-pick">${portEdit.pick ? "Kliknij na mapie… (Esc anuluje)" : "Wskaż na mapie"}</button>
          ${isMoved(n) && o ? `<button type="button" class="btn ghost sm" id="ped-reset">Przywróć pierwotne</button>` : ""}
          <button type="button" class="btn ghost sm" id="ped-un">Inny port</button></div>`}
        <p class="hint2" id="ped-s" role="status">${esc(portEdit.msg || "")}</p>`;
      el.querySelector("#ped-x").onclick = closePorts;
      if (!n) return;
      el.querySelector("#ped-save").onclick = () => { const la = num(el.querySelector("#ped-lat").value), lo = num(el.querySelector("#ped-lon").value);
        if (!(la >= -85 && la <= 85 && lo >= -180 && lo <= 180)) { el.querySelector("#ped-s").textContent = "Sprawdź współrzędne: szerokość od −85 do 85, długość od −180 do 180."; return; }
        savePort(n, lo, la); };
      el.querySelector("#ped-pick").onclick = () => { portEdit.pick = !portEdit.pick; map.getCanvas().style.cursor = portEdit.pick ? "crosshair" : ""; panel(); };
      el.querySelector("#ped-un").onclick = () => { portEdit.sel = null; portEdit.pick = false; map.getCanvas().style.cursor = ""; marks(); panel(); };
      const rs = el.querySelector("#ped-reset"); if (rs) rs.onclick = () => savePort(n, o[0], o[1]);
    };
    const marks = () => { const V = V0(); if (!V) return;
      Object.values(portEdit.marks).forEach(m => m.remove()); portEdit.marks = {};
      for (const [n, c] of Object.entries(V.ports)) {
        const d = document.createElement("button"); d.type = "button"; d.className = "pmk" + (n === portEdit.sel ? " sel" : "") + (isMoved(n) ? " fixed" : "");
        d.innerHTML = `<i></i><span>${esc(n)}</span>`; d.setAttribute("aria-label", "Port " + n + (n === portEdit.sel ? ", wybrany" : ""));
        const m = new maplibregl.Marker({element: d, draggable: true, anchor: "left", offset: [-10, 0]}).setLngLat(c).addTo(map);
        d.addEventListener("click", e => { e.stopPropagation(); portEdit.sel = n; portEdit.pick = false; map.getCanvas().style.cursor = ""; marks(); panel(); });
        m.on("dragstart", () => { portEdit.sel = n; d.classList.add("sel"); });
        m.on("dragend", () => { const p = m.getLngLat(); portEdit.sel = n; savePort(n, p.lng, p.lat); });
        portEdit.marks[n] = m; }
    };
    const isMoved = n => { const V = V0(), f = PORTFIX[n], o = V && (V.portsOrig || {})[n]; return !!f && !(o && Math.abs(o[0] - f.lon) < 1e-5 && Math.abs(o[1] - f.lat) < 1e-5); };
    const savePort = async (n, lon, lat) => { const st = () => el.querySelector("#ped-s");
      portEdit.pick = false; map.getCanvas().style.cursor = "";
      try { await db.doc("ports/" + portDoc(n)).set({name: n, lon: +(+lon).toFixed(5), lat: +(+lat).toFixed(5), t: new Date().toISOString(), by: uid || null});
        PORTFIX[n] = {name: n, lon: +lon, lat: +lat, t: new Date().toISOString()}; rebuild(); redraw(); marks(); panel();
        portEdit.msg = "Zapisano: " + n; if (st()) st().textContent = portEdit.msg; }
      catch (e) { portEdit.msg = e.status === 403 ? "Tryb otwarty się skończył — nie zapisano." : "Nie udało się zapisać — spróbuj jeszcze raz."; if (st()) st().textContent = portEdit.msg; marks(); }
    };
    const onMap = e => { if (!portEdit || !portEdit.pick || !portEdit.sel) return; savePort(portEdit.sel, e.lngLat.lng, e.lngLat.lat); };
    const onKey = e => { if (e.key === "Escape" && portEdit) { if (portEdit.pick) { portEdit.pick = false; map.getCanvas().style.cursor = ""; panel(); } else closePorts(); } };
    map.on("click", onMap); document.addEventListener("keydown", onKey);
    portEdit.off = () => { map.off("click", onMap); document.removeEventListener("keydown", onKey); };
    portEdit.sync = () => { redraw(); marks(); panel(); };
    const V = V0(), pts = Object.values(V.ports);
    if (pts.length) map.fitBounds(bounds(pts), {padding: 80, maxZoom: 9, duration: reduce ? 0 : 800});
    marks(); panel();
  };
  const closePorts = () => { if (!portEdit) return; portEdit.off(); Object.values(portEdit.marks).forEach(m => m.remove());
    portEdit.el.remove(); map.getCanvas().style.cursor = ""; document.body.classList.remove("pedit"); portEdit = null; rerender(true); };

  // ---- board editor: a full-screen sheet, the same board scaled up; changes save themselves ----
  const openBoard = (V, key) => {
    if (boardEditing || !db) return;
    const id = boardId(V, key), cur = boardOf(V, key), A = slideAspect(key);
    const B = cur ? JSON.parse(JSON.stringify(cur)) : {v: 2, items: []};
    { const seen = new Set(); B.items = B.items.filter(it => it && !seen.has(it.id) && seen.add(it.id)); }   // a photo appears once on a board
    const removed = new Set();
    const drop = it => { removed.add(it.id); B.items = B.items.filter(x => x.id !== it.id); sel = null; };
    boardEditing = id;
    const el = document.createElement("div"); el.className = "bed"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Układanie zdjęć");
    el.innerHTML = `<div class="bed-bar">
        <div class="bed-t"><b>Układanie zdjęć</b><span>${esc(vt(V))} · ${esc(keyLabel(V, key))}</span></div>
        <label class="btn sm filebtn">Dodaj zdjęcia<input type="file" accept="image/*" multiple hidden id="bed-f"></label>
        <input id="bed-a" placeholder="Autor zdjęć (opcjonalnie)" maxlength="80" aria-label="Autor dodawanych zdjęć">
        <label class="chk bchk"><input type="checkbox" id="bed-k"> Do konkursu</label>
        <span class="bed-sel" hidden><button type="button" data-a="front">Na wierzch</button><button type="button" data-a="back">Na spód</button>
          <button type="button" data-a="l" aria-label="Obróć w lewo">↺</button><button type="button" data-a="r" aria-label="Obróć w prawo">↻</button>
          <input id="bed-au" maxlength="80" placeholder="Autor tego zdjęcia" aria-label="Autor zaznaczonego zdjęcia">
          <label class="chk bchk"><input type="checkbox" id="bed-ic"> W konkursie</label>
          <button type="button" data-a="del" class="del">Usuń${editOn() ? " (do kosza)" : ""}</button>
          ${editOn() ? `<select id="bed-mv" aria-label="Przenieś zaznaczone zdjęcie na inny slajd"><option value="">Przenieś na slajd…</option>
            ${slideKeys(V).filter(k => k !== key).map(k => `<option value="${esc(k)}">${esc(keyLabel(V, k))}</option>`).join("")}</select>` : ""}</span>
        <span id="bed-s" class="hint2" role="status"></span>
        <button type="button" class="btn sm" id="bed-x">Gotowe</button></div>
      <div class="bed-scroll">${editOn() ? `<div class="bed-tray" id="bed-tray"></div>` : ""}<div class="bed-board" id="bed-b"></div>
        <p class="bed-help">Przeciągnij zdjęcie, aby je przesunąć; uchwyt w prawym dolnym rogu zmienia rozmiar. Strzałki przesuwają, Delete usuwa.
        ${editOn() ? "Zmiany zapisują się same." : "Zmiany zapisują się same i od razu widzą je wszyscy."}</p></div>`;
    document.body.appendChild(el); document.body.classList.add("bed-open");
    const board = el.querySelector("#bed-b"), st = el.querySelector("#bed-s"), selBar = el.querySelector(".bed-sel");
    let sel = null, drag = null, saveT = null, saving = Promise.resolve();
    const W = () => board.clientWidth, H = () => board.clientHeight;
    // a box for a photo of aspect ar: 40% of the board width, at most 60% of its height
    const boxFor = ar => { let pw = 0.4 * W(), ph = pw * ar; if (ph > 0.6 * H()) { ph = 0.6 * H(); pw = ph / ar; } return {w: pw / W(), h: ph / H()}; };
    const draw = () => {
      const sc = el.querySelector(".bed-scroll"), tr = el.querySelector("#bed-tray"), trH = tr && tr.innerHTML ? tr.offsetHeight + 12 : 0;
      const avail = Math.max(280, Math.min(sc.clientWidth - 32, (sc.clientHeight - 70 - trH) / A));
      board.style.width = avail + "px"; board.style.height = avail * A + "px";
      board.innerHTML = B.items.length ? [...B.items].sort((a, c) => (a.z || 0) - (c.z || 0)).map(it =>
        { const au = authorOf(V, it); return `<div class="bit${it.id === sel ? " sel" : ""}" data-id="${esc(it.id)}" style="${itemCss(it)}" tabindex="0" aria-label="Zdjęcie${au ? ", autor " + esc(au) : ""}">
          <img src="/_blob/${esc(it.id)}" alt="" draggable="false">${au ? `<span class="bcr">fot. ${esc(au)}</span>` : ""}<span class="rz" aria-hidden="true"></span></div>`; }).join("")
        : `<p class="bed-empty">Tablica jest pusta. Dodaj zdjęcia przyciskiem u góry — potem przeciągnij je, gdzie chcesz.</p>`;
      selBar.hidden = !sel; if (sel && item(sel) && document.activeElement !== auIn) auIn.value = authorOf(V, item(sel)); if (sel && item(sel)) icIn.checked = !!item(sel).contest;
    };
    // changes are written 0.7 s after the last edit; closing writes a pending change immediately
    const flush = () => { clearTimeout(saveT); saveT = null; saving = saving.then(async () => {
        const items = B.items.map(it => ({...it, x: +it.x.toFixed(4), y: +it.y.toFixed(4), w: +it.w.toFixed(4), h: +it.h.toFixed(4)}));
        try { await db.doc("canvas/" + id).set({v: 2, h: 1, items, updated: new Date().toISOString(), by: uid || null});
          CANVAS[id] = {v: 2, h: 1, items: JSON.parse(JSON.stringify(items))}; st.textContent = "Zapisano"; }
        catch (e) { st.textContent = e.status === 403 ? "Tryb otwarty się skończył — zmiany nie zostały zapisane." : e.status === 507 ? "Na serwerze skończyło się miejsce — nie zapisano." : "Nie udało się zapisać — spróbuj jeszcze raz."; }
      }); return saving; };
    const save = () => { clearTimeout(saveT); st.textContent = "Zapisuję…"; saveT = setTimeout(flush, 700); };
    const item = idv => B.items.find(it => it.id === idv);
    const auIn = el.querySelector("#bed-au");
    const select = idv => { sel = idv; board.querySelectorAll(".bit").forEach(n => n.classList.toggle("sel", n.dataset.id === idv)); selBar.hidden = !sel;
      const it = item(idv); if (it && document.activeElement !== auIn) auIn.value = authorOf(V, it); if (it) icIn.checked = !!it.contest; };
    const icIn = el.querySelector("#bed-ic");
    icIn.addEventListener("change", () => { const it = item(sel); if (!it) return;
      if (icIn.checked && !authorOf(V, it)) { icIn.checked = false; st.textContent = "Najpierw wpisz autora — zdjęcie bez autora nie może wziąć udziału w konkursie."; auIn.focus(); return; }
      if (icIn.checked) it.contest = true; else delete it.contest; save(); });
    // the author of the selected photo, shown on it as "fot. …"
    auIn.addEventListener("input", () => { const it = item(sel); if (!it) return; it.author = auIn.value.trim();
      const n = board.querySelector(`.bit[data-id="${CSS.escape(sel)}"]`); if (n) { let c = n.querySelector(".bcr");
        if (it.author) { if (!c) { c = document.createElement("span"); c.className = "bcr"; n.insertBefore(c, n.querySelector(".rz")); } c.textContent = "fot. " + it.author; } else if (c) c.remove(); }
      save(); });
    board.addEventListener("pointerdown", e => {
      const n = e.target.closest(".bit"); if (!n) { select(null); return; }
      e.preventDefault(); select(n.dataset.id); n.focus({preventScroll: true});
      const it = item(n.dataset.id); n.setPointerCapture(e.pointerId);
      drag = {n, it, mode: e.target.classList.contains("rz") ? "size" : "move", x: e.clientX, y: e.clientY, o: {...it}, par: (it.h * H()) / (it.w * W())};
    });
    board.addEventListener("pointermove", e => { if (!drag) return; const {n, it, o} = drag, dx = (e.clientX - drag.x) / W(), dy = (e.clientY - drag.y) / H();
      if (drag.mode === "move") { it.x = o.x + dx; it.y = o.y + dy; }
      else { // resize from the corner keeping the box's shape on screen, and inside the board
        let w = Math.max(0.04, o.w + dx), h = w * W() * drag.par / H(); const k = Math.min(1, (1 - it.x) / w, (1 - it.y) / h); it.w = w * k; it.h = h * k; }
      fitItem(it);
      n.style.cssText = itemCss(it); });
    const end = () => { if (drag) { drag = null; save(); } };
    board.addEventListener("pointerup", end); board.addEventListener("pointercancel", end);
    // selected photo: order, rotation, removal
    selBar.addEventListener("click", e => { const a = e.target.dataset.a, it = item(sel); if (!a || !it) return;
      const zs = B.items.map(x => x.z || 0);
      if (a === "front") it.z = Math.max(...zs) + 1; if (a === "back") it.z = Math.min(...zs) - 1;
      if (a === "l" || a === "r") it.rot = ((it.rot || 0) + (a === "l" ? -5 : 5)) % 360;
      if (a === "del") { drop(it); drawTray(); }
      draw(); save(); });
    const keys = e => { if (e.key === "Escape") { close(); return; }
      const it = item(sel); if (!it || e.target.tagName === "INPUT") return;
      const d = e.shiftKey ? 0.05 : 0.01, mv = {ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d]}[e.key];
      if (mv) { e.preventDefault(); it.x += mv[0]; it.y += mv[1]; fitItem(it); draw(); save(); }
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); drop(it); drawTray(); draw(); save(); } };
    document.addEventListener("keydown", keys);
    // add photos: they land in a cascade where the board is currently scrolled to
    el.querySelector("#bed-f").addEventListener("change", async e => {
      const all = [...e.target.files], author = el.querySelector("#bed-a").value.trim(), contest = el.querySelector("#bed-k").checked; e.target.value = "";
      if (contest && !author) { st.textContent = "Wpisz autora zdjęć — bez tego nie mogą wziąć udziału w konkursie."; el.querySelector("#bed-a").focus(); return; }
      const big = all.filter(tooBig), files = all.filter(f => !tooBig(f)); if (big.length) st.textContent = bigNote(big);
      let k = 0;
      for (const f of files) {
        st.textContent = bigNote(big) + `Wysyłam ${k + 1} z ${files.length}…`;
        try {
          const blob = await shrink(f); const bmp = await createImageBitmap(blob).catch(() => null);
          const ar = bmp ? bmp.height / bmp.width : 0.75; const r = await assets.upload(blob);
          const it = {id: r.id, t: new Date().toISOString(), x: 0.04 + (k % 6) * 0.08, y: 0.04 + (k % 6) * 0.06, ...boxFor(ar), ar: +ar.toFixed(4),
            z: Math.max(0, ...B.items.map(x => x.z || 0)) + 1, author: author || undefined, ...(contest ? {contest: true} : {}), by: uid || undefined};
          if (!item(it.id)) B.items.push(fitItem(it)); removed.delete(it.id); sel = it.id; k++; draw();
        } catch (err) { st.textContent = err.status === 507 ? "Na serwerze skończyło się miejsce — zdjęcie nie zostało zapisane." : err.status === 415 ? "To nie jest zdjęcie JPG, PNG, WebP ani GIF: " + f.name : err.status === 413 ? `Plik większy niż ${MAX_MB} MB: ` + f.name : "Nie udało się wysłać: " + f.name; }
      }
      if (k) save();
    });
    let closing = false;
    const close = async () => { if (closing) return; closing = true;
      document.removeEventListener("keydown", keys); removeEventListener("resize", draw);
      await (saveT ? flush() : saving); el.remove(); document.body.classList.remove("bed-open"); boardEditing = null; rerender(true); };
    el.querySelector("#bed-x").addEventListener("click", close);
    const topZ = items => Math.max(0, ...items.map(x => x.z || 0)) + 1;
    // admin: move the selected photo to another slide's board (added there first, then removed here: never lost)
    const mv = el.querySelector("#bed-mv");
    if (mv) mv.addEventListener("change", async () => { const key2 = mv.value, it = item(sel); mv.value = ""; if (!key2 || !it) return;
      const tid = boardId(V, key2), T = normBoard(CANVAS[tid]) || {v: 2, items: []}, n = T.items.length;
      const moved = fitItem({...it, x: 0.04 + (n % 6) * 0.08, y: 0.04 + (n % 6) * 0.06, z: topZ(T.items), rot: it.rot || 0});
      st.textContent = "Przenoszę…";
      try { await db.doc("canvas/" + tid).set({v: 2, h: 1, items: [...T.items, moved], updated: new Date().toISOString(), by: uid || null});
        CANVAS[tid] = {v: 2, h: 1, items: [...T.items, moved]};
        B.items = B.items.filter(x => x !== it); sel = null; draw(); await flush(); drawTray();
        st.textContent = "Przeniesiono na: " + keyLabel(V, key2); }
      catch (e) { st.textContent = "Nie udało się przenieść — zdjęcie zostaje tutaj."; } });
    // admin: photos of this voyage still waiting in the review queue, one click puts them on this board
    const tray = el.querySelector("#bed-tray");
    const drawTray = () => { if (!tray) return; const onBoard = new Set(B.items.map(x => x.id)), q = pendingFor(V).filter(x => !onBoard.has(x.id) && !removed.has(x.id));
      tray.innerHTML = q.length ? `<span>Czekają na wybór (${q.length}) — kliknij, aby dodać na tę tablicę:</span>${q.map(x =>
        `<button type="button" data-q="${esc(x.id)}" title="${esc([keyLabel(V, x.key), x.author && "fot. " + x.author, x.contest && "zgłoszone do konkursu"].filter(Boolean).join(" · "))}"><img src="/_blob/${esc(x.id)}" alt="Zdjęcie z kolejki${x.author ? ", autor " + esc(x.author) : ""}"></button>`).join("")}` : ""; };
    const adding = new Set();
    if (tray) tray.addEventListener("click", e => { const b = e.target.closest("[data-q]"); if (!b) return; const q = SUBS.find(x => x.id === b.dataset.q); if (!q) return;
      // a second click while the picture is still loading must not add it twice
      if (adding.has(q.id) || item(q.id)) return; adding.add(q.id); b.disabled = true;
      const img = new Image(); img.onerror = () => { adding.delete(q.id); b.disabled = false; };
      img.onload = () => { adding.delete(q.id); if (item(q.id)) return; const ar = img.naturalHeight / img.naturalWidth || 0.75, n = B.items.length;
        B.items.push(fitItem({id: q.id, t: new Date().toISOString(), x: 0.04 + (n % 6) * 0.08, y: 0.04 + (n % 6) * 0.06, ...boxFor(ar), ar: +ar.toFixed(4),
          z: topZ(B.items), author: q.author || undefined, ...(q.contest ? {contest: true} : {}), by: uid || undefined}));
        sel = q.id; draw(); drawTray(); save(); }; img.src = "/_blob/" + q.id; });
    drawTray(); draw();
    addEventListener("resize", draw); draw();
  };

  // ================= CLUB EVENTS: no map, just events and their photos =================
  // events/<id>: {type, name, start, end, place, desc}. Photos of an event live on one board, canvas/<id>__main, shown as a gallery.
  const EKEY = "main";
  const setNoMap = on => { if (document.body.classList.contains("nomap") === on) return; document.body.classList.toggle("nomap", on); if (!on) requestAnimationFrame(() => map.resize()); };
  const etName = k => (((TEXTS.etypes || {})[k] || {}).name) || (ETYPES.find(t => t.key === k) || {}).name || k;
  const etDesc = k => ((TEXTS.etypes || {})[k] || {}).desc || "";
  const evsOf = k => EVT.filter(e => e.type === k);
  const typePhotos = k => [...evsOf(k), typeEv(k)].reduce((n, E) => n + galItems(E).length, 0);
  const typeCover = k => [...evsOf(k), typeEv(k)].map(evCover).find(Boolean);
  const galItems = E => ((boardOf(E, EKEY) || {items: []}).items).slice().sort((a, b) => (a.z || 0) - (b.z || 0));
  const evCover = E => { const it = galItems(E)[0]; return it ? "/_blob/" + it.id : null; };
  const nZdj = n => `${n} ${plural(n, "zdjęcie", "zdjęcia", "zdjęć")}`;
  const AWARD = {best: "Najlepsze zdjęcie", honor: "Wyróżnienie"};
  const awardTag = id => AWARDS[id] && AWARD[AWARDS[id]] ? `<span class="award${AWARDS[id] === "best" ? " best" : ""}">${AWARDS[id] === "best" ? "🏆 " : ""}${esc(AWARD[AWARDS[id]])}</span>` : "";
  // justified rows without any script: each photo grows in proportion to its width/height, so a row keeps one height
  const galHtml = (E, items, opts = {}) => (opts.h = opts.h || 260, 0) || items.length ? `<div class="gal${opts.manage ? " manage" : ""}">${items.map(it => { const au = E ? authorOf(E, it) : it.author || "", ar = it.ar > 0.2 && it.ar < 5 ? it.ar : 0.75, r = (1 / ar).toFixed(3);
      return `<div class="gi${opts.sel === it.id ? " sel" : ""}" data-gid="${esc(it.id)}" style="flex:${r} 1 ${Math.round((opts.h || 210) / ar)}px;aspect-ratio:${r}">
        <button type="button" class="gb" aria-label="${opts.manage ? "Zaznacz zdjęcie" : "Powiększ zdjęcie"}${au ? ", fot. " + esc(au) : ""}"><img loading="lazy" src="/_blob/${esc(it.id)}" alt="" data-credit="${esc(au)}"></button>
        ${au ? `<span class="bcr">fot. ${esc(au)}</span>` : ""}${awardTag(it.id)}${it.contest && !AWARDS[it.id] && (opts.manage || opts.flags) ? `<span class="cflag">w konkursie</span>` : ""}${opts.extra ? opts.extra(it) : ""}</div>`; }).join("")}</div>`
    : `<p class="hint2 galempty">${opts.empty || "Nie ma tu jeszcze zdjęć."}</p>`;
  const evMeta = E => [etName(E.type), dates(E), E.place].filter(Boolean).join(" · ");

  const showLanding = () => {
    mode = "landing"; stopStory(); navMode("landing");
    const t = totals(VOY), nPhotos = allEv().reduce((n, E) => n + galItems(E).length, 0), lastE = allEv().find(evCover), nC = contestEntries().length;
    stepsEl.innerHTML = `<section class="step landing"><div class="kick">${esc(TEXTS.kick || "Dziennik klubowy")}</div><h1>${esc(TEXTS.title || "AKŻ AGH")}</h1>${TEXTS.intro ? `<p class="sub">${esc(TEXTS.intro)}</p>` : ""}
      ${editOn() ? `<div class="stools"><button type="button" class="tbtn ed" data-te="">Edytuj teksty</button></div>` : ""}
      <div class="doors">
        <a class="door" href="#rejsy">${doorPic("rejsy", VOY[0] ? coverOf(VOY[0], 0) : PH(0))}<span class="in"><span class="kick">${nRejs(t.legs)} · ${fmt(t.nm)} Mm</span><b>Rejsy morskie</b>
          <span class="full">Mapa wypraw, trasy, jachty i zdjęcia z rejsów</span></span></a>
        <a class="door" href="#wydarzenia">${doorPic("wydarzenia", lastE ? evCover(lastE) : PH(7))}<span class="in"><span class="kick">${EVT.length} ${plural(EVT.length, "wydarzenie", "wydarzenia", "wydarzeń")} · ${nZdj(nPhotos)}</span><b>Inne wydarzenia</b>
          <span class="full">${ETYPES.slice(0, 5).map(x => esc(etName(x.key))).join(", ")} i inne — zdjęcia z życia klubu</span></span></a>
      </div>
      ${editOn() ? `<div class="stools"><button type="button" class="tbtn ed" data-door="rejsy">Zmień zdjęcie „Rejsy morskie”</button><button type="button" class="tbtn ed" data-door="wydarzenia">Zmień zdjęcie „Inne wydarzenia”</button></div>` : ""}
      <a class="contestbar" href="#konkurs"><b>🏆 Konkurs fotograficzny</b><span>${nC ? nZdj(nC) + " w konkursie" : "Dodając zdjęcie, zaznacz „Chcę wziąć udział w konkursie”"}</span></a>
    </section>`;
    scrollTo(0, 0);
  };
  const showEvents = () => {
    mode = "events"; stopStory(); navMode("events"); setNoMap(true); homebtn.textContent = "← Strona główna"; homebtn.dataset.to = "";
    stepsEl.innerHTML = `<section class="step evhome"><div class="kick">${esc(TEXTS.title || "AKŻ AGH")}</div><h1>Wydarzenia klubowe</h1>
      <p class="sub">Zdjęcia z wydarzeń klubu. Wybierz rodzaj wydarzenia, potem edycję — przy każdej możesz dodać swoje zdjęcia.</p>
      ${editOn() ? `<div class="stools"><a class="tbtn ed" href="#admin" data-atab="events">Dodaj wydarzenie</a></div>` : ""}
      <div class="series">${ETYPES.map(x => { const Es = evsOf(x.key), c = typeCover(x.key), n = typePhotos(x.key);
        return `<a class="stile${Es.length || n ? "" : " quiet"}" href="#wydarzenia-${x.key}">${c ? `<img src="${c}" alt="" loading="lazy">` : `<span class="noimg" aria-hidden="true"></span>`}
          <span class="in"><span class="kick">${Es.length ? `${Es.length} ${plural(Es.length, "edycja", "edycje", "edycji")}` : "wspólna galeria"}</span><b>${esc(etName(x.key))}</b>
          <span class="sline">${n ? nZdj(n) : "bez zdjęć — dodaj pierwsze"}</span></span></a>`; }).join("")}</div></section>`;
    scrollTo(0, 0);
  };
  const showEtype = k => {
    if (!evsOf(k).length) return showEvent(typeEv(k));
    mode = "etype"; stopStory(); navMode("events"); setNoMap(true); homebtn.textContent = "← Wydarzenia klubowe"; homebtn.dataset.to = "wydarzenia";
    const Es = evsOf(k);
    stepsEl.innerHTML = `<section class="step evhome"><div class="kick">Wydarzenia klubowe</div><h1>${esc(etName(k))}</h1>${etDesc(k) ? `<p class="desc">${esc(etDesc(k))}</p>` : ""}
      ${editOn() ? `<div class="stools"><button type="button" class="tbtn ed" data-tet="${k}">Edytuj nazwę i opis</button><a class="tbtn ed" href="#admin" data-atab="events" data-newtype="${k}">Dodaj edycję</a></div>` : ""}
      ${Es.length ? `<div class="evlist">${Es.map(E => { const items = galItems(E), c = evCover(E);
        return `<a class="evcard" href="#wydarzenie-${encodeURIComponent(E.id)}">${c ? `<img src="${c}" alt="" loading="lazy">` : `<span class="noimg" aria-hidden="true"></span>`}
          <span class="in"><span class="kick">${esc([dates(E), E.place].filter(Boolean).join(" · ") || "data nieznana")}</span><b>${esc(vt(E))}</b><span class="sline">${items.length ? nZdj(items.length) : "bez zdjęć — dodaj pierwsze"}</span></span></a>`; }).join("")}
        ${(() => { const G = typeEv(k), n = galItems(G).length, c = evCover(G); return `<a class="evcard general" href="#wydarzenie-${G.id}">${c ? `<img src="${c}" alt="" loading="lazy">` : `<span class="noimg" aria-hidden="true"></span>`}
          <span class="in"><span class="kick">bez konkretnej edycji</span><b>Inne zdjęcia</b><span class="sline">${n ? nZdj(n) : "wspólna galeria — dodaj zdjęcia"}</span></span></a>`; })()}</div>`
        : `<p class="hint2">Nie ma jeszcze żadnej edycji.${editOn() ? " Dodaj ją w panelu administratora (zakładka Wydarzenia)." : ""}</p>`}</section>`;
    scrollTo(0, 0);
  };

  // ---- one event: its photos as a gallery; adding photos like on a voyage slide; admins (and anyone in open mode) manage them ----
  let evManage = false, evSel = null, evSaveT = 0, evSaving = Promise.resolve(), evDraft = null;
  const evStatus = t => { const s = $("#ev-s"); if (s) s.textContent = t; };
  const saveGallery = (E, items, now = false) => { evDraft = {E, items}; clearTimeout(evSaveT); evStatus("Zapisuję…");
    const go = () => { const d = evDraft; evDraft = null; if (!d) return evSaving;
      evSaving = evSaving.then(async () => { const id = boardId(d.E, EKEY);
        const out = d.items.map((it, i) => ({...it, x: 0, y: 0, w: 0.3, h: +Math.min(1.5, 0.3 * (it.ar || 0.75)).toFixed(4), z: i + 1}));
        try { await db.doc("canvas/" + id).set({v: 2, h: 1, kind: "gallery", items: out, updated: new Date().toISOString(), by: uid || null}); CANVAS[id] = {v: 2, h: 1, kind: "gallery", items: out}; evStatus("Zapisano"); }
        catch (e) { evStatus(e.status === 403 ? "Tryb otwarty się skończył — zmiany nie zostały zapisane." : e.status === 507 ? "Na serwerze skończyło się miejsce — nie zapisano." : "Nie udało się zapisać — spróbuj jeszcze raz."); } });
      return evSaving; };
    if (now) return go(); evSaveT = setTimeout(go, 600); return evSaving; };
  const flushGallery = () => { clearTimeout(evSaveT); return evDraft ? saveGallery(evDraft.E, evDraft.items, true) : evSaving; };
  const newGalItem = (id, ar, author, contest) => ({id, t: new Date().toISOString(), ar: +(+ar || 0.75).toFixed(4), ...(author ? {author} : {}), ...(contest ? {contest: true} : {}), by: uid || undefined});
  const showEvent = (E, keepScroll) => {
    if (evDraft && evDraft.E.id !== E.id) flushGallery();
    const sameEv = mode === "event" && stepsEl.dataset.ev === E.id;
    const solo = E.general && !evsOf(E.type).length;
    mode = "event"; stopStory(); navMode("events"); homebtn.textContent = solo ? "← Wydarzenia klubowe" : "← " + etName(E.type); homebtn.dataset.to = solo ? "wydarzenia" : "wydarzenia-" + E.type;
    if (!sameEv) { evManage = false; evSel = null; }
    if (!canArrange()) evManage = false;
    const items = evDraft && evDraft.E.id === E.id ? evDraft.items : galItems(E), pend = editOn() ? pendingFor(E) : [];
    const y0 = scrollY; stepsEl.dataset.ev = E.id;
    const it = evManage && evSel ? items.find(x => x.id === evSel) : null;
    stepsEl.innerHTML = `<section class="step evpage"><div class="kick">${E.general ? "Wydarzenia klubowe" + (solo ? "" : " · " + esc(etName(E.type))) : esc(evMeta(E))}</div><h1>${E.general && !solo ? "Inne zdjęcia · " + esc(etName(E.type)) : esc(vt(E))}</h1>
      ${E.general ? (etDesc(E.type) ? `<p class="desc">${esc(etDesc(E.type))}</p>` : "") + `<p class="hint2">${solo ? "Wspólna galeria — nie ma jeszcze osobnych edycji." : "Zdjęcia, które nie należą do żadnej konkretnej edycji."}</p>` : E.desc ? `<p class="desc">${esc(E.desc)}</p>` : ""}
      <div class="stools">
        <button type="button" class="tbtn up" data-up="${esc(E.id)}|${EKEY}">📷 Dodaj zdjęcia</button>
        ${canArrange() && items.length ? `<button type="button" class="tbtn ${editOn() ? "ed" : "open"}" id="ev-man" aria-pressed="${evManage}">${evManage ? "Gotowe" : "Zarządzaj zdjęciami"}</button>` : ""}
        ${editOn() && !E.general ? `<button type="button" class="tbtn ed" data-eved="${esc(E.id)}">Edytuj wydarzenie</button>` : ""}
        ${editOn() && E.general ? `<button type="button" class="tbtn ed" data-tet="${E.type}">Edytuj nazwę i opis</button><a class="tbtn ed" href="#admin" data-atab="events" data-newtype="${E.type}">Dodaj edycję</a>` : ""}
        <span class="hint2" id="ev-s" role="status"></span></div>
      ${pend.length ? `<div class="evtray"><span>Czekają na wybór (${pend.length}) — kliknij zdjęcie, aby dodać je do galerii:</span>
        <div class="evq">${pend.map(x => `<button type="button" data-q="${esc(x.id)}" title="${esc([x.author && "fot. " + x.author, x.contest && "zgłoszone do konkursu", x.caption].filter(Boolean).join(" · "))}"><img src="/_blob/${esc(x.id)}" alt="Zdjęcie z kolejki${x.author ? ", autor " + esc(x.author) : ""}" loading="lazy">${x.contest ? `<i>konkurs</i>` : ""}</button>`).join("")}</div>
        <div class="row"><button type="button" class="btn sm" id="ev-qall">Dodaj wszystkie (${pend.length})</button></div></div>` : ""}
      ${evManage ? `<div class="evbar"${it ? "" : " hidden"}>
        <input id="ev-au" maxlength="80" placeholder="Autor zdjęcia" aria-label="Autor zaznaczonego zdjęcia" value="${it ? esc(authorOf(E, it)) : ""}">
        <label class="chk"><input type="checkbox" id="ev-c"${it && it.contest ? " checked" : ""}> W konkursie</label>
        <button type="button" class="btn ghost sm" data-ea="first">Na początek</button><button type="button" class="btn ghost sm" data-ea="up" aria-label="Wcześniej">←</button><button type="button" class="btn ghost sm" data-ea="down" aria-label="Później">→</button>
        ${editOn() ? `<select id="ev-mv" aria-label="Przenieś zaznaczone zdjęcie do innego wydarzenia"><option value="">Przenieś do…</option>${allEv().filter(x => x.id !== E.id).map(x => `<option value="${esc(x.id)}">${esc(x.general ? etName(x.type) + " · inne zdjęcia" : vt(x))}</option>`).join("")}</select>` : ""}
        <button type="button" class="btn ghost sm del" data-ea="del">Usuń${editOn() ? " (do kosza)" : ""}</button></div>
        <p class="hint2">Kliknij zdjęcie, aby je zaznaczyć. Zmiany zapisują się same${editOn() ? "" : " i od razu widzą je wszyscy"}.</p>` : ""}
      ${galHtml(E, items, {manage: evManage, sel: evSel, empty: "Nie ma tu jeszcze zdjęć — dodaj pierwsze przyciskiem „Dodaj zdjęcia”."})}
    </section>`;
    if (keepScroll) scrollTo(0, y0); else scrollTo(0, 0);
    const list = () => evDraft && evDraft.E.id === E.id ? evDraft.items : galItems(E).map(x => ({...x}));
    const man = $("#ev-man"); if (man) man.addEventListener("click", async () => { evManage = !evManage; evSel = null; if (!evManage) await flushGallery(); showEvent(E, true); });
    const gal = stepsEl.querySelector(".gal");
    if (gal) gal.addEventListener("click", e => { const g = e.target.closest(".gi"); if (!g) return;
      if (evManage) { evSel = evSel === g.dataset.gid ? null : g.dataset.gid; showEvent(E, true); return; }
      openLbFrom(gal, g); });
    if (evManage) {
      const cur = () => { const L = list(); return [L, L.findIndex(x => x.id === evSel)]; };
      const au = $("#ev-au"); if (au) au.addEventListener("input", () => { const [L, i] = cur(); if (i < 0) return; L[i].author = au.value.trim(); saveGallery(E, L);
        const n = gal.querySelector(`.gi[data-gid="${CSS.escape(evSel)}"]`); if (n) { let c = n.querySelector(".bcr"); if (L[i].author) { if (!c) { c = document.createElement("span"); c.className = "bcr"; n.appendChild(c); } c.textContent = "fot. " + L[i].author; } else if (c) c.remove(); } });
      const cc = $("#ev-c"); if (cc) cc.addEventListener("change", () => { const [L, i] = cur(); if (i < 0) return;
        if (cc.checked && !authorOf(E, L[i])) { cc.checked = false; evStatus("Najpierw wpisz autora — zdjęcie bez autora nie może wziąć udziału w konkursie."); return; }
        if (cc.checked) L[i].contest = true; else delete L[i].contest; saveGallery(E, L); showEvent(E, true); });
      stepsEl.querySelectorAll("[data-ea]").forEach(b => b.addEventListener("click", () => { const [L, i] = cur(); if (i < 0) return; const a = b.dataset.ea;
        if (a === "first") L.unshift(L.splice(i, 1)[0]);
        if (a === "up" && i > 0) [L[i - 1], L[i]] = [L[i], L[i - 1]];
        if (a === "down" && i < L.length - 1) [L[i + 1], L[i]] = [L[i], L[i + 1]];
        if (a === "del") { L.splice(i, 1); evSel = null; }
        saveGallery(E, L); showEvent(E, true); }));
      const mv = $("#ev-mv"); if (mv) mv.addEventListener("change", async () => { const T = allEv().find(x => x.id === mv.value), [L, i] = cur(); mv.value = ""; if (!T || i < 0) return;
        const moving = L[i], tid = boardId(T, EKEY), TL = galItems(T);
        try { evStatus("Przenoszę…"); if (!TL.some(x => x.id === moving.id)) { const out = [...TL, moving].map((x, k) => ({...x, x: 0, y: 0, w: 0.3, h: +Math.min(1.5, 0.3 * (x.ar || 0.75)).toFixed(4), z: k + 1}));
            await db.doc("canvas/" + tid).set({v: 2, h: 1, kind: "gallery", items: out, updated: new Date().toISOString(), by: uid || null}); CANVAS[tid] = {v: 2, h: 1, kind: "gallery", items: out}; }
          L.splice(i, 1); evSel = null; await saveGallery(E, L, true); evStatus("Przeniesiono do: " + vt(T)); showEvent(E, true); }
        catch (e) { evStatus("Nie udało się przenieść — zdjęcie zostaje tutaj."); } });
    }
    // admin: photos waiting in the queue for this event
    const addFromQueue = async ids => { const L = list(), have = new Set(L.map(x => x.id));
      for (const qid of ids) { const q = SUBS.find(x => x.id === qid); if (!q || have.has(qid)) continue; have.add(qid);
        const ar = await new Promise(ok => { const im = new Image(); im.onload = () => ok(im.naturalHeight / im.naturalWidth || 0.75); im.onerror = () => ok(0.75); im.src = "/_blob/" + qid; });
        L.push(newGalItem(qid, ar, q.author, q.contest)); }
      await saveGallery(E, L, true); showEvent(E, true); };
    stepsEl.querySelectorAll(".evq [data-q]").forEach(b => b.addEventListener("click", () => { b.disabled = true; addFromQueue([b.dataset.q]); }));
    const qa = $("#ev-qall"); if (qa) qa.addEventListener("click", () => { qa.disabled = true; addFromQueue(pend.map(x => x.id)); });
  };
  // event page "Dodaj zdjęcia" for admins and in open mode: straight into the gallery
  const uploadToGallery = async (E, files, author, contest, st, bar) => {
    const L = evDraft && evDraft.E.id === E.id ? evDraft.items : galItems(E).map(x => ({...x})); let n = 0;
    for (let i = 0; i < files.length; i++) { st(`Wysyłam ${i + 1} z ${files.length}…`); if (bar) bar(i / files.length);
      try { const blob = await shrink(files[i]), bmp = await createImageBitmap(blob).catch(() => null), r = await assets.upload(blob);
        if (!L.some(x => x.id === r.id)) { L.push(newGalItem(r.id, bmp ? bmp.height / bmp.width : 0.75, author, contest)); n++; } }
      catch (err) { st(err.status === 507 ? "Na serwerze skończyło się miejsce — zdjęcie nie zostało zapisane." : err.status === 415 ? "To nie jest zdjęcie JPG, PNG, WebP ani GIF: " + files[i].name : err.status === 413 ? `Plik większy niż ${MAX_MB} MB: ` + files[i].name : "Nie udało się wysłać: " + files[i].name); } }
    if (n) await saveGallery(E, L, true); return n; };

  // ---- photo contest: photos flagged contest:true on any board or gallery; admins give awards (site/contest {awards: {id: "best"|"honor"}}) ----
  const contestEntries = () => { const out = [], seen = new Set();
    for (const [bid, b] of Object.entries(CANVAS)) { const [vid, key] = keyOfBoard(bid), V = ENT(vid);
      for (const it of b.items || []) if (it && it.contest && !seen.has(it.id)) { seen.add(it.id); out.push({...it, author: V ? authorOf(V, it) : it.author || "", V, key}); } }
    return out.sort((a, b) => (AWARDS[b.id] === "best") - (AWARDS[a.id] === "best") || (!!AWARDS[b.id]) - (!!AWARDS[a.id]) || String(b.t || "").localeCompare(String(a.t || ""))); };
  const contestPending = () => SUBS.filter(s => s.contest && !REJECTED.includes(s.id) && !BIN.some(b => b.id === s.id) && !onSomeBoard(s.id));
  const whereOf = x => x.V ? (x.V.general ? etName(x.V.type) : x.V.isEvent ? vt(x.V) : vt(x.V) + " · " + keyLabel(x.V, x.key)) : "";
  const contestHtml = admin => { const E = contestEntries(), wins = E.filter(x => AWARDS[x.id]);
    const extra = x => `<span class="gwhere">${esc(whereOf(x))}</span>${admin ? `<select class="awsel" data-aw="${esc(x.id)}" aria-label="Nagroda dla zdjęcia"><option value="">bez nagrody</option>${Object.entries(AWARD).map(([k, v]) => `<option value="${k}"${AWARDS[x.id] === k ? " selected" : ""}>${v}</option>`).join("")}</select>` : ""}`;
    return `${wins.length ? `<h2 class="sec">Nagrodzone</h2>${galHtml(null, wins, {extra, h: 300})}` : ""}
      <h2 class="sec">${E.length ? `Zgłoszone zdjęcia (${E.length})` : "Zgłoszone zdjęcia"}</h2>${galHtml(null, E, {extra, empty: "Nikt jeszcze nie zgłosił zdjęcia. Dodając zdjęcia, zaznacz „Chcę wziąć udział w konkursie”."})}`; };
  const wireContest = root => {
    root.querySelectorAll(".gal").forEach(g => g.addEventListener("click", e => { if (e.target.closest("select")) return; const gi = e.target.closest(".gi"); if (gi) openLbFrom(g, gi); }));
    root.querySelectorAll("[data-aw]").forEach(s => s.addEventListener("change", async () => { const n = {...AWARDS}; if (s.value) n[s.dataset.aw] = s.value; else delete n[s.dataset.aw];
      try { await db.doc("site/contest").set({awards: n, updated: new Date().toISOString()}); AWARDS = n; if (mode === "contest") showContest(); else renderContestAdmin(); }
      catch (e) { s.value = AWARDS[s.dataset.aw] || ""; } })); };
  const showContest = () => {
    mode = "contest"; stopStory(); navMode("events"); setNoMap(true); homebtn.textContent = "← Strona główna"; homebtn.dataset.to = "";
    stepsEl.innerHTML = `<section class="step evpage contest"><div class="kick">${esc(TEXTS.title || "AKŻ AGH")}</div><h1>Konkurs fotograficzny</h1>
      <p class="sub">${esc(TEXTS.contest || "Zdjęcia z rejsów i wydarzeń klubowych, których autorzy zgłosili je do konkursu. Najlepsze dostaną nagrodę.")}</p>
      <p class="hint2">Aby zgłosić zdjęcie, dodaj je przy rejsie albo wydarzeniu i zaznacz „Chcę wziąć udział w konkursie”. Zdjęcie trafi tu, gdy administrator umieści je na stronie.</p>
      ${editOn() ? `<div class="stools"><button type="button" class="tbtn ed" data-tec="1">Edytuj opis konkursu</button></div>` : ""}
      ${contestHtml(editOn())}</section>`;
    wireContest(stepsEl); scrollTo(0, 0);
  };
  const renderContestAdmin = () => { const el = $("#a-contest"); if (!el) return; const P = contestPending();
    el.innerHTML = `<p class="hint2">Zdjęcia trafiają do konkursu, gdy autor zaznaczy to przy dodawaniu (albo administrator przy zdjęciu w edytorze) i zdjęcie jest na stronie.
      ${P.length ? ` <b>${nZdj(P.length)} ${plural(P.length, "zgłoszone czeka", "zgłoszone czekają", "zgłoszonych czeka")} na wybór</b> — znajdziesz je w zakładce „Zdjęcia”, oznaczone „konkurs”.` : ""}
      <a href="#konkurs">Publiczna strona konkursu</a></p>${contestHtml(true)}`;
    wireContest(el); syncTabs(); };

  // ---- lightbox with previous / next over the photos of one board or gallery ----
  let lbList = [], lbIdx = 0;
  const lbShow = () => { const x = lbList[lbIdx]; if (!x) return; lbi.src = x.src; $("#lbc").textContent = x.credit ? "fot. " + x.credit : "";
    $("#lbp").hidden = $("#lbn").hidden = lbList.length < 2; };
  const openLbFrom = (container, el) => { const els = [...container.querySelectorAll("img")];
    lbList = els.map(im => ({src: im.src, credit: im.dataset.credit || ""})); lbIdx = Math.max(0, els.indexOf(el.querySelector("img"))); lbShow(); lb.classList.add("open"); $("#lbx").focus(); };
  const lbStep = d => { if (lbList.length < 2) return; lbIdx = (lbIdx + d + lbList.length) % lbList.length; lbShow(); };
  $("#lbp").addEventListener("click", e => { e.stopPropagation(); lbStep(-1); }); $("#lbn").addEventListener("click", e => { e.stopPropagation(); lbStep(1); });
  addEventListener("keydown", e => { if (!lb.classList.contains("open")) return; if (e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); lbStep(-1); } if (e.key === "ArrowRight") { e.preventDefault(); e.stopImmediatePropagation(); lbStep(1); } }, true);

  // ---- admin: events ----
  const evSlug = s => fold(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const openEventEditor = (E, typeKey) => {
    const y = new Date().getFullYear();
    openModal(`<h2>${E ? "Edytuj wydarzenie" : "Nowe wydarzenie"}</h2><form id="evf" class="form one" novalidate>
      <label>Rodzaj<select id="ev-t">${ETYPES.map(x => `<option value="${x.key}"${(E ? E.type : typeKey) === x.key ? " selected" : ""}>${esc(etName(x.key))}</option>`).join("")}</select></label>
      <label>Nazwa <span class="opt">(opcjonalnie — domyślnie rodzaj i rok, np. „WRM ${y}”)</span><input id="ev-n" maxlength="100" value="${E ? esc(E.name) : ""}"></label>
      <div class="row2"><label>Od<input id="ev-a" type="date" value="${E && E.start ? E.start.slice(0, 10) : ""}"></label><label>Do <span class="opt">(opcjonalnie)</span><input id="ev-b" type="date" value="${E && E.end ? E.end.slice(0, 10) : ""}"></label></div>
      <label>Miejsce <span class="opt">(opcjonalnie)</span><input id="ev-p" maxlength="100" value="${E ? esc(E.place) : ""}"></label>
      <label>Opis <span class="opt">(opcjonalnie)</span><textarea id="ev-d" rows="3" maxlength="2000">${E ? esc(E.desc) : ""}</textarea></label>
      <div class="row"><button type="submit" class="btn">${E ? "Zapisz" : "Dodaj wydarzenie"}</button><button type="button" class="btn ghost" data-mclose>Anuluj</button><span class="hint2" id="evf-s" role="status"></span></div>
      ${E ? `<details class="danger"><summary>Strefa niebezpieczna</summary><p class="hint2">Usunięcie wydarzenia przenosi jego zdjęcia do kosza (można je stamtąd przywrócić do innego miejsca).</p>
        <button type="button" class="btn danger sm" id="ev-del">Usuń wydarzenie</button></details>` : ""}</form>`);
    $("#evf").addEventListener("submit", async e => { e.preventDefault(); const st = $("#evf-s");
      const type = $("#ev-t").value, a = $("#ev-a").value, b = $("#ev-b").value;
      if (!a) { st.textContent = "Podaj datę rozpoczęcia."; return; } if (b && b < a) { st.textContent = "Data końca jest wcześniejsza niż początku."; return; }
      const name = $("#ev-n").value.trim() || `${etName(type)} ${a.slice(0, 4)}`;
      let id = E ? E.id : "ev-" + evSlug(name.includes(a.slice(0, 4)) ? name : name + " " + a.slice(0, 4));
      if (!E) { let k = 2, base = id; while (EVT.some(x => x.id === id) || VOY.some(x => x.id === id)) id = base + "-" + k++; }
      const doc = {type, name, start: a, end: b || null, place: $("#ev-p").value.trim(), desc: $("#ev-d").value.trim(), created: E ? E.created || null : new Date().toISOString()};
      try { await db.doc("events/" + id).set(doc); const n = normE(id, doc), i = EVT.findIndex(x => x.id === id); if (i >= 0) EVT[i] = n; else EVT.push(n); sortEvt();
        closeModal(); if (mode === "admin") renderEvents(); else if (!E) location.hash = "wydarzenie-" + id; else routeTo(); }
      catch (err) { st.textContent = "Nie udało się zapisać — spróbuj ponownie."; } });
    const del = $("#ev-del"); if (del) { let arm = false; del.addEventListener("click", async () => {
      if (!arm) { arm = true; del.textContent = "Na pewno? Kliknij jeszcze raz"; setTimeout(() => { arm = false; if (del.isConnected) del.textContent = "Usuń wydarzenie"; }, 5000); return; }
      del.disabled = true;
      try { const cid = boardId(E, EKEY); if (CANVAS[cid]) { await db.doc("canvas/" + cid).delete(); delete CANVAS[cid]; }
        await db.doc("events/" + E.id).delete(); EVT = EVT.filter(x => x.id !== E.id); closeModal(); if (mode === "admin") renderEvents(); else location.hash = "wydarzenia-" + E.type; }
      catch (err) { del.disabled = false; $("#evf-s").textContent = "Nie udało się usunąć — spróbuj ponownie."; } }); }
  };
  const renderEvents = () => { const el = $("#a-events"); if (!el) return;
    el.innerHTML = `<div class="row"><button type="button" class="btn sm" id="ev-new">Dodaj wydarzenie</button><span class="hint2">${EVT.length} ${plural(EVT.length, "wydarzenie", "wydarzenia", "wydarzeń")}</span></div>
      ${ETYPES.map(x => { const Es = evsOf(x.key); return `<details class="agroup"${Es.length ? "" : ""}><summary><b>${esc(etName(x.key))}</b><span class="cnt">${Es.length}</span></summary>
        ${Es.length ? `<ul class="alist">${Es.map(E => `<li><a href="#wydarzenie-${encodeURIComponent(E.id)}">${esc(vt(E))}</a><span class="hint2">${esc([dates(E), E.place].filter(Boolean).join(" · "))} · ${nZdj(galItems(E).length)}${pendingFor(E).length ? ` · <b>${pendingFor(E).length} czeka</b>` : ""}</span>
          <button type="button" class="link" data-eved="${esc(E.id)}">edytuj</button></li>`).join("")}</ul>` : `<p class="hint2">Brak edycji.</p>`}
        <p class="hint2"><a href="#wydarzenie-typ-${x.key}">Inne zdjęcia (wspólna galeria)</a> · ${nZdj(galItems(typeEv(x.key)).length)}</p>
        <button type="button" class="link" data-evnew="${x.key}">+ dodaj edycję ${esc(etName(x.key))}</button></details>`; }).join("")}`;
    $("#ev-new").addEventListener("click", () => openEventEditor(null, "wrm"));
    el.querySelectorAll("[data-evnew]").forEach(b => b.addEventListener("click", () => openEventEditor(null, b.dataset.evnew)));
    el.querySelectorAll("[data-eved]").forEach(b => b.addEventListener("click", () => openEventEditor(EVT.find(x => x.id === b.dataset.eved))));
  };
  const openEtypeText = k => { const T = (TEXTS.etypes || {})[k] || {};
    openModal(`<h2>${esc(etName(k))}</h2><div class="form one"><label>Nazwa<input id="et-n" maxlength="60" value="${esc(T.name || etName(k))}"></label>
      <label>Opis<textarea id="et-d" rows="4">${esc(T.desc || "")}</textarea></label>
      <div class="row"><button type="button" class="btn" id="et-save">Zapisz</button><button type="button" class="btn ghost" data-mclose>Anuluj</button><span class="hint2" id="et-st" role="status"></span></div></div>`);
    $("#et-save").addEventListener("click", async () => { const n = JSON.parse(JSON.stringify(TEXTS || {})); n.etypes = n.etypes || {}; n.etypes[k] = {name: $("#et-n").value.trim(), desc: $("#et-d").value.trim()};
      try { await db.doc("site/texts").set(n); TEXTS = n; closeModal(); routeTo(); } catch (e) { $("#et-st").textContent = "Nie udało się zapisać."; } }); };
  const openContestText = () => {
    openModal(`<h2>Konkurs fotograficzny</h2><div class="form one"><label>Opis konkursu<textarea id="ct-d" rows="5">${esc(TEXTS.contest || "")}</textarea></label>
      <div class="row"><button type="button" class="btn" id="ct-save">Zapisz</button><button type="button" class="btn ghost" data-mclose>Anuluj</button><span class="hint2" id="ct-st" role="status"></span></div></div>`);
    $("#ct-save").addEventListener("click", async () => { const n = JSON.parse(JSON.stringify(TEXTS || {})); n.contest = $("#ct-d").value.trim();
      try { await db.doc("site/texts").set(n); TEXTS = n; closeModal(); routeTo(); } catch (e) { $("#ct-st").textContent = "Nie udało się zapisać."; } }); };
  stepsEl.addEventListener("click", e => {
    const ed = e.target.closest("[data-eved]"); if (ed && !ed.closest("#a-events")) { const E = EVT.find(x => x.id === ed.dataset.eved); if (E) openEventEditor(E); }
    const tt = e.target.closest("[data-tet]"); if (tt) openEtypeText(tt.dataset.tet);
    if (e.target.closest("[data-tec]")) openContestText();
    const at = e.target.closest("[data-atab]"); if (at) { try { sessionStorage.setItem("akz-atab", at.dataset.atab); } catch (err) {} if (at.dataset.newtype) pendingNewType = at.dataset.newtype; }
  });
  let pendingNewType = null;

  // re-render the current view, keeping the current slide
  const rerender = (keep = true) => {
    if (mode === "archive" || mode === "present") { const ids = S ? S.Vs.map(v => v.id) : [], at = cur;
      const Vs = ids.map(id => VOY.find(v => v.id === id)).filter(Boolean); if (!Vs.length) return routeTo();
      showStory(Vs, mode === "present", keep && at > 0 ? at : 0); }
    else routeTo();
  };

  // ---- presentation: fullscreen and clean screen ----
  const fsbtn = $("#fsbtn"), cleanbtn = $("#cleanbtn");
  fsbtn.addEventListener("click", async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch (e) { fsbtn.textContent = "Pełny ekran niedostępny"; setTimeout(() => { fsbtn.textContent = "⛶ Pełny ekran"; }, 2500); } });
  document.addEventListener("fullscreenchange", () => { fsbtn.textContent = document.fullscreenElement ? "Zamknij pełny ekran" : "⛶ Pełny ekran"; });
  let peekT = 0;
  const setClean = on => { document.body.classList.toggle("clean", on); cleanbtn.textContent = on ? "Pokaż przyciski" : "Ukryj przyciski"; };
  cleanbtn.addEventListener("click", () => setClean(!document.body.classList.contains("clean")));
  addEventListener("mousemove", e => { if (!document.body.classList.contains("clean")) return; if (innerHeight - e.clientY < 120 || e.clientX < 80 && e.clientY < 80) {
    document.body.classList.add("peek"); clearTimeout(peekT); peekT = setTimeout(() => document.body.classList.remove("peek"), 2500); } });
  addEventListener("keydown", e => { if (mode !== "present" || e.target.closest("input,textarea,select")) return;
    if (e.key === "h" || e.key === "H") setClean(!document.body.classList.contains("clean"));
    if (e.key === "f" || e.key === "F") fsbtn.click(); });

  // ---- connect platform capabilities (absent outside Claude: the page still shows the built-in voyages) ----
  // everything stored on claude.ai, as one JSON for the self-hosted server (admin accounts stay out)
  const readCol = col => new Promise(ok => { let done = false, un = null;
    un = db.collection(col).onSnapshot(sn => { if (done) return; done = true; ok(sn.docs.map(d => [col + "/" + d.id, d.data()])); try { un && un(); } catch (e) {} }, () => { if (!done) { done = true; ok([]); } }); });
  const buildBackup = async progress => {
    const docs = Object.fromEntries((await Promise.all(["voyages", "meta", "site", "review", "submissions", "canvas", "ports", "events"].map(readCol))).flat());
    const ids = new Set();
    for (const [k, d] of Object.entries(docs)) { if (k.startsWith("meta/")) { Object.values(d.slides || {}).forEach(c => (c.photos || []).forEach(i => ids.add(i)));
        Object.values(d.photos || {}).flat().forEach(i => ids.add(i)); if (d.cover) ids.add(d.cover); }
      if (k.startsWith("submissions/")) (d.items || []).forEach(it => ids.add(it.id)); }
    const blobs = {}; let n = 0;
    for (const id of ids) { try { const r = await fetch(urlOf(id)); if (!r.ok) continue; const u = new Uint8Array(await r.arrayBuffer()); let bin = "";
        for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); blobs[id] = btoa(bin); progress(++n + " / " + ids.size); } catch (e) {} }
    return JSON.stringify({format: "akz-backup", from: "claude.ai", at: new Date().toISOString(), docs, blobs}); };
  // ---- what visitors and admins uploaded, and where: review-queue uploads and photos placed on slide boards ----
  let pendingSlide = null;
  const showSlide = (vid, key) => { if (EVT.some(x => x.id === vid) || /^typ-/.test(vid)) { location.hash = "wydarzenie-" + vid; return; } pendingSlide = key; if (location.hash === "#" + vid) routeTo(); else location.hash = vid; };
  const seenAt = () => { try { return localStorage.getItem("akz-seen") || ""; } catch (e) { return ""; } };
  const slideKeys = V => V.isEvent ? [EKEY] : ["hero", ...V.legs.flatMap((L, li) => ["leg:" + li, ...((L.routes && L.routes[0] && L.routes[0].hops) || []).map((h, hi) => `hop:${li}:${hi}`)]), "log"];
  const keyOfBoard = bid => { const i = bid.indexOf("__"); return [bid.slice(0, i), bid.slice(i + 2).replace(/-/g, ":")]; };
  const activity = () => {
    const ev = [], inQueue = new Set(SUBS.map(x => x.id));
    for (const x of SUBS) ev.push({t: x.ts || "", v: x.v, key: x.key, who: x.author || "", id: x.id, kind: "queue",
      state: REJECTED.includes(x.id) ? "odrzucone" : ENT(x.v) && usedPhotos(ENT(x.v)).has(x.id) ? "wybrane" : "czeka na wybór"});
    for (const [bid, b] of Object.entries(CANVAS)) { const [v, key] = keyOfBoard(bid);
      for (const it of b.items || []) if (!inQueue.has(it.id)) ev.push({t: it.t || b.updated || "", v, key, who: it.author || "", id: it.id, kind: "board", state: "na slajdzie"}); }
    for (const x of Object.values(PORTFIX)) { const V = VOY.find(v => v.portsOrig && v.portsOrig[x.name]);
      ev.push({t: x.t || "", v: V ? V.id : "", key: "hero", who: "", id: null, kind: "port", name: x.name}); }
    // one entry per person, slide and kind within half an hour
    ev.sort((a, b) => b.t.localeCompare(a.t));
    const groups = [];
    for (const e of ev) { const g = groups.find(g => g.v === e.v && g.key === e.key && g.who === e.who && g.kind === e.kind && Math.abs(Date.parse(g.t0) - Date.parse(e.t)) < 1800e3);
      if (g) { g.items.push(e); g.t0 = e.t; } else groups.push({...e, t0: e.t, items: [e]}); }
    return groups;
  };
  const newCount = () => { const s = seenAt(); return activity().reduce((n, g) => n + g.items.filter(e => e.t > s).length, 0); };
  const syncBadge = () => { let b = menubtn.querySelector(".badge"); const n = adminOn() ? newCount() : 0;
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("span"); b.className = "badge"; menubtn.appendChild(b); }
    b.textContent = n > 99 ? "99+" : n; menubtn.setAttribute("aria-label", `Menu — ${n} ${plural(n, "nowe zdjęcie", "nowe zdjęcia", "nowych zdjęć")}`); };
  const renderNews = () => { syncBadge(); const el = $("#a-news"); if (!el) return;
    const seen = seenAt(), all = activity(), fresh = all.filter(g => g.items.some(e => e.t > seen));
    const n = fresh.reduce((k, g) => k + g.items.filter(e => e.t > seen).length, 0), slides = new Set(fresh.map(g => g.v + g.key)).size;
    const when = t => t ? new Date(t).toLocaleString("pl", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}) : "";
    const row = g => { const V = ENT(g.v), isNew = g.items.some(e => e.t > seen);
      if (g.kind === "port") return `<li class="${isNew ? "new" : ""}"><div class="nthumbs"><span class="npin" aria-hidden="true"></span></div>
        <div class="ntxt"><b>${g.items.length} ${plural(g.items.length, "port przesunięty", "porty przesunięte", "portów przesuniętych")}</b>
          <span>${esc(g.items.map(e => e.name).join(", "))}</span><small>${when(g.t)} · nowe położenie widać we wszystkich wyprawach z tym portem</small></div>
        ${V ? `<button type="button" class="btn ghost sm" data-show="${esc(g.v)}|hero">Pokaż</button>` : ""}</li>`;
      return `<li class="${isNew ? "new" : ""}"><div class="nthumbs">${g.items.slice(0, 4).map(e => `<img src="/_blob/${esc(e.id)}" alt="" loading="lazy">`).join("")}</div>
        <div class="ntxt"><b>${g.items.length} ${plural(g.items.length, "zdjęcie", "zdjęcia", "zdjęć")}</b> · ${g.who ? "fot. " + esc(g.who) : "bez autora"}
          <span>${V ? esc(vt(V)) + " · " + esc(keyLabel(V, g.key)) : "wyprawa lub wydarzenie usunięte"}</span>
          <small>${when(g.t)} · ${g.kind === "board" ? (V && V.isEvent ? "dodane od razu do galerii" : "ułożone od razu na slajdzie (tryb otwarty)") : g.state}</small></div>
        ${V ? `<button type="button" class="btn ghost sm" data-show="${esc(g.v)}|${esc(g.key)}">Pokaż</button>` : ""}</li>`; };
    el.innerHTML = !all.length ? "" : `<div class="nhead">${n ? `<b>Nowe od ostatniej wizyty: ${n} ${plural(n, "zdjęcie", "zdjęcia", "zdjęć")} na ${slides} ${plural(slides, "slajdzie", "slajdach", "slajdach")}</b>
        <button type="button" class="btn ghost sm" id="n-seen">Oznacz jako przejrzane</button>` : `<span>Brak nowych zdjęć od ostatniej wizyty.</span>`}</div>
      <ul class="nlist">${(n ? fresh : all.slice(0, 5)).slice(0, 30).map(row).join("")}</ul>
      ${!n && all.length > 5 ? `<details><summary>Starsze (${all.length - 5})</summary><ul class="nlist">${all.slice(5, 60).map(row).join("")}</ul></details>` : ""}`;
    const ms = el.querySelector("#n-seen"); if (ms) ms.addEventListener("click", () => { try { localStorage.setItem("akz-seen", new Date().toISOString()); } catch (e) {} renderNews(); });
    syncTabs();
    el.querySelectorAll("[data-show]").forEach(b => b.addEventListener("click", () => { const [v, k] = b.dataset.show.split("|"); showSlide(v, k); }));
  };
  const renderOpen = () => { const el = $("#op-s"); if (!el) return;
    el.innerHTML = openNow() ? `<b class="ok">Włączony do ${new Date(OPEN_UNTIL).toLocaleString("pl", {dateStyle: "long", timeStyle: "short"})}.</b> Każdy odwiedzający może dodawać zdjęcia i od razu układać je na slajdach, bez akceptacji. Wyłączy się sam.`
      : "Wyłączony. Zdjęcia od odwiedzających trafiają do kolejki i czekają na wybór administratora. Włącz na czas wydarzenia, np. prezentacji, żeby wszyscy mogli od razu dodawać i układać zdjęcia."; };
  let subsOn = false, BIN = [], evLoaded = false;
  const startSubs = () => { if (subsOn || !db) return; subsOn = true;
    if (SELF) db.collection("bin").onSnapshot(sn => { BIN = sn.docs.map(x => x.data()).filter(x => x && x.id); if (mode === "admin") renderBin(); }, () => {});
    db.collection("submissions").onSnapshot(sn => { SUBS = sn.docs.flatMap(x => (x.data().items || []).map(it => ({...it, by: x.id}))); if (mode === "admin") { renderQueue(); renderBin(); renderNews(); } else syncBadge(); }, () => {}); };
  // saved data arrived or changed: redraw what is on screen (an open voyage keeps its slide; a running presentation only on first load)
  let seenData = 0;
  const NOMAP = ["landing", "events", "etype", "contest"];
  const refresh = () => { rebuild(); seenData++;
    if (mode === "home" || mode === "series" || NOMAP.includes(mode)) routeTo(); else if (mode === "admin") { renderList(); renderQueue(); }
    else if (mode === "archive" && modal.hidden) rerender(true);
    else if (mode === "present" && seenData <= 2) rerender(true); };
  // pages without a map (home, events, contest) are drawn right away; the page starts with body.nomap so the map never flashes
  { const h0 = decodeURIComponent(location.hash.slice(1));
    if (!h0 || /^(wydarzeni|konkurs)/.test(h0)) { try { routeTo(); } catch (e) { console.warn(e); } } else setNoMap(false); }
  map.on("load", async () => {
    routeTo();
    const C = window.claude; if (!C || !C.use) return;
    const [d, u, a] = await Promise.all(["db", "user", "assets"].map(n => C.use(n).catch(() => null)));
    db = d; assets = a; userCap = u;
    try { canEditor = !!(u && await u.canEdit()); isOwnerU = !!(u && await u.isOwner()); uid = u ? await u.id() : null; } catch (e) { canEditor = false; }
    if (!canEditor && adminLogin) setSession(null);
    if (SELF && canEditor && !adminLogin) try { setSession((await u.me()).login); } catch (e) {}
    syncMenu();
    if (mode === "home" || NOMAP.includes(mode) || mode === "event") routeTo(); else navMode(mode === "admin" ? "admin" : mode === "series" ? "series" : "story");
    if (location.hash === "#admin" && mode !== "admin") { if (adminOn()) showAdmin(); }
    else if (adminOn() && (mode === "archive" || mode === "home" || mode === "series")) rerender();
    if (!db) return;
    db.doc("site/texts").onSnapshot(sn => { TEXTS = sn.exists ? sn.data() : {}; if (mode === "home" || mode === "series" || NOMAP.includes(mode)) routeTo(); }, () => {});
    db.collection("events").onSnapshot(sn => { EVT = sn.docs.map(x => normE(x.id, x.data() || {})); sortEvt(); const first = !evLoaded; evLoaded = true;
      if (mode === "admin") { renderEvents(); renderQueue(); } else if (NOMAP.includes(mode) || (mode === "event" && !evManage) || (first && /^#wydarzeni/.test(location.hash))) routeTo(); }, () => { evLoaded = true; });
    db.doc("site/contest").onSnapshot(sn => { AWARDS = (sn.exists && sn.data().awards) || {}; if (mode === "contest") showContest(); else if (mode === "admin") renderContestAdmin(); }, () => {});
    db.collection("canvas").onSnapshot(sn => { CANVAS = {}; sn.docs.forEach(x => { CANVAS[x.id] = x.data(); }); if (mode === "admin") { renderNews(); renderContestAdmin(); renderQueue(); } else syncBadge();
      if (mode === "archive" && !boardEditing && modal.hidden) rerender(true);
      if (modal.hidden && (NOMAP.includes(mode) || (mode === "event" && !evManage && !evDraft))) { const y = scrollY; routeTo(); if (mode === "event") scrollTo(0, y); } }, () => {});
    db.collection("ports").onSnapshot(sn => { PORTFIX = {};
      sn.docs.forEach(x => { const d = x.data(); if (d && d.name && isFinite(d.lon) && isFinite(d.lat) && (!PORTFIX[d.name] || String(d.t || "") > String(PORTFIX[d.name].t || ""))) PORTFIX[d.name] = d; });
      if (portEdit) { rebuild(); portEdit.sync(); } else if (mode === "admin") { rebuild(); renderList(); renderNews(); } else { refresh(); syncBadge(); } }, () => {});
    db.doc("site/open").onSnapshot(sn => { OPEN_UNTIL = sn.exists ? sn.data().until || null : null;
      if (mode === "archive" && !boardEditing && modal.hidden) rerender(true); if (mode === "event" && !evDraft && modal.hidden) routeTo(); if (mode === "admin") renderOpen(); }, () => {});
    db.doc("review/state").onSnapshot(sn => { REJECTED = sn.exists ? sn.data().rejected || [] : []; if (mode === "admin") { renderQueue(); renderBin(); } }, () => {});
    if (canEditor) startSubs();
    let first = true;
    const timer = setTimeout(() => { const n = $("#dbnote"); if (n) n.textContent = "Nie udało się jeszcze wczytać wypraw dodanych przez administratorów."; }, 10000);
    db.collection("voyages").onSnapshot(snap => { clearTimeout(timer); DBV = snap.docs.map(x => ({id: x.id, ...x.data()})); refresh();
      if (first) { first = false; const h = decodeURIComponent(location.hash.slice(1)); if (h && mode === "home") routeTo(); } }, () => clearTimeout(timer));
    db.collection("meta").onSnapshot(snap => { META = {}; snap.docs.forEach(x => { META[x.id] = x.data(); }); refresh(); }, () => {});
  });
}).catch(err => { showErr(err.message); stepsEl.innerHTML = `<section class="step"><h2>Nie udało się wczytać mapy</h2><p>${esc(err.message)}</p></section>`; });
}
