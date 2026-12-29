/* Rack Display – Oberfläche für Panel, Karte und Kiosk.
   Dieser Teil ist neu geschrieben (Daten aus Home Assistant). Die Darstellungsfunktionen
   (Rack, Fronten, Kacheln, Diagramme) stehen in render.js und werden beim Build eingesetzt:
*/
const RD_BASE = "/rack_display/frontend";
const RD_VERSION = "@@VERSION@@";
// Katalog aus blocks.json; Texte sind beim Build markiert und werden je Sprache aufgelöst (rdCatalog())
const RD_CATALOG_RAW = /*@@CATALOG@@*/null;
const rdCatalog = rdPerLang(() => rdResolve(RD_CATALOG_RAW));
// Community-Module: werden beim Bauen aus modules/<typ>/render.js eingesetzt
const RD_MODULES = {};
/*@@MODULES@@*/
/*@@I18N@@*/

/* Animierte Skizze eines Moduls (Editor: Module ohne Daten zeigen, wie sie aussehen werden) */
function rdSkeleton(type) {
  const i = (n, cls = "") => Array.from({ length: n }, () => `<i class="${cls}"></i>`).join("");
  const K = {
    ports: () => `<div class="sk-ports">${i(12)}</div><div class="sk-ports">${i(12)}</div><div class="sk-lines"><i style="width:60%"></i></div>`,
    poe: () => `<div class="sk-big"></div><div class="sk-bar"><i></i></div><div class="sk-ports">${i(8)}</div>`,
    bays: () => `<div class="sk-bays">${i(24)}</div>`, disks: () => `<div class="sk-ring"></div><div class="sk-bays">${i(4)}</div>`,
    values: () => `<div class="sk-tiles">${i(3)}</div>`, tiles: () => `<div class="sk-tiles">${i(3)}</div>`, header: () => `<div class="sk-tiles">${i(4)}</div>`, system: () => `<div class="sk-rows">${i(3)}</div>`,
    bars: () => `<div class="sk-bars">${i(4)}</div>`, progress: () => `<div class="sk-bars">${i(1)}</div>`, outlets: () => `<div class="sk-ports">${i(12)}</div><div class="sk-ports">${i(12)}</div>`,
    chart: () => SK_CHART, histogram: () => `<div class="sk-hist">${i(12)}</div>`, internet: () => SK_CHART, voltage: () => SK_CHART, flow: () => `<div class="sk-flow"><i></i><i></i><i></i></div>`,
    gauge: () => `<div class="sk-ring half"></div>`, ring: () => `<div class="sk-ring"></div>`, stat: () => `<div class="sk-big"></div><div class="sk-lines"><i style="width:40%"></i></div>`,
    chips: () => `<div class="sk-chips">${i(5)}</div>`, status: () => `<div class="sk-chips">${i(5)}</div>`, switch: () => `<div class="sk-rows tg">${i(3)}</div>`, button: () => `<div class="sk-chips big">${i(3)}</div>`,
    messages: () => `<div class="sk-rows">${i(2)}</div>`, recording: () => `<div class="sk-ring"></div><div class="sk-bars">${i(3)}</div>`, camera: () => `<div class="sk-cam"></div>`,
    array: () => `<div class="sk-big"></div><div class="sk-bar"><i></i></div><div class="sk-bars">${i(2)}</div>`, clock: () => `<div class="sk-big c"></div>`,
  };
  return `<div class="sk" aria-hidden="true">${(K[type] || (() => `<div class="sk-lines">${i(3)}</div>`))()}</div>`;
}
const SK_CHART = `<svg class="sk-chart" viewBox="0 0 200 60" preserveAspectRatio="none"><path d="M0 45 C20 40 30 20 50 28 S80 50 100 34 S140 10 160 22 S190 30 200 18"/></svg>`;
function createApp(ROOT, WRAP) {
  let DEAD = false;
  rdObserve(ROOT);
  let RACK = { name: "", units: 42, badge: "", plate: "", label1: "", label2: "", power: {}, color: "light", door: "mesh", labelColor: "" };
  // Während des Hereingleitens kein Neuaufbau des Popups (sonst startet die Animation von vorn und es „wackelt“)
  const NAV = { until: 0, now: false, pending: false };
  let DEVICES = [], ZERO_U = [], SLOTTED = [], PDU_IMG = "", RAW = null, HASS = null;
  let ARMED = null;
  const S = { sel: null, mode: "view", door: true, side: "front", port: null };
  const $ = id => ROOT.getElementById(id);
  const nf = { format: x => new Intl.NumberFormat(rdLoc()).format(x) };
  const css = v => getComputedStyle(WRAP).getPropertyValue(v).trim();
  const allDevices = () => [...DEVICES, ...ZERO_U, ...SLOTTED];
  const members = id => DEVICES.filter(d => d.id === id || d.group === id).sort((a, b) => b.u - a.u);
  const selOf = d => d.group || d.id;
  const isSel = d => S.sel && selOf(d) === S.sel;
  const byId = id => allDevices().find(d => d.id === id);

  /* ---------- Werte aus Home Assistant ---------- */
  // Alles aus Home Assistant und aus der Rack-Konfiguration landet in HTML-Vorlagen: Texte werden deshalb beim Eintritt
  // einmal maskiert (Zustände je Zustandsobjekt zwischengespeichert), damit Namen oder Zustände mit Markup nie als HTML wirken
  const escH = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const unescH = s => String(s ?? "").replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[e]));
  const escDeep = v => typeof v === "string" ? escH(v) : Array.isArray(v) ? v.map(escDeep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, escDeep(x)])) : v;
  const unescDeep = v => typeof v === "string" ? unescH(v) : Array.isArray(v) ? v.map(unescDeep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unescDeep(x)])) : v;
  const SAFE = new WeakMap();
  const st = id => { const s = id && HASS ? HASS.states[id] : undefined; if (!s) return s;
    let c = SAFE.get(s); if (!c) { c = { ...s, state: escH(s.state), attributes: escDeep(s.attributes) }; SAFE.set(s, c); } return c; };
  const ok = s => s && !["unknown", "unavailable", ""].includes(s.state);
  const num = id => { const s = st(id); if (!ok(s)) return null; const x = parseFloat(s.state); if (isNaN(x)) return null;
    const u = s.attributes.unit_of_measurement; return u === "kW" ? x * 1000 : x; };
  const round = (x, d = 0) => x == null ? null : Math.round(x * 10 ** d) / 10 ** d;
  const fmt = (x, d = 0) => x == null ? "–" : x.toLocaleString(rdLoc(), { maximumFractionDigits: d, minimumFractionDigits: d });
  const since = id => { const s = st(id); if (!ok(s)) return null;
    let sec; const x = parseFloat(s.state);
    if (s.attributes.unit_of_measurement === "s") sec = x; else { const t = Date.parse(s.state); if (isNaN(t)) return null; sec = (Date.now() - t) / 1000; }
    const d = Math.floor(sec / 86400); return d >= 1 ? `${d} ${d === 1 ? TR("day") : TR("days")}` : TR("n_h", Math.floor(sec / 3600)); };

  /* ---------- Verläufe (24 Std.) aus der Historie ---------- */
  const HIST = { data: {}, raw: {}, tried: new Set(), fine: new Set(), energyStart: {}, loading: false, last: 0, want: new Set() };
  const HS = (entity, fallback) => { const h = entity && HIST.data[entity]; if (h && h.length > 1) return h;
    const cur = entity ? num(entity) : null; return Array(49).fill(cur ?? fallback ?? 0); };
  // 24-Std.-Verläufe: zuerst aus den 5-Minuten-Statistiken des Recorders (je Sensor höchstens 288 Werte, klein und schnell),
  // nur Sensoren ohne Statistik über die Historie. Erneut geladen wird alle 5 Minuten oder wenn neue Sensoren dazukommen.
  async function loadHistory(force) {
    if (HIST.loading || !HASS) return;
    const ids = [...HIST.want].filter(Boolean); if (!ids.length) return;
    const fresh = ids.filter(id => !HIST.tried.has(id));
    if (!fresh.length && Date.now() - HIST.last < (force ? 60e3 : 5 * 60e3)) return;
    HIST.loading = true;
    const end = new Date(), start = new Date(end - 24 * 3600e3), midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const take = (id, pts) => {
      if (!pts.length) return;
      const unitKw = st(id)?.attributes.unit_of_measurement === "kW";
      const out = []; let k = 0, cur = pts[0][1];
      for (let i = 0; i < 49; i++) { const t = +start + i * 1800e3; while (k < pts.length && pts[k][0] <= t) cur = pts[k++][1]; out.push(unitKw ? cur * 1000 : cur); }
      const now = num(id); if (now != null) out[48] = now;
      HIST.data[id] = out; HIST.raw[id] = pts;
      const first = pts.find(p => p[0] >= +midnight); if (first) HIST.energyStart[id] = first[1];
    };
    try {
      let rest = ids;
      try {
        // Stundenwerte genügen für die kleinen Kurven; 5-Minuten-Werte nur für den verfolgbaren Verlauf
        const ask = (sids, period) => sids.length ? HASS.connection.sendMessagePromise({ type: "recorder/statistics_during_period", start_time: start.toISOString(), end_time: end.toISOString(),
          statistic_ids: sids, period, types: ["mean", "state"] }) : Promise.resolve({});
        const fine = ids.filter(id => HIST.fine.has(id)), [hourly, five] = await Promise.all([ask(ids.filter(id => !HIST.fine.has(id)), "hour"), ask(fine, "5minute")]);
        const stats = { ...hourly, ...five };
        for (const [id, rows] of Object.entries(stats)) {
          const half = (HIST.fine.has(id) ? 150e3 : 1800e3);
          const pts = rows.map(r => [(typeof r.start === "number" ? r.start : Date.parse(r.start)) + half, r.mean ?? r.state]).filter(p => p[1] != null && !isNaN(p[1]));
          take(id, pts);
        }
        rest = ids.filter(id => !stats?.[id]?.length);
      } catch (e) { /* ältere HA-Version: alles über die Historie */ }
      // Energiezähler: Stand um Mitternacht direkt aus der Historie (Statistiken können Lücken haben, z. B. nach einem Neustart)
      const eIds = ids.filter(id => st(id)?.attributes.device_class === "energy");
      if (eIds.length) try {
        const r0 = await HASS.connection.sendMessagePromise({ type: "history/history_during_period", start_time: midnight.toISOString(), end_time: new Date(+midnight + 60e3).toISOString(),
          entity_ids: eIds, minimal_response: true, no_attributes: true, include_start_time_state: true });
        for (const [id, rows] of Object.entries(r0)) { const v = rows.map(x => parseFloat(x.s)).find(x => !isNaN(x)); if (v != null) HIST.energyStart[id] = v; }
      } catch (e) { /* bleibt beim Wert aus den Statistiken */ }
      if (rest.length) {
        const res = await HASS.connection.sendMessagePromise({ type: "history/history_during_period", start_time: start.toISOString(), end_time: end.toISOString(),
          entity_ids: rest, minimal_response: true, no_attributes: true, significant_changes_only: false });
        for (const [id, rows] of Object.entries(res)) take(id, rows.map(r => [(r.lu ?? r.lc) * 1000, parseFloat(r.s)]).filter(p => !isNaN(p[1])));
      }
      ids.forEach(id => HIST.tried.add(id));
      HIST.last = Date.now();
    } catch (e) { console.warn("Rack Display: history not loaded", e); }
    HIST.loading = false;
    if (!DEAD) renderPanel();
  }

  /* ---------- Erkennungen heute (Anzahl Auslösungen seit Mitternacht) ---------- */
  const EVT = { want: new Set(), on: {}, last: 0, loading: false,
    count(ids) { return ids.reduce((s, id) => s + (this.on[id] || 0), 0); } };
  async function loadEvents() {
    if (EVT.loading || !HASS || !EVT.want.size || Date.now() - EVT.last < 5 * 60e3) return;
    EVT.loading = true;
    try {
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const res = await HASS.connection.sendMessagePromise({ type: "history/history_during_period", start_time: start.toISOString(), entity_ids: [...EVT.want], minimal_response: true, no_attributes: true, significant_changes_only: false });
      for (const [id, rows] of Object.entries(res)) EVT.on[id] = rows.filter((r, i) => r.s === "on" && (i > 0 || (r.lc ?? r.lu) * 1000 >= +start)).length;
      EVT.last = Date.now();
      if (!DEAD) renderPanel();
    } catch (e) { /* optional */ }
    EVT.loading = false;
  }

  // Geräteverlauf wie im UniFi-Controller (Firmware, online/offline, Überhitzung, PoE) aus dem Logbuch der letzten 30 Tage
  const DLOG = {};
  const LOG_TXT = (id, s, d) => {
    const dom = id.split(".")[0];
    if (dom === "update") return s === "on" ? TR("firmware_update_available") : s === "off" ? TR("updated_to_n", st(id)?.attributes.installed_version || TR("new_firmware")) : null;
    if (dom === "device_tracker") return s === "home" ? TR("n_is_back_online", d.name) : s === "not_home" ? TR("n_was_offline", d.name) : null;
    if (dom === "binary_sensor" && /hitz|overheat/.test(id)) return s === "on" ? TR("overheating_reported") : null;
    if (dom === "switch" && /_poe$/.test(id)) { const n = id.match(/_(\d+)_poe$/)?.[1]; return TR(s === "on" ? "poe_on_port_n_switched_on" : "poe_on_port_n_switched_off", n); }
    if (dom === "sensor" && /_(zustand|state)$/.test(id)) return { connected: TR("connected_2"), disconnected: TR("disconnected"), upgrading: TR("installing_firmware"), adopting: TR("adopting"), provisioning: TR("setting_up") }[s] || null;
    return null;
  };
  async function loadDevLog(d, devs) {
    const c = DLOG[d.id] || (DLOG[d.id] = { last: 0, rows: [] });
    if (c.loading || !HASS || !devs?.length || Date.now() - c.last < 10 * 60e3) return;
    c.loading = true;
    try {
      const res = await HASS.connection.sendMessagePromise({ type: "logbook/get_events", start_time: new Date(Date.now() - 30 * 864e5).toISOString(), device_ids: devs });
      const rows = [];
      for (const e of res || []) { const t = e.entity_id && e.state != null && LOG_TXT(e.entity_id, e.state, d); if (t && !(rows.at(-1)?.[0] === t)) rows.push([t, e.when * 1000]); }
      c.rows = rows.reverse().slice(0, 6); c.last = Date.now();
      if (!DEAD) renderPanel();
    } catch (e) { c.last = Date.now(); }
    c.loading = false;
  }
  const whenTxt = ms => new Date(ms).toLocaleString(rdLoc(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", " " + TR("at_time"));

  /* ---------- Modell: Rack aus dem Backend + Live-Zustände ---------- */
  const SPD_COL = { "25G": "--sp25g", "10G": "--sp10g", "2.5G": "--sp2g5", "1G": "--sp1g", "100M": "--sp100" };
  const SPD_SHORT = { "25G": "25 GbE", "10G": "10 GbE", "2.5G": "2,5 GbE", "1G": "GbE", "100M": "FE" };
  const TEMP_WARN = 85, TEMP_ALERT = 95;  // Gerätetemperaturen (CPU), keine Raumluft
  const speedOf = mbit => mbit == null || mbit <= 10 ?  // 10 Mbit/s meldet UniFi auch für freie Ports
     null : mbit >= 25000 ? "25G" : mbit >= 10000 ? "10G" : mbit >= 2500 ? "2.5G" : mbit >= 1000 ? "1G" : "100M";

  const LIVE = {}, LIVE_SEEN = {}, LIVE_WATCH = new Set();
  const PORT_ENT = /^sensor\.(.+?)_(port|sfp|sfp28)_(\d+)_(link_speed|verbindungsgeschwindigkeit|download|upload|rx|tx|poe_power)$/;
  const PORT_FIELD = { link_speed: "speed", verbindungsgeschwindigkeit: "speed", download: "rx", rx: "rx", upload: "tx", tx: "tx", poe_power: "poe" };
  // PoE++-Ports je Modell (die Integration liefert nur die Leistung, nicht die Port-Klasse)
  const POE_PP = [[/usw.?pro.?48.?poe/i, 41, 48], [/usw.?pro.?24.?poe/i, 17, 24], [/usw.?pro.?max.?48.?poe/i, 33, 48], [/usw.?enterprise.?48.?poe/i, 1, 48]];
  const poePlusPlus = (model, n, kind) => kind === "rj45" && POE_PP.some(([re, lo, hi]) => re.test(model || "") && n >= lo && n <= hi);
  const DISC = new Map();  // Gerät → gefundene Port-Entitäten (wird bei setRack geleert)
  function discoverPorts(m, R, devId) {
    if (m.ports.some(p => p.rx || p.tx)) return m.ports;  // Backend liefert bereits alles
    if (DISC.has(devId)) return DISC.get(devId);
    const map = {};
    for (const p of m.ports) map[`${p.kind}${p.n}`] = { ...p };
    const objs = [...Object.entries(R).filter(([k]) => !/^(wan_|isp)/.test(k)).map(e => e[1]), ...m.ports.flatMap(p => [p.speed, p.poe])].filter(Boolean).map(e => e.split(".")[1]);
    if (!objs.length || !HASS) return Object.values(map);
    let pre = objs[0];
    for (const o of objs) { let k = 0; while (k < pre.length && pre[k] === o[k]) k++; pre = pre.slice(0, k); }
    if (!objs.every(o => o.length === pre.length || o[pre.length] === "_")) pre = pre.replace(/_[^_]*$/, "");
    pre = pre.replace(/_+$/, "");
    if (pre.length < 4) return Object.values(map);
    for (const id in HASS.states) {
      const x = id.match(PORT_ENT);
      if (!x || x[1] !== pre) continue;
      const key = `${x[2] === "port" ? "rj45" : x[2]}${+x[3]}`, f = PORT_FIELD[x[4]];
      const p = map[key] || (map[key] = { kind: x[2] === "port" ? "rj45" : x[2], n: +x[3] });
      if (!p[f]) p[f] = id;
    }
    const order = ["rj45", "sfp", "sfp28"];
    const out = Object.values(map).filter(p => p.speed || p.rx).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.n - b.n);
    DISC.set(devId, out);
    return out;
  }
  // Live-Puffer: jede neue Messung eines Port-Durchsatzes wird gemerkt (für die Live-Kurve)
  function recordLive(h) {
    for (const id of LIVE_WATCH) {
      const s = h.states[id]; if (!s || s.last_updated === LIVE_SEEN[id]) continue;
      LIVE_SEEN[id] = s.last_updated; const v = parseFloat(s.state); if (isNaN(v)) continue;
      const arr = LIVE[id] || (LIVE[id] = []); arr.push([Date.parse(s.last_updated), v]); if (arr.length > 120) arr.shift();
    }
  }
  const PORT_HIST = new Set(), LIVE_SPAN = 3 * 60e3;
  let LIVE_SEL = null;
  // Beim Öffnen eines Ports: letzte Messwerte aus dem Live-Puffer der Integration (sonst aus dem Verlauf)
  async function loadPortHistory(p) {
    const ids = [p.ids.rx, p.ids.tx].filter(Boolean).filter(id => !PORT_HIST.has(id));
    if (!ids.length || !HASS) return;
    ids.forEach(id => PORT_HIST.add(id));
    const merge = (id, old) => { const cur = LIVE[id] || []; LIVE[id] = [...old.filter(x => !cur.length || x[0] < cur[0][0]), ...cur].slice(-120); };
    try {
      const res = await HASS.connection.sendMessagePromise({ type: "rack_display/live", entity_ids: ids });
      for (const [id, rows] of Object.entries(res)) merge(id, rows.map(([t, v]) => [t * 1000, v]));
    } catch (e) {
      try {
        const end = new Date(), start = new Date(end - LIVE_SPAN);
        const res = await HASS.connection.sendMessagePromise({ type: "history/history_during_period", start_time: start.toISOString(), end_time: end.toISOString(), entity_ids: ids, minimal_response: true, no_attributes: true });
        for (const [id, rows] of Object.entries(res)) merge(id, rows.map(r => [(r.lu ?? r.lc) * 1000, parseFloat(r.s)]).filter(x => !isNaN(x[1])));
      } catch (e2) { /* optional */ }
    }
    if (!DEAD) renderPanel();
  }


  // Blöcke eines Geräts: gespeicherte Liste, sonst die der Vorlage (gleiche Logik wie blocks.py)
  function blocksOf(r) {
    if (Array.isArray(r.blocks)) return r.blocks;
    if (r.group) return [];
    const C = rdCatalog(), key = r.passive || C.passive_templates.includes(r.template) ? "passive" : C.templates[r.template] ? r.template : "generic";
    return C.templates[key].map(b => typeof b === "string" ? { type: b } : b);
  }
  // Verlauf-Block: Quelle ist eine Rolle (z. B. "load") oder eine Entitäts-ID
  const entOf = (ref, R) => ref && (ref.includes(".") ? ref : R?.[ref]);
  function chartOf(b, R) {
    if (b.items?.length > 1) {
      const COL = ["--blue", "--orange", "--green", "--purple"];
      const series = b.items.slice(0, 4).map(ref => [ref, entOf(ref, R)]).filter(([, id]) => st(id)).map(([ref, id], i) => { HIST.want.add(id);
        return { id, label: b.names?.[ref] || shortName(id), unit: st(id).attributes.unit_of_measurement || "", color: b.colors?.[i] || COL[i], dec: Math.abs(num(id) || 0) < 10 ? 1 : 0, warn: b.warns?.[ref] }; });
      if (b.style === "trace") series.forEach(s => HIST.fine.add(s.id));
      return series.length ? { multi: true, style: b.style, label: rdLabel(b.label) || TR("history_2"), series } : null;
    }
    const id = entOf(b.items?.[0] || b.source, R);
    const s = st(id); if (!s) return null;
    HIST.want.add(id); if (b.style === "trace") HIST.fine.add(id);
    return { style: b.style, label: rdLabel(b.label) || s.attributes.friendly_name || b.source, unit: s.attributes.unit_of_measurement || "", entity: id, base: num(id) || 0,
      color: b.color || "--blue", dec: b.dec ?? (Math.abs(num(id) || 0) < 10 ? 1 : 0), warn: b.warn };
  }

  // Kurzname: Entitätsname ohne Gerätenamen (vom Backend), sonst friendly_name
  let LABELS = {};
  const shortName = id => LABELS[id] || st(id)?.attributes.friendly_name || id.split(".")[1];
  const nameOf = (b, ref, id) => b?.names?.[ref] || b?.names?.[id] || shortName(id);
  const STATE_DE = rdPerLang(() => ({ on: TR("on"), off: TR("off"), home: TR("home"), not_home: TR("away"), open: TR("open"), closed: TR("closed"), unavailable: TR("unavailable"), unknown: TR("unknown"), connected: TR("connected_2"), disconnected: TR("disconnected"), idle: TR("ready"), recording: TR("recording"), streaming: TR("streaming"), playing: TR("playing"), paused: TR("paused"), started: TR("started"), stopped: TR("stopped"), too_many_missing_disks: TR("disks_missing"), invalid_expansion: TR("invalid_expansion"), parity_check: TR("parity_check"), rebuilding: TR("rebuilding"), maintenance: TR("maintenance") }));
  // Binärsensoren nach Geräteklasse in Klartext (Problem-Sensoren: OK/Problem statt Aus/An)
  const BIN_DE = rdPerLang(() => ({ problem: ["OK", "Problem"], running: [TR("stopped"), TR("running")], connectivity: [TR("disconnected"), TR("connected_2")], power: [TR("off"), TR("on")], safety: [TR("safe"), TR("unsafe")] }));
  function valueOf(id) {
    const s = st(id); if (!s) return { v: "–", u: "" };
    const x = parseFloat(s.state), u = s.attributes.unit_of_measurement || "";
    if (!isNaN(x) && /^-?[\d.]+$/.test(s.state)) { if (u === "Mbit/s" && x >= 1000) return { v: fmt(x / 1000, x % 1000 ? 1 : 0), u: "Gbit/s", n: x };
      return { v: fmt(x, Math.abs(x) < 10 && x % 1 ? 1 : 0), u, n: x }; }
    const bin = id.startsWith("binary_sensor.") && (/_active$/.test(id) && s.attributes.device_class === "running" ? [TR("inactive"), TR("active")] : BIN_DE()[s.attributes.device_class]); if (bin && (s.state === "on" || s.state === "off")) return { v: bin[s.state === "on" ? 1 : 0], u: "" };
    if (s.attributes.device_class === "timestamp") { const t = Date.parse(s.state); if (!isNaN(t)) {
      const sec = (Date.now() - t) / 1000;
      if (sec > 0) { const dd = Math.floor(sec / 86400); return dd >= 1 ? { v: fmt(dd), u: dd === 1 ? TR("day") : TR("days") } : { v: fmt(Math.floor(sec / 3600)), u: TR("h") }; }
      return { v: new Date(t).toLocaleString(rdLoc(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), u: "" }; } }
    return { v: STATE_DE()[s.state] || (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(s.state) ? s.state[0].toUpperCase() + s.state.slice(1).replace(/_/g, " ") : s.state), u: "" };
  }
  // Für Einzel-Module: erste Entität eines Moduls
  function oneEnt(d, b) { const ref = b.items?.[0] || b.source, id = ref && entOf(ref, d.R); if (!id || !st(id)) return null; return { id, ref, label: nameOf(b, ref, id), v: valueOf(id) }; }
  const frac = (n, lo, hi) => n == null ? 0 : Math.max(0, Math.min(1, (n - lo) / ((hi - lo) || 1)));
  const autoMax = v => v.u === "%" ? 100 : v.u === "°C" ? 100 : Math.max(10, Math.ceil(((v.n || 0) * 1.5) / 10) * 10);
  const thrCol = (b, n) => n != null && b.alert != null && n >= b.alert ? "--red" : n != null && b.warn != null && n >= b.warn ? "--orange" : b.colors?.[0] || "--blue";
  function lamp(id) {
    const s = st(id); if (!ok(s)) return "warn";
    const ip = s.attributes.ipmi_status; if (ip === "cr" || ip === "nr") return "alert"; if (ip === "nc") return "warn";
    const dc = s.attributes.device_class;
    if (dc === "problem" || dc === "safety" || dc === "smoke" || dc === "moisture") return s.state === "on" ? "alert" : "ok";
    return ["on", "home", "connected", "open", "playing", "recording", "streaming", "ok"].includes(s.state) ? "ok" : ["off", "not_home", "idle", "closed", "paused"].includes(s.state) ? "off" : "ok";
  }

  function buildDevice(r) {
    const o = r.options || {};
    const d = { haDevs: r.ha_devices || [], options: r.options || {}, blocks: blocksOf(r), id: r.id, name: r.name, model: r.model || "", type: r.template === "fanpanel" ? "server" : r.template, u: r.u, h: r.h,
      group: r.group || null, passive: !!r.passive, image: r.front_image || null, rearImage: r.rear_image || null,
      ledMap: o.led_map || null, state: r.passive ? "off" : "ok", msgs: [], tiles: [] };
    if (r.template === "fanpanel") { d.fans = o.fans || [66, 86]; d.fanImage = o.fan_image || ""; }
    if (r.template === "frame") { d.slots = o.slots || 10; d.modules = o.modules || []; }
    // Fachboden: offene Ablage mit Kleingeräten (options.items); ohne Liste liegt das Gerät selbst darauf
    if (r.template === "shelf") d.shelfItems = o.items?.length ? o.items : r.passive ? [] : [{ name: r.name, kind: /cloud ?key/i.test(`${r.model} ${r.name}`) ? "ck" : "box", self: true }];
    const m = r.map;
    if (r.passive) return d;
    if (!m && r.group) return d;  // Teil einer Gruppe (z. B. Zusatzbatterie), Werte kommen vom Hauptgerät
    if (!m) { d.state = "off"; d.msgs.push(["warn", TR("no_data"), TR("no_home_assistant_device_linked_yet")]); d.noData = true; return d; }
    const R = m.roles;
    d.R = R;
    const temp = num(R.cpu_temp) ?? num(R.temperature), tempId = R.cpu_temp || R.temperature;
    const cpu = round(num(R.cpu)), ram = round(num(R.ram)), power = num(R.power);
    if (power != null && r.side !== "rear0u") d.power = Math.round(power);
    // Geräte, die nicht immer laufen (z. B. Storage-Server): aus = grau „Ausgeschaltet“, keine Warnungen
    if (o.sometimes_off) {
      // Zustand über Tracker, Strom-Sensor (z. B. IPMI, läuft auch bei ausgeschaltetem Server) oder Schalter; sonst: alle Werte nicht verfügbar
      const trk = /^(device_tracker|binary_sensor|switch)\./.test(R.state || "") ? st(R.state) : null, vals = Object.values(R).filter(id => id && id !== R.state);
      if ((trk && ["not_home", "off", "offline", "disconnected"].includes(trk.state)) || (vals.length && vals.every(id => !ok(st(id))))) {
        const since = trk?.last_changed || vals.map(id => st(id)?.last_changed).filter(Boolean).sort().at(-1);
        d.state = "off"; d.off = true; d.offSince = since;
        d.msgs.push(["ok", TR("switched_off"), since ? TR("since_n", new Date(since).toLocaleString(rdLoc(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : TR("switched_on_when_needed")]);
        d.facts = [[TR("state"), TR("switched_off")], ...(since ? [[TR("off_since"), new Date(since).toLocaleString(rdLoc(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })]] : [])]; return d;
      }
    }
    // Zustand und Meldungen
    if (Object.values(R).length && Object.values(R).every(id => !ok(st(id)))) { d.state = "alert"; d.msgs.push(["alert", TR("no_values"), TR("all_sensors_are_unavailable")]); }
    const stt = /load_state$/.test(R.state || "") ? undefined : st(R.state);
    if (ok(stt) && !["connected", "online", "on", "home"].includes(stt.state)) { d.state = "alert"; d.msgs.push(["alert", TR("unreachable"), stt.state === "not_home" ? TR("device_is_not_on_the_network") : TR("state_n", stt.state)]); }
    const tracker = R.state?.startsWith("device_tracker.") && ok(stt);
    for (const p of m.problems) if (st(p)?.state === "on") { d.state = "alert"; d.msgs.push(["alert", st(p).attributes.friendly_name || "Problem", TR("reports_a_problem")]); }
    if (temp != null && temp >= TEMP_ALERT) { d.state = "alert"; d.msgs.push(["alert", TR("temperature_above_n", `${TEMP_ALERT} °C`), TR("currently_n", `${fmt(temp)} °C`)]); }
    else if (temp != null && temp >= TEMP_WARN) { if (d.state === "ok") d.state = "warn"; d.msgs.push(["warn", TR("temperature_above_n", `${TEMP_WARN} °C`), TR("currently_n", `${fmt(temp)} °C`)]); }
    if (st(R.firmware)?.state === "on") d.msgs.push(["ok", TR("firmware_update_available"), st(R.firmware).attributes.latest_version || ""]);
    // Kacheln (für Geräte ohne eigene Spezialansicht)
    const T = d.tiles;
    if (temp != null) T.push([TR("temperature"), fmt(temp), "°C", null, temp >= TEMP_ALERT ? "alert" : temp >= TEMP_WARN ? "warn" : "", temp >= TEMP_WARN ? TR("limit_n", `${TEMP_WARN} °C`) : ""]);
    if (cpu != null) T.push([TR("processor"), fmt(cpu), "%", cpu]);
    if (ram != null) T.push([TR("memory"), fmt(ram), "%", ram]);
    if (num(R.storage) != null) T.push([TR("storage"), fmt(round(num(R.storage))), "%", round(num(R.storage))]);
    if (d.power != null) T.push([TR("power_output"), fmt(d.power), "W"]);
    if (num(R.clients) != null) T.push(["Clients", fmt(num(R.clients)), ""]);
    // Kopf-Fakten
    const facts = [];
    if (since(R.uptime)) facts.push(["Uptime", since(R.uptime)]);
    if (num(R.clients) != null) facts.push(["Clients", fmt(num(R.clients))]);
    if (num(R.latency) != null) facts.push([TR("latency"), `${fmt(num(R.latency))} ms`]);
    if (num(R.active_ports) != null) facts.push([TR("active_ports"), fmt(num(R.active_ports))]);
    if (tracker) {
      const on = stt.state === "home";
      T.push([TR("network"), on ? "Online" : "Offline", "", null, on ? "" : "alert"]);
      if (stt.attributes.ip) facts.push([TR("ip_address"), stt.attributes.ip]);
      if (stt.attributes.network) facts.push([TR("mains"), stt.attributes.network]);
      facts.push([TR("connection_type"), stt.attributes.is_wired === false ? TR("wifi") : TR("wired")]);
    }
    if (facts.length) d.facts = facts.slice(0, 4);
    // System-Diagramm oder Einzeldiagramm
    if ((cpu != null || ram != null) && temp != null) {
      d.sys = { cpu, ram, temp: round(temp), ids: { cpu: R.cpu, ram: R.ram, temp: tempId } };
      [R.cpu, R.ram, tempId].forEach(x => x && HIST.want.add(x));
    }
    d.temp = temp != null ? round(temp) : null;
    // Internet (Gateway)
    if (R.wan_down || R.wan_up) {
      d.wan = { down: num(R.wan_down), up: num(R.wan_up), ids: { down: R.wan_down, up: R.wan_up }, loss: num(R.wan_loss), avail: num(R.wan_avail),
        isp: ok(st(R.isp)) ? st(R.isp).state : "", drops: num(R.wan_drops) };
      HIST.want.add(R.wan_down); HIST.want.add(R.wan_up);
    }
    // Ports (inkl. Live-Durchsatz). Fehlen Port-Entitäten in der Zuordnung (z. B. vor einem Neustart mit neuen Regeln),
    // werden sie über das gemeinsame Entitäts-Präfix des Geräts aus den Zuständen gesucht.
    const ports = discoverPorts(m, R, r.id);
    if (ports.length) {
      const maxRj = Math.max(0, ...ports.filter(p => p.kind === "rj45").map(p => p.n));
      d.ports = ports.map(p => {
        const n = p.kind !== "rj45" && p.n <= maxRj ? maxRj + p.n : p.n, poe = num(p.poe);
        const speed = speedOf(num(p.speed)), rx = num(p.rx), tx = num(p.tx);
        [p.rx, p.tx].forEach(id => id && LIVE_WATCH.add(id));
        const at = st(p.speed)?.attributes || {};
        return { n, label: `${n}`, kind: p.kind, speed, poeCap: !!p.poe, poePP: poePlusPlus(d.model, n, p.kind), peer: speed ? at.connected_device || at.connected_ip || "" : "", poe: poe > 0 ? round(poe, 1) : 0, rx, tx, ids: { rx: p.rx, tx: p.tx } };
      });
      const byKind = k => d.ports.filter(p => p.kind === k).map(p => p.n);
      const groups = [], rj = byKind("rj45"), sf = byKind("sfp"), s28 = byKind("sfp28");
      if (rj.length) groups.push(["rj45", rj]);
      if (sf.length) groups.push(["sfp", sf]);
      if (s28.length) groups.push(["sfp28", s28]);
      d.portLayout = groups;
      d.traffic = d.ports.reduce((a, p) => [a[0] + (p.rx || 0), a[1] + (p.tx || 0)], [0, 0]);
      if (d.facts && d.facts.length < 4) { d.facts.push([TR("throughput"), `${rateK(d.traffic[0] + d.traffic[1]).replace(/ (.)$/, " $1bit/s")}`]); }
      if (R.poe_total && num(R.poe_total) != null) d.poe = { used: Math.round(num(R.poe_total)), budget: o.poe_budget || (/48.?poe/i.test(d.model) ? 600 : null) };
    }
    // USV
    if (R.battery) {
      // apc_rack_power ab 0.4 liefert Zustände als Text, ältere Versionen als RFC-1628-Zahl
      const srcText = ok(st(R.source)) ? st(R.source).state : "";
      const src = { battery: 5, bypass: 4, normal: 3 }[srcText] ?? num(R.source), lv = round(num(R.battery)), rt = round(num(R.runtime));
      const outV = round(num(R.output_voltage)), outA = num(R.output_current);
      d.flow = { inV: round(num(R.input_voltage)), hz: round(num(R.input_frequency), 1), outV, batt: lv, runtime: rt, loadPct: round(num(R.load)),
        load: outV && outA ? Math.round(outV * outA) : null, source: src === 5 ? TR("battery_source") : TR("mains"), bypass: src === 4, ids: { in: R.input_voltage, out: R.output_voltage } };
      HIST.want.add(R.input_voltage); HIST.want.add(R.output_voltage); HIST.want.add(R.load);
      const stc = { 1: TR("passed"), 2: TR("warning"), 3: TR("error"), 4: TR("cancelled"), 5: TR("running_2"), 6: TR("no_test") }[num(R.selftest)]
        || { passed: TR("passed"), warning: TR("warning"), error: TR("error"), aborted: TR("cancelled"), in_progress: TR("running_2"), none: TR("no_test") }[ok(st(R.selftest)) ? st(R.selftest).state : ""];
      const bdRaw = ok(st(R.battery_replace)) ? st(R.battery_replace).state : "", bdm = bdRaw.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})$/) || bdRaw.match(/^(\d{4})-(\d{2})/);
      const bdate = !bdm ? bdRaw.slice(0, 10) : bdm[1].length === 4 ? `${bdm[2]}/${bdm[1]}` : `${bdm[1].padStart(2, "0")}/${bdm[2]}`;
      const nmc = ok(st(R.nmc_model)) ? st(R.nmc_model).state : null, bt = round(num(R.battery_temp)), bv = num(R.battery_voltage);
      d.ups = { bt, bv, bdate, nmc, selftest: stc, onBattSec: num(R.on_battery_seconds) };
      d.facts = [nmc ? [TR("network_card"), nmc] : [TR("runtime"), `${fmt(rt)} min`], bt != null ? [TR("battery_temp_short"), `${fmt(bt)} °C`] : [TR("battery_source"), `${fmt(lv)} %`], bdate ? [TR("battery_date"), bdate] : [TR("load_2"), `${fmt(round(num(R.load)))} %`], [TR("self_test"), stc === TR("passed") ? "✓ OK" : stc || "–"]];
      if (stc === TR("passed")) d.msgs.push(["ok", TR("self_test_passed"), [bv != null ? `${TR("battery")} ${fmt(bv, 1)} V` : "", bt != null ? `${fmt(bt)} °C` : ""].filter(Boolean).join(" · ")]);
      if (src === 5) { d.state = "alert"; d.msgs.unshift(["alert", TR("battery_operation"), TR("mains_failed_load_runs_on_battery")]); }
      d.facts = null;   // Kennzahlen stehen in der USV-Karte
      if (num(R.alarms) > 0) { d.state = "alert"; d.msgs.unshift(["alert", TR("n_alarms_at_the_ups", fmt(num(R.alarms))), ""]); }
      if (stc && [TR("warning"), TR("error")].includes(stc)) { if (d.state === "ok") d.state = "warn"; d.msgs.push(["warn", TR("self_test_n", stc), ""]); }
    }
    // Stromleiste
    if (Object.keys(m.outlets).length) {
      const names = o.outlet_names || {};
      d.outlets = Object.entries(m.outlets).map(([n, id]) => ({ n: +n, kind: +n % 8 === 0 ? "C19" : "C13", on: st(id)?.state === "on", name: names[n] || "" }));
      // apc_rack_power meldet derzeit alle Ausgänge als „aus“, obwohl Last anliegt → Zustand unbekannt
      d.outletsUnknown = d.outlets.every(x => !x.on) && power > 20;
      d.totalPower = power;
      d.facts = [[TR("power_output"), `${fmt(power)} W`], [TR("power"), `${fmt(num(R.current), 1)} A`], [TR("voltage"), `${fmt(num(R.voltage))} V`], (() => { const e = num(R.energy), e0 = HIST.energyStart?.[R.energy]; // Zählerstand seit Inbetriebnahme ist wenig aussagekräftig: lieber „heute“
        return e != null && e0 != null ? [TR("today_2"), `${fmt(e - e0, 1)} kWh`] : [TR("meter"), e >= 1000 ? `${fmt(e / 1000, 2)} MWh` : `${fmt(e)} kWh`]; })()];
      HIST.want.add(R.power); HIST.want.add(R.current); if (R.energy) HIST.want.add(R.energy);
      d.energyId = R.energy;
    }
    // Rekorder
    if (m.disks.length) {
      d.disks = m.disks.map((id, i) => { const x = id.match(/_(hdd|ssd|disk)_(\d+)$/) || []; return { n: +(x[2] || i + 1), label: (x[1] || "Disk").toUpperCase(), state: st(id)?.state === "on" ? "warn" : ok(st(id)) ? "ok" : "off" }; }).sort((p, q) => p.n - q.n);
      d.disks.filter(x => x.state === "warn").forEach(x => { d.state = "alert"; d.msgs.unshift(["alert", TR("bay_n_reports_a_problem", x.n, x.label), ""]); });
      d.raid = { used: num(R.storage), ...(o.storage || {}) };   // feste Angaben (RAID, Kapazität, Platten) aus dem Editor
      if (o.storage?.disk_label) d.disks.forEach(x => x.label = o.storage.disk_label);
      const TN = { continuous: [TR("continuous"), "--blue"], detections: [TR("detections"), "--purple"], timelapse: [TR("timelapse"), "--orange"] };
      const types = Object.entries(m.rec_types).map(([k, id]) => [TN[k]?.[0] || k, num(id) || 0, TN[k]?.[1] || "--teal"]).filter(t => t[1] >= 0.05);
      // Kameras am Rekorder (aus der Zuordnung, sonst über die Protect-Namensgebung gesucht)
      const cams = m.cameras || Object.keys(HASS?.states || {}).filter(id => /^camera\..+_high_resolution_channel$/.test(id));
      const dets = m.detections || cams.map(id => `binary_sensor.${id.slice(7).replace(/_high_resolution_channel$/, "")}_object_detected`).filter(id => st(id));
      dets.forEach(id => EVT.want.add(id));
      const camOn = cams.filter(id => ok(st(id)));
      if (num(R.recording) != null || types.length) d.rec = { days: Math.round((num(R.recording) || 0) / 86400), types, cams: cams.length, camsOn: camOn.length, events: dets.length ? EVT.count(dets) : null };
      if (cams.length) {
        if (camOn.length < cams.length) cams.filter(id => !ok(st(id))).forEach(id => { if (d.state === "ok") d.state = "warn"; d.msgs.unshift(["warn", TR("camera_offline"), (st(id)?.attributes.friendly_name || id).replace(/ High Resolution Channel$/i, "")]); });
      }
      d.model = `${d.model} · ${m.disks.length} ${TR("bays")}`;
      d.facts = null;
    }
    for (const b of d.blocks) if (b.type === "chart") chartOf(b, R);
    return d;
  }

  function buildModel(rack) {
    const s = rack.style || {};
    RACK = { name: rack.name, units: rack.units, badge: s.badge || "", plate: s.plate || "", label1: s.label1 || "", label2: s.label2 || "", power: rack.power || {}, color: s.color || "light", door: s.door || "mesh", labelColor: s.label_color || "", heatmap: !!s.heatmap };
    const front = [], rear = [];
    LABELS = Object.assign({}, ...rack.devices.map(r => r.labels || {}));
    const kids = [];
    for (const r of rack.devices) (r.parent ? kids : r.side === "rear0u" ? rear : front).push(buildDevice(r));
    // Geräte in einem Modulrahmen (z. B. Cloud Key): eigenes Popup, Zustand fließt in den Rahmen ein
    for (const k of kids) { const r = rack.devices.find(x => x.id === k.id); k.parent = r.parent; const f = front.find(x => x.id === k.parent); k.mod = f?.modules?.find(m => m.device === k.id) || null; k.frameName = f?.name || ""; }
    for (const f of front) { const ks = kids.filter(k => k.parent === f.id && k.mod); if (!ks.length) continue;
      f.kids = ks; f.passive = false; const ss = ks.filter(k => !k.passive).map(k => k.state); f.state = ss.includes("alert") ? "alert" : ss.includes("warn") ? "warn" : "ok"; }
    // Gruppen (z. B. USV + Zusatzbatterie) teilen sich Zustand und Meldungen des Hauptgeräts
    for (const d of front) if (d.group) { const g = front.find(x => x.id === d.group); if (g) d.state = g.state; }
    for (const d of front) { const sub = front.filter(x => x.group === d.id); if (sub.length) d.model = [d.model, ...sub.map(x => x.model.replace(/^APC /, ""))].join(" + "); }
    DEVICES = front; ZERO_U = rear; SLOTTED = kids;
    const pdu = rack.devices.find(r => r.side === "rear0u");
    PDU_IMG = pdu?.options?.vertical_image || "";
    const w = st(rack.wled?.entity_id);
    WLED.on = w?.state === "on";
    if (WLED.on && !WLED.loop && WLED.effects) { WLED.loop = true; requestAnimationFrame(wledFrame); }
    if (w) { const i = WLED.effects.findIndex(e => e[0].toLowerCase() === unescH(w.attributes.effect || "").toLowerCase()); WLED.fx = i < 0 ? 0 : i; }
  }

  /*@@PROTO_FUNCS@@*/

  // Echtes Seitenverhältnis der Frontfotos (Detailbild soll nie verzerrt sein); wird beim ersten Mal nachgeladen
  const IMG_AR = {};
  function imgAr(url) {
    if (!url) return null;
    if (url in IMG_AR) return IMG_AR[url];
    IMG_AR[url] = null;
    const im = new Image();
    im.onload = () => { IMG_AR[url] = im.naturalWidth / im.naturalHeight; if (!DEAD && S.sel) renderPanel(); };
    im.src = url;
    return null;
  }

  /* ---------- Kopfzeile ---------- */
  function header() {
    const st_ = worst();
    const inDetail = !!(S.sel && byId(S.sel));
    const nMsg = allDevices().flatMap(d => d.msgs || []).filter(m => m[0] === st_).length;
    const w = RAW?.wled?.entity_id && st(RAW.wled.entity_id);
    return `<div class="bar">
      ${inDetail ? `<button class="back pill" data-back aria-label="${TR("back_to_overview")}">${ICONS.chev}</button>` : ""}
      <div><h1>${RACK.name}</h1><div class="sub">${TR("n_u_n_used_n_active_devices", RACK.units, DEVICES.reduce((a, d) => a + d.h, 0), DEVICES.filter(d => !d.passive && !d.group).length + ZERO_U.length)}</div></div>
      <span class="chip ${st_}"><i></i>${st_ === "ok" ? TR("all_good") : TR(st_ === "warn" ? (nMsg === 1 ? "1_notice" : "n_notices") : (nMsg === 1 ? "1_fault" : "n_faults"), nMsg)}</span>
      ${w ? `<span class="wled-chip ${w.state === "on" ? "" : "off"}"><button class="wsw" data-wled-power role="switch" aria-checked="${w.state === "on"}" aria-label="${TR("switch_wled_on_or_off")}"></button><span class="wfx">${TR("wled_n", w.state === "on" ? (w.attributes.effect || TR("on")) : TR("off"))}</span></span>` : ""}
      <span class="spacer"></span>
      <span class="clock" id="clock"></span>
    </div>`;
  }

  /* ---------- Übersicht ---------- */
  // Übersicht: gemeinsame Daten, daraus vier Karten (auch als Module für eine eigene Übersicht)
  function ovData() {
    const active = allDevices().filter(d => !d.passive && !d.group);
    const ups = DEVICES.find(d => d.flow), pdu = ZERO_U.find(d => d.outlets) || DEVICES.find(d => d.outlets);
    const powered = DEVICES.filter(d => d.power).sort((a, b) => b.power - a.power);
    const total = pdu?.totalPower ?? (powered.length ? powered.reduce((a, d) => a + d.power, 0) : null);
    const cap = RACK.power.capacity_w || 2700, pct = total != null ? total / cap : 0;
    const other = Math.max(0, (total || 0) - powered.reduce((a, d) => a + d.power, 0));
    const segs = powered.map((d, i) => ({ name: d.name, id: d.id, w: d.power, c: `var(${SEG_COLORS[i % SEG_COLORS.length]})` }))
      .concat([{ name: powered.length ? "nicht zugeordnet" : TR("total"), w: other, c: "var(--label-3)" }]);
    const eId = pdu?.energyId, eNow = num(eId), eStart = HIST.energyStart[eId];
    const today = eNow != null && eStart != null ? eNow - eStart : null;
    const warnMsgs = active.flatMap(d => (d.msgs || []).filter(m => m[0] !== "ok").map(m => ({ d, m }))).sort((a, b) => (b.m[0] === "alert") - (a.m[0] === "alert"));
    const temps = DEVICES.filter(d => !d.passive).map(d => ({ d, t: d.sys?.temp ?? d.temp })).filter(x => x.t != null).sort((a, b) => b.t - a.t);
    const hot = temps[0];
    // Raumluft im Rack: eigene Sensoren (Editor → Rack), ohne Grenzwerte
    const rackT = (RAW?.temp_sensors || []).filter(id => st(id)).slice(0, 4).map(id => ({ id, name: st(id).attributes.friendly_name || id, ...valueOf(id) }));
    const chipT = !hot ? "off" : hot.t >= TEMP_ALERT ? "alert" : hot.t >= TEMP_WARN ? "warn" : "ok";
    const lv = ups?.flow.batt, rt = ups?.flow.runtime, bc = lv == null ? "var(--fill-2)" : lv < 20 ? "var(--red)" : lv < 50 ? "var(--orange)" : "var(--green)";
    const powerVals = HS(pdu?.R?.power, total || 0);
    const gw = DEVICES.find(d => d.ports && d.facts?.some(f => f[0] === TR("latency")));
    const poeSw = DEVICES.find(d => d.poe);
    return { active, bc, cap, chipT, eId, eNow, eStart, gw, hot, lv, other, pct, pdu, poeSw, powerVals, powered, rackT, rt, segs, temps, today, total, ups, warnMsgs };
  }
  // Energiekosten (nur mit Strompreis im Rack: power.price in €/kWh oder power.price_entity); Monat = heutiger Verbrauch hochgerechnet
  function energyCost(kwhToday) {
    const P = RAW?.power || {}, price = P.price_entity && ok(st(P.price_entity)) ? num(P.price_entity) : +P.price || null;
    if (!price || kwhToday == null) return null;
    const cur = P.currency || "€", h = Math.max(1, (Date.now() - new Date().setHours(0, 0, 0, 0)) / 3600e3), money = x => `${fmt(x, x < 10 ? 2 : 0)} ${cur}`;
    return { day: money(kwhToday * price), month: money(kwhToday / h * 24 * 30.4 * price) };
  }
  function ovPower(v) { const { active, bc, cap, chipT, eId, eNow, eStart, gw, hot, lv, other, pct, pdu, poeSw, powerVals, powered, rt, segs, temps, today, total, ups, warnMsgs } = v; return `<section class="card en">
      <h2>${TR("power")}</h2>
      <div class="en-head">
        <div class="en-big">${fmt(total)}<small>W</small></div>
        <div class="en-today"><b>${today != null ? fmt(today, 1) + " kWh" : "–"}</b><span>${TR("today")}${(() => { const c = energyCost(today); return c ? ` · ≈ ${c.day}` : ""; })()}</span>${(() => { const c = energyCost(today); return c ? `<em class="en-cost">${TR("n_month", c.month)}</em>` : ""; })()}</div>
      </div>
      <div class="en-bar" role="img" aria-label="${TR("ups_load_n", Math.round(pct * 100))}">
        ${segs.map(x => `<i style="width:${x.w / cap * 100}%;background:${x.c}"></i>`).join("")}
        <span class="en-warn" style="left:70%"></span>
      </div>
      <div class="en-scale"><span>${TR("n_of_ups_capacity", Math.round(pct * 100))}${powered.length ? "" : " · " + TR("according_to_the_pdu")}</span><span>${fmt(cap / 1000, 1)} kW</span></div>
      ${ups ? `<button class="ups-bar" data-id="${selOf(ups)}" aria-label="${TR("ups_battery_n_percent_n_minutes_runtime", lv, rt)}">
        <div class="en-bar bat"><i style="width:${lv || 0}%;background:${bc}"></i></div>
        <div class="en-scale"><span>${TR("battery")} <b>${fmt(lv)} %</b> · ${fmt(rt)} min</span><span class="ups-ok" style="${ups.flow.source === TR("mains") ? "" : "color:var(--red)"}"><i class="dot ${ups.flow.source === TR("mains") ? "ok" : ""}" style="${ups.flow.source === TR("mains") ? "" : "background:var(--red)"}"></i>${ups.flow.bypass ? "Bypass" : ups.flow.source === TR("mains") ? TR("on_mains") : TR("battery_operation")}</span></div></button>` : ""}
      ${powered.length ? `<div class="en-list">${segs.slice(0, -1).slice(0, 5).map(x => `<button data-id="${x.id}"><i style="background:${x.c}"></i><span>${x.name}</span><b>${fmt(x.w)} W</b></button>`).join("")}
        <div class="rest"><i style="background:var(--label-3)"></i><span>${TR("other")}</span><b>${fmt(segs.slice(5).reduce((a, x) => a + x.w, 0))} W</b></div></div>` : ""}
      <div class="ov-chart"><div class="ov-leg"><span><i style="background:var(--blue)"></i>${TR("power_24_h")}</span><span>Ø ${fmt(Math.round(powerVals.reduce((a, b) => a + b, 0) / powerVals.length))} W · ${TR("peak")} ${fmt(Math.round(Math.max(...powerVals)))} W</span></div>
        ${lazy((W, H) => { const lo = Math.min(...powerVals) * .9, hi = Math.max(...powerVals) * 1.08 || 1; return chartMulti([{ v: powerVals, color: css("--blue"), fill: true }], { lo, hi, W, H }); })}</div>
    </section>`; }
  const rackRows = L => L.length ? `<span class="zh">${TR("rack_sensor")}</span><span class="zh">${TR("temperature")}</span>
        ${L.map(x => `<span class="zn ${x.name.length > 16 ? "long" : ""}" title="${x.name}">${x.name}</span><b>${x.v}${x.u ? " " + x.u : ""}</b>`).join("")}` : "";
  function ovTemp(v) { const { active, bc, cap, chipT, eId, eNow, eStart, gw, hot, lv, other, pct, pdu, poeSw, powerVals, powered, rackT, rt, segs, temps, today, total, ups, warnMsgs } = v; return `<section class="card en th3">
      <h2>${TR("temperature")} ${!hot && rackT.length ? "" : `<span class="chip ${chipT}" style="text-transform:none;letter-spacing:0"><i></i>${chipT === "alert" ? TR("too_hot") : chipT === "warn" ? "Warm" : chipT === "off" ? TR("no_values") : "Normal"}</span>`}</h2>
      ${hot ? `<div class="en-head">
        <div class="en-big">${fmt(hot.t)}<small>°C</small></div>
        <div class="en-today"><b>${hot.d.name}</b><span>${TR("warmest_device")}</span></div>
      </div>
      <div class="tscale" role="img" aria-label="${TR("warmest_device_n_degrees", hot.t)}">
        <i class="tz ok" style="width:${tpd(TEMP_WARN)}%"></i><i class="tz warn" style="width:${tpd(TEMP_ALERT) - tpd(TEMP_WARN)}%"></i><i class="tz alert" style="width:${100 - tpd(TEMP_ALERT)}%"></i>
        <em class="tmark out" style="left:${tpd(hot.t)}%"></em>
      </div>
      <div class="en-scale"><span>${TR(rackT.length ? "device_temperatures" : "device_temperatures_no_rack_sensors")}</span><span>${TR("limit_n", `${TEMP_WARN} °C`)}</span></div>
      <div class="ztab dev">
        ${rackRows(rackT)}
        <span class="zh ${rackT.length ? "dv l" : ""}">${TR("device")}</span><span class="zh ${rackT.length ? "dv" : ""}">${TR("temperature")}</span>
        ${temps.slice(0, 6 - rackT.length).map(({ d, t }) => `<button class="zn ${d.name.length > 16 ? "long" : ""}" data-id="${selOf(d)}" title="${d.name}">${d.name}</button><b style="color:${t >= TEMP_ALERT ? "var(--red)" : t >= TEMP_WARN ? "var(--warn-ink)" : "var(--label)"}">${fmt(t)} °C</b>`).join("")}
      </div>` : rackT.length ? `<div class="ztab dev">${rackRows(rackT)}</div>` : `<p class="note">${TR("no_temperature_values_available")}</p>`}
    </section>`; }
  function ovHints(v) { const { active, bc, cap, chipT, eId, eNow, eStart, gw, hot, lv, other, pct, pdu, poeSw, powerVals, powered, rt, segs, temps, today, total, ups, warnMsgs } = v; return `${warnMsgs.length ? `<section class="card wide hints"><h2><span>${TR("notices")} <i class="cnt ${warnMsgs.some(x => x.m[0] === "alert") ? "alert" : ""}">${warnMsgs.length}</i></span>${warnMsgs.length > 2 ? `<em>${TR("n_more_2", warnMsgs.length - 2)}</em>` : ""}</h2><div class="hint-grid">
      ${warnMsgs.slice(0, 2).map(({ d, m }) => `<button class="hint ${m[0]}" data-id="${selOf(d)}">
        <span class="hic">${ICONS.warn}</span>
        <span class="ht"><b>${m[1]}</b><span><i>${d.name}</i>${m[2]}</span></span><span class="chev">›</span></button>`).join("")}
    </div></section>` : ""}`; }
  function ovStats(v) { const { active, bc, cap, chipT, eId, eNow, eStart, gw, hot, lv, other, pct, pdu, poeSw, powerVals, powered, rt, segs, temps, today, total, ups, warnMsgs } = v; return `<div class="stats wide">
      ${gw ? `<button data-id="${gw.id}"><span>Internet</span><b>${gw.facts.find(f => f[0] === TR("latency"))[1].replace(" ms", "")}<small>ms</small></b><em>${TR("latency")}</em></button>` : ""}
      ${poeSw ? `<button data-id="${poeSw.id}"><span>PoE</span><b>${fmt(poeSw.poe.used)}<small>W</small></b><em>${poeSw.poe.budget ? TR("of_n", `${poeSw.poe.budget} W`) : poeSw.name}</em></button>` : ""}
      ${pdu ? `<button data-id="${pdu.id}"><span>${TR("pdu")}</span><b>${fmt(num(pdu.R?.current), 1)}<small>A</small></b><em>${pdu.facts[2][1]}</em></button>` : ""}
      ${ups ? `<button data-id="${selOf(ups)}"><span>${TR("ups")}</span><b>${fmt(ups.flow.loadPct)}<small>%</small></b><em>${TR("load_2")} · ${fmt(ups.flow.runtime)} min</em></button>` : ""}
    </div>`; }
  // Pseudo-Gerät für die eigene Übersicht (Module mit beliebigen Entitäten)
  function ovModel() { return { id: "__ov", name: RACK.name, model: "", R: {}, msgs: [], blocks: RAW?.overview?.blocks || [], options: { grid: true } }; }
  function overview() {
    if (RAW?.overview?.blocks?.length) return ovGrid();
    const v = ovData();
    return `<div class="ov">${ovPower(v)}${ovTemp(v)}${ovHints(v)}${ovStats(v)}</div>`;
  }
  function ovGrid() {
    const d = ovModel(), G = rdGeometry(RAW?.display);
    const cells = d.blocks.map((b, bi) => {
      const f = BLOCK_RENDER[b.type]; if (!f) return "";
      const html = f(d, b), l = b.layout || {}, w = Math.max(1, Math.min(12, l.w || 12)), h = Math.max(1, l.h || 3), fixed = Number.isInteger(l.x) && Number.isInteger(l.y);
      const st = fixed ? `grid-column:${l.x + 1} / span ${Math.min(w, 12 - l.x)} !important;grid-row:${l.y + 1} / span ${h} !important` : `grid-column:span ${w} !important;grid-row:span ${h} !important`;
      if (!html) return EDIT_HOOK ? `<section data-bi="${bi}" style="${st}" class="gcell card empty-mod"><h2>${rdCatalog().blocks[b.type]?.name || b.type}</h2>${rdSkeleton(b.type)}</section>` : "";
      return html.replace(/<(section|div) class="/, `<$1 data-bi="${bi}" style="${st}" class="gcell card `);
    }).join("");
    return `<div class="dgrid gm ovg" style="--gc:12;--gr:${G.frows || 15}">${cells}</div>`;
  }
  const tpd = t => Math.max(0, Math.min(100, (t - 20) / (100 - 20) * 100));

  /* ---------- Gerätekarten mit echten Verläufen ---------- */
  /* ---------- Verläufe als Zeilen: jeder Wert mit eigener Skala, aktuellem Wert und Min/Max ---------- */
  // Skala je Einheit: Prozent 0–100, Temperatur 20 °C bis über die Warngrenze, Mengen ab 0 – kleine Schwankungen bleiben klein
  function trendRange(v, unit, warn) {
    const lo = Math.min(...v), hi = Math.max(...v);
    if (unit === "%") return [0, Math.max(100, hi)];
    if (unit === "°C") return [Math.min(20, lo - 5), Math.max(warn != null ? warn + 5 : 90, hi + 5)];
    if (unit === "V") return [Math.min(lo, 200) - 5, Math.max(hi, 250) + 5];
    return [Math.min(0, lo), Math.max(hi * 1.25, warn != null ? warn * 1.05 : 0, 1e-6)];
  }
  // Gleitender Mittelwert (3 Punkte) gegen Treppen- und Zickzack-Effekte bei ganzzahligen Sensoren
  const smooth = v => v.map((y, i) => (v[Math.max(0, i - 1)] + y + v[Math.min(v.length - 1, i + 1)]) / 3);
  function sparkSvg(v, color, W, H, warn, range) {
    const [lo, hi] = range || trendRange(v, "", warn), s = smooth(smooth(v));
    const X = i => (i / (s.length - 1)) * (W - 6) + 1, Y = y => 3 + (1 - (Math.min(hi, Math.max(lo, y)) - lo) / ((hi - lo) || 1)) * (H - 6);
    const P = s.map((y, i) => [X(i), Y(y)]);
    let d = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      d += `C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    const gid = "s" + Math.random().toString(36).slice(2, 7), showWarn = warn != null && warn <= hi;
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <line x1="0" x2="${W}" y1="${H - .5}" y2="${H - .5}" stroke="${css("--sep")}" stroke-width="1"/>
      ${showWarn ? `<line x1="0" x2="${W}" y1="${Y(warn)}" y2="${Y(warn)}" stroke="${css("--orange")}" stroke-dasharray="3 3" stroke-width="1" opacity=".8"/>` : ""}
      <path d="${d}L${P.at(-1)[0]},${H}L${P[0][0]},${H}Z" fill="url(#${gid})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${P.at(-1)[0]}" cy="${Y(v.at(-1))}" r="3" fill="${color}" stroke="var(--glass)" stroke-width="1.5"/></svg>`;
  }
  // series: [{ label, id, cur, unit, color, dec, warn }]
  // Kennzahl-Kacheln: großer Wert, Pegel auf fester Skala (mit Warngrenze), darunter eine flache 24-Std.-Kurve.
  // Die Kurve skaliert auf ihren eigenen Bereich, aber mit Mindestspanne – Form sichtbar, ohne Rauschen aufzublasen.
  function trendCard(title, series, sub = TR("24_h")) {
    const tiles = series.filter(s => s.id || s.cur != null).map(s => {
      const v = HS(s.id, s.cur ?? 0), dec = s.dec ?? 0, cur = s.cur ?? v.at(-1), col = css(s.color || "--blue");
      const [flo, fhi] = trendRange(v, s.unit, s.warn), lo = Math.min(...v), hi = Math.max(...v), span = Math.max(hi - lo, (fhi - flo) * .15);
      const mid = (lo + hi) / 2, range = [Math.max(flo, mid - span * .6), Math.min(fhi, mid + span * .6)];
      const lvl = s.unit === "%" || s.unit === "°C", pct = x => Math.max(0, Math.min(100, (x - flo) / (fhi - flo) * 100));
      const st = s.warn != null && cur >= s.warn ? "alert" : s.warn != null && cur >= s.warn - 5 ? "warn" : "";
      return `<div class="mt ${st}" style="--c:var(${s.color || "--blue"})">
        <div class="mth"><span>${s.label}</span>${hi - cur >= (fhi - flo) * .04 ? `<em>max ${fmt(hi, dec)}</em>` : ""}</div>
        <b class="mtv">${fmt(cur, dec)}<small>${s.unit || ""}</small></b>
        ${lvl ? `<div class="mtl"><i style="width:${pct(cur).toFixed(1)}%"></i>${s.warn != null ? `<u style="left:${pct(s.warn).toFixed(1)}%"></u>` : ""}</div>` : ""}
        ${lazy((W, H) => sparkSvg(v, col, W, H, null, range))}</div>`;
    }).join("");
    return tiles ? `<section class="card mtc"><h2>${title} <em>${sub}</em></h2><div class="mtw"><div class="mts">${tiles}</div></div></section>` : "";
  }

  function sysCard(d) {
    const s = d.sys;
    return trendCard("System", [
      s.cpu != null && { label: TR("processor"), id: s.ids.cpu, cur: s.cpu, unit: "%", color: "--blue" },
      s.ram != null && { label: TR("memory"), id: s.ids.ram, cur: s.ram, unit: "%", color: "--indigo" },
      { label: TR("temperature"), id: s.ids.temp, cur: s.temp, unit: "°C", color: "--orange", warn: TEMP_WARN },
    ].filter(Boolean));
  }
  function sysCardOld(d) {
    const s = d.sys, cpu = HS(s.ids.cpu, s.cpu), ram = HS(s.ids.ram, s.ram), tmp = HS(s.ids.temp, s.temp);
    return `<section class="card grow"><h2>System <em>${TR("24_h")}</em></h2>
      <div class="serleg">${s.cpu != null ? `<span><i style="background:var(--blue)"></i>CPU <b>${fmt(s.cpu)} %</b></span>` : ""}${s.ram != null ? `<span><i style="background:var(--indigo)"></i>RAM <b>${fmt(s.ram)} %</b></span>` : ""}<span><i style="background:var(--orange)"></i>Temp. <b>${fmt(s.temp)} °C</b></span></div>
      ${lazy((W, H) => chartMulti([s.cpu != null && { v: cpu, color: css("--blue"), fill: true }, s.ram != null && { v: ram, color: css("--indigo") }, { v: tmp, color: css("--orange") }].filter(Boolean), { lo: 0, hi: 100, W, H }))}
      <div class="mini" style="margin-top:10px"><span>${TR("peak")} ${s.cpu != null ? `<b>${Math.round(Math.max(...cpu))} %</b> · ` : ""}<b>${Math.round(Math.max(...tmp))} °C</b></span>${s.ram != null ? `<span>Ø RAM <b>${Math.round(ram.reduce((a, b) => a + b) / ram.length)} %</b></span>` : ""}</div>
    </section>`;
  }
  function voltCard(d) {
    const f = d.flow;
    return trendCard(TR("voltage"), [
      { label: TR("input"), id: f.ids.in, cur: f.inV, unit: "V", color: "--orange" },
      { label: TR("output"), id: f.ids.out, cur: f.outV, unit: "V", color: "--green" },
    ]);
  }
  function voltCardOld(d) {
    const f = d.flow, vin = HS(f.ids.in, f.inV), vout = HS(f.ids.out, f.outV);
    const lo = Math.min(...vin, ...vout) - 3, hi = Math.max(...vin, ...vout) + 3;
    return `<section class="card grow"><h2>${TR("voltage")} <em>${TR("24_h")}</em></h2>
      <div class="serleg"><span><i style="background:var(--orange)"></i>${TR("input")} <b>${fmt(f.inV)} V</b></span><span><i style="background:var(--green)"></i>${TR("output")} <b>${fmt(f.outV)} V</b></span></div>
      ${lazy((W, H) => chartMulti([{ v: vin, color: css("--orange") }, { v: vout, color: css("--green") }], { lo, hi, W, H }))}
      <div class="mini" style="margin-top:10px"><span>${TR("input_min")} <b>${Math.round(Math.min(...vin))} V</b> · max <b>${Math.round(Math.max(...vin))} V</b></span><span>${f.hz != null ? `${fmt(f.hz, 1)} Hz` : ""}</span></div>
    </section>`;
  }
  // Speicher wie im UNVR: Status, Belegungsbalken (belegt/frei/Schutz), Laufwerksliste
  function diskCard(d) {
    const r = d.raid, okN = d.disks.filter(x => x.state === "ok").length, allOk = okN === d.disks.length;
    const cap = r.capacity_tb, used = r.used != null && cap ? cap * r.used / 100 : null, prot = r.protection_tb || 0, tot = cap ? cap + prot : null;
    const tb = x => x >= 1 ? `${fmt(x, 2)} TB` : `${fmt(x * 1000)} GB`;
    const info = n => (r.disks || []).find(x => x.n === n) || {};
    // Ring wie in der UNVR-Oberfläche: Belegt / Frei / Schutz, in der Mitte der Füllstand
    const RR = 46, C = 2 * Math.PI * RR, segs = tot ? [[used, "--blue"], [cap - used, "--label-3"], [prot, "--purple"]].filter(s => s[0] > 0) : r.used != null ? [[r.used, "--blue"], [100 - r.used, "--fill-2"]] : [];
    // Jeder vorhandene Anteil bleibt sichtbar (mind. 5 % des Umfangs), auch wenn z. B. nur 0,5 % frei sind
    const sum = segs.reduce((s, x) => s + x[0], 0) || 1, gap = 0, MIN = C * .05;
    const raw = segs.map(([v]) => C * v / sum), small = raw.filter(x => x < MIN), big = raw.reduce((s, x) => s + (x >= MIN ? x : 0), 0);
    const lens = raw.map(x => x < MIN ? MIN : x * (C - MIN * small.length) / (big || 1)); let off = 0;
    const arcs = segs.map(([, c], i) => { const len = Math.max(0.5, lens[i] - gap), el = `<circle cx="56" cy="56" r="${RR}" fill="none" stroke="var(${c})" stroke-width="12" stroke-dasharray="${len.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += lens[i]; return el; }).join("");
    const pct = r.used != null ? r.used : used != null && cap ? used / cap * 100 : null;
    const rows = tot ? [[TR("used_2"), tb(used), "--blue"], [TR("free_2"), tb(cap - used), "--label-3"], prot && [TR("protection"), tb(prot), "--purple"]].filter(Boolean) : pct != null ? [[TR("used_2"), `${fmt(pct)} %`, "--blue"]] : [];
    const ring = segs.length ? `<div class="sring"><div class="ring"><svg viewBox="0 0 112 112">${arcs}</svg><div class="c"><b>${fmt(pct)}<small>%</small></b><span>${TR("used")}</span></div></div>
        <div class="srows"><div class="sstat ${allOk ? "ok" : "warn"}"><i></i>${allOk ? TR("fully_functional") : TR(d.disks.length - okN === 1 ? "check_n_drive" : "check_n_drives", d.disks.length - okN)}</div>
          ${rows.map(([k, v, c]) => `<div class="srow"><span><i style="background:var(${c})"></i>${k}</span><b>${v}</b></div>`).join("")}
          ${tot ? `<div class="srow tot"><span>${TR("total")}</span><b>${tb(tot)}</b></div>` : ""}</div></div>` : `<div class="sstat ${allOk ? "ok" : "warn"}"><i></i>${allOk ? TR("fully_functional") : TR("check_drives")}</div>`;
    // Schächte als Kacheln nebeneinander (wie die Laufwerksansicht der UNVR)
    const bays = `<div class="dbays" style="grid-template-columns:repeat(${Math.min(4, d.disks.length)},minmax(0,1fr))">${d.disks.map(x => { const k = info(x.n); return `<div class="dbay ${x.state}" title="${k.model || ""}"><div class="bt"><i></i><b>${x.label} ${x.n}</b></div><span>${x.state === "ok" ? "Optimal" : x.state === "warn" ? TR("check") : TR("no_data")}</span><em>${k.size || ""}${k.model ? ` ${TR("bullet_n", k.model)}` : ""}</em></div>`; }).join("")}</div>`;
    return `<section class="card"><h2>${TR("storage")} <em>${[r.raid, `${d.disks.length} ${r.disk_label || TR("drives")}`, cap && `${fmt(cap, 2)} TB`].filter(Boolean).join(" · ")}</em></h2>
      ${ring}${bays}
    </section>`;
  }
  // USV-Karte: großer Akku-Ring mit Reserve, Betriebsart in Klartext, schmaler Stromweg Netz → USV → Last, Kennwerte als Kacheln
  function upsFlow(d) {
    const f = d.flow, u = d.ups || {}, onBatt = f.source !== TR("mains"), bypass = !!f.bypass, charging = !onBatt && !bypass && f.batt != null && f.batt < 99.5;
    const bp = Math.max(0, Math.min(100, f.batt ?? 0)), lp = Math.max(0, Math.min(100, f.loadPct ?? 0));
    const bcol = bp < 20 ? "--red" : bp < 50 ? "--orange" : "--green", mcol = bypass ? "--yellow" : onBatt ? "--orange" : "--green";
    const mode = bypass ? ["Bypass", "warn", TR("load_runs_directly_on_mains")] : onBatt ? [TR("battery_mode"), "alert", TR("mains_failed_battery_supplies")] : [TR("on_mains"), "ok", charging ? TR("battery_charging") : TR("everything_powered")];
    const RR = 52, C = 2 * Math.PI * RR;
    const ring = `<svg viewBox="0 0 124 124" class="ug-svg"><circle cx="62" cy="62" r="${RR}" class="ug-tr"/>
      <circle cx="62" cy="62" r="${RR}" class="ug-v" style="--c:var(${bcol})" stroke-dasharray="${(C * bp / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 62 62)"/></svg>`;
    // Stromweg wie im Gerät: Online-USV (Doppelwandlung). Netz → Gleichrichter → DC-Zwischenkreis (Akku) → Wechselrichter → Last,
    // parallel dazu der statische Bypass. Die Leuchtpunkte setzt eine Schleife anhand der Uhrzeit (kein Springen beim Neuzeichnen).
    const online = !/smt|smc|line.?interactive|back.?ups|\bbx\d/i.test(d.model || "");
    const Y = 72, YB = 38, NX = 24, LX = 376, J1 = 70, J2 = 330, RX = 122, IX = 278, BW = 66, BX = 200, BYB = 102;
    const P = { plug: "M8 2h2v5h4V2h2v5h1a1 1 0 0 1 1 1v4a6 6 0 0 1-5 5.9V22h-2v-4.1A6 6 0 0 1 6 12V8a1 1 0 0 1 1-1h1z", rack: "M5 2h14a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm1 2v3h12V4Zm0 5v3h12V9Zm0 5v3h12v-3Z" };
    const S = 17, mains = !onBatt && !bypass;
    const wire = (dd, on, c) => `<path d="${dd}" class="ul ${on ? "on" : ""}" style="--c:var(${c})"/>`;
    // Bewegungspfade: Punkte in festem Abstand, Position kommt aus upsDots()
    const mp = [];
    const motion = (pts, c) => { let len = 0; for (let n = 1; n < pts.length; n++) len += Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]);
      const m = mp.length; mp.push(`<path class="um" d="M${pts.map(p => p.join(",")).join(" L")}"/>`);
      return Array.from({ length: Math.max(2, Math.round(len / 26)) }, (_, q) => `<circle r="3" class="ud" data-m="${m}" data-q="${q}" data-n="${Math.max(2, Math.round(len / 26))}" style="--c:var(${c})" cx="-9" cy="-9"/>`).join(""); };
    let dts = "";
    if (mains) dts += motion([[NX + S, Y], [RX - BW / 2, Y]], "--green") + motion([[RX + BW / 2, Y], [IX - BW / 2, Y]], "--green") + motion([[IX + BW / 2, Y], [LX - S, Y]], "--green");
    if (mains && charging) dts += motion([[BX, Y], [BX, BYB - 11]], "--green");
    if (onBatt && !bypass) dts += motion([[BX, BYB - 11], [BX, Y], [IX - BW / 2, Y]], "--orange") + motion([[IX + BW / 2, Y], [LX - S, Y]], "--orange");
    if (bypass) dts += motion([[NX + S, Y], [J1, Y], [J1, YB], [J2, YB], [J2, Y], [LX - S, Y]], "--yellow");
    const sw = bypass ? `<line x1="${BX - 12}" y1="${YB}" x2="${BX + 12}" y2="${YB}" class="usw on"/>` : `<line x1="${BX - 12}" y1="${YB}" x2="${BX + 10}" y2="${YB - 10}" class="usw"/>`;
    const box = (x, t1, t2, on, c) => `<rect x="${x - BW / 2}" y="${Y - 13}" width="${BW}" height="26" rx="4" class="ubx ${on ? "on" : ""}" style="--c:var(${c})"/><text x="${x}" y="${Y + 4}" text-anchor="middle" class="ubt">${t1}</text><text x="${x}" y="${Y + 26}" text-anchor="middle" class="ubs">${t2}</text>`;
    const node = (x, on, c, ic, name, val) => `<rect x="${x - S}" y="${Y - S}" width="${2 * S}" height="${2 * S}" rx="11" class="un ${on ? "on" : ""}" style="--c:var(${c})"/>
      <g transform="translate(${x - 9.5},${Y - 9.5}) scale(.79)" class="uic ${on ? "on" : ""}" style="--c:var(${c})"><path d="${ic}"/></g>
      <text x="${x}" y="${Y + S + 15}" text-anchor="middle" class="uval">${val}</text><text x="${x}" y="${Y + S + 27}" text-anchor="middle" class="ulb">${name}</text>`;
    const bfill = (34 * bp / 100).toFixed(1);
    const path = `<svg viewBox="0 0 400 120" class="upath" data-v="${(40 + lp * 0.8).toFixed(0)}">
      <rect x="${J1 - 14}" y="12" width="${J2 - J1 + 28}" height="${BYB + 5}" rx="6" class="uenc"/>
      <g class="ubl"><rect x="${BX - 52}" y="4" width="104" height="16" rx="8"/><text x="${BX}" y="15.5" text-anchor="middle">${online ? TR("online_ups") : "Line-Interactive"}</text></g>
      ${wire(`M${NX + S},${Y} L${RX - BW / 2},${Y}`, mains || bypass, bypass ? "--yellow" : "--green")}
      ${wire(`M${J1},${Y} L${J1},${YB} L${BX - 12},${YB} M${BX + 12},${YB} L${J2},${YB} L${J2},${Y}`, bypass, "--yellow").replace('class="ul ', 'class="ul byp ')}
      ${sw}<circle cx="${BX - 12}" cy="${YB}" r="2.2" class="ujn"/><circle cx="${BX + 12}" cy="${YB}" r="2.2" class="ujn"/>
      <text x="${J1 + 8}" y="${YB - 5}" class="ulb">${bypass ? TR("bypass_active") : "Bypass"}</text>
      ${wire(`M${RX + BW / 2},${Y} L${IX - BW / 2},${Y}`, !bypass, onBatt ? "--orange" : "--green")}
      ${wire(`M${BX},${Y} L${BX},${BYB - 11}`, onBatt || charging, onBatt ? "--orange" : "--green")}
      ${wire(`M${IX + BW / 2},${Y} L${LX - S},${Y}`, true, mcol)}
      
      ${box(RX, "AC → DC", TR("rectifier"), mains, "--green")}${box(IX, "DC → AC", TR("inverter"), !bypass, onBatt ? "--orange" : "--green")}
      <rect x="${BX - 21}" y="${BYB - 11}" width="40" height="22" rx="5" class="ubat"/><rect x="${BX + 20}" y="${BYB - 4}" width="3" height="8" rx="1.5" class="ubatk"/>
      <rect x="${BX - 18}" y="${BYB - 8}" width="${bfill}" height="16" rx="3" style="fill:var(${bcol})"/>
      
      ${node(NX, !onBatt, "--green", P.plug, onBatt ? TR("mains_off") : f.hz ? `${fmt(f.hz, 1)} Hz` : TR("mains"), onBatt ? "–" : `${fmt(f.inV)} V`)}
      ${node(LX, true, mcol, P.rack, TR("load_2"), f.load != null ? `${fmt(f.load)} W` : `${fmt(lp)} %`)}
      ${mp.join("")}${dts}</svg>`;
    const cell = (k, v, s, c) => `<div class="ukc"><span>${k}</span><b${c ? ` style="color:var(${c})"` : ""}>${v}</b>${s ? `<em>${s}</em>` : ""}</div>`;
    const age = (() => { const m = (u.bdate || "").match(/^(\d{2})\/(\d{4})$/); if (!m) return ""; const mo = (new Date().getFullYear() - +m[2]) * 12 + new Date().getMonth() + 1 - +m[1]; return mo >= 12 ? TR("since_n", TR("n_years_n_months", Math.floor(mo / 12), mo % 12)) : TR("since_n", TR("n_months", mo)); })();
    // Kacheln nur mit dem, was der Stromweg nicht schon zeigt: Akku-Zustand und Wartung
    const cells = [
      cell(TR("temperature"), u.bt != null ? `${fmt(u.bt)} °C` : "–", u.bt != null ? (u.bt >= 40 ? `${TR("battery")} · ${TR("too_warm")}` : `${TR("battery")} · normal`) : TR("battery"), u.bt >= 40 ? "--orange" : ""),
      cell(TR("voltage"), u.bv != null ? `${fmt(u.bv, 1)} V` : "–", TR("battery")),
      cell(TR("installed"), u.bdate || "–", age ? age.replace("seit", "vor") : TR("battery")),
      cell(TR("self_test"), u.selftest === TR("passed") ? "✓ OK" : u.selftest || "–", u.selftest === TR("passed") ? TR("passed") : "", u.selftest && u.selftest !== TR("passed") ? "--orange" : ""),
    ].join("");
    return `<section class="card wide ups2" style="--uc:var(${mcol})">
      <div class="uh">
        <div class="ug">${ring}<div class="ugc"><b>${fmt(bp)}<small>%</small></b><span>${charging ? TR("charging") : onBatt ? TR("discharging") : TR("battery")}</span></div></div>
        <div class="ui">
          <span class="umode ${mode[1]}"><i></i>${mode[0]}</span>
          <b class="ut">${mode[2]}</b>
          <span class="us">${fmt(lp)} % ${TR("load_lower")}${f.runtime != null ? ` · <b>${fmt(f.runtime)} min</b> ${TR("runtime")}` : ""}</span>
        </div>
      </div>
      ${path}
      <div class="ukv">${cells}</div>
    </section>`;
  }
  // Leuchtpunkte im USV-Stromweg: Position nur aus der Uhrzeit (gleichmäßige Geschwindigkeit in px/s), daher kein Springen
  function placeDots() {
    const t = performance.timeOrigin + performance.now();
    ROOT.querySelectorAll("svg.upath").forEach(svg => {
      const v = +svg.dataset.v || 50, ms = svg.querySelectorAll("path.um");
      svg.querySelectorAll("circle.ud").forEach(c => {
        const p = ms[+c.dataset.m]; if (!p) return;
        const L = p._len || (p._len = p.getTotalLength()), n = +c.dataset.n, s = ((t / 1000 * v) + (+c.dataset.q) * L / n) % L;
        const pt = p.getPointAtLength(s); c.setAttribute("cx", pt.x.toFixed(1)); c.setAttribute("cy", pt.y.toFixed(1));
      });
    });
  }
  function upsDots() {
    if (DEAD) return;
    const svgs = ROOT.querySelectorAll("svg.upath");
    if (!svgs.length) { setTimeout(upsDots, 500); return; }   // keine USV offen: selten nachsehen
    requestAnimationFrame(upsDots);
    // Auf dem Pi (lite) reichen 30 Bilder pro Sekunde
    const now = performance.now(); if (WRAP.classList.contains("lite") && now - (upsDots.t || 0) < 32) return; upsDots.t = now;
    placeDots();
  }
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(upsDots);
  function recCard(d) {
    const r = d.rec, R = 52, C = 2 * Math.PI * R; let off = 0;
    const arcs = r.types.map(([n, v, c]) => { const a = `<circle cx="62" cy="62" r="${R}" fill="none" stroke="var(${c})" stroke-width="14" stroke-dasharray="${Math.max(0.5, C * v / 100)} ${C}" stroke-dashoffset="${-off}"/>`; off += C * v / 100; return a; }).join("");
    return `<section class="card grow"><h2>${TR("recording_2")} <em>${r.cams ? TR("n_of_n_cameras", r.camsOn, r.cams) : TR("retention")}</em></h2>
      <div class="rec">
        <div class="ring"><svg viewBox="0 0 124 124"><circle cx="62" cy="62" r="${R}" fill="none" stroke="var(--fill-2)" stroke-width="14"/>${arcs}</svg><div class="c"><b>${r.days}</b><span>${TR("days")}</span></div></div>
        <div class="rows">${r.types.map(([n, v, c]) => `<div class="row"><span><i style="background:var(${c})"></i>${n}</span><b>${fmt(v, v < 1 ? 1 : 0)} %</b></div>`).join("")}
          ${r.events != null ? `<div class="row" style="padding-top:8px;border-top:1px solid var(--sep)"><span>${TR("detections_today")}</span><b>${fmt(r.events)}</b></div>` : ""}</div>
      </div>
    </section>`;
  }

  const actLevel = p => p.rx == null && p.tx == null ? -1 : Math.min(4, Math.round(Math.log10(1 + (p.rx || 0) + (p.tx || 0)) * 1.5));
  // Blinktakt der Port-LEDs am Rack folgt dem echten Verkehr: viel Durchsatz = schnelles Flackern
  function ledDur(p, h) {
    if (p.rx == null && p.tx == null) return (0.12 + (h % 9) * 0.07).toFixed(2);
    const t = (p.rx || 0) + (p.tx || 0);
    return (t < 0.02 ? 2.6 : Math.max(0.06, 0.95 - Math.log10(1 + t) * 0.3)).toFixed(2);
  }
  function rate(x) {
    if (x == null) return "–";
    if (x >= 1000) return `${fmt(x / 1000, 2)} Gbit/s`;
    if (x >= 1) return `${fmt(x, x < 10 ? 1 : 0)} Mbit/s`;
    return `${fmt(x * 1000)} kbit/s`;
  }
  // Live-Kurve eines Ports: Download nach oben, Upload nach unten gespiegelt
  // Port-Historie: Balken je 2 Minuten über die letzte Stunde (aus dem Live-Puffer), Download nach oben, Upload nach unten
  const HIST_SPAN = 60 * 60e3, HIST_BINS = 30;
  function portBins(id, now) {
    const all = LIVE[id] || [], w = HIST_SPAN / HIST_BINS, out = [];
    let k = 0, last = null;
    for (let b = 0; b < HIST_BINS; b++) {
      const t0 = now - HIST_SPAN + b * w, t1 = t0 + w, vals = [];
      while (k < all.length && all[k][0] < t1) { if (all[k][0] >= t0) vals.push(all[k][1]); else last = all[k][1]; k++; }
      if (vals.length) last = vals.at(-1);
      out.push(vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : last);
    }
    const cur = num(id); if (cur != null) out[HIST_BINS - 1] = cur;
    return out;
  }
  function liveSvg(p) {
    const now = Date.now(), rx = portBins(p.ids.rx, now), tx = portBins(p.ids.tx, now);
    const mx = Math.max(0.01, ...rx.filter(x => x != null), ...tx.filter(x => x != null)) * 1.1;
    const W = HIST_BINS * 10, H = 100, mid = H / 2, bw = 7;
    const bar = (v, i, dir, col) => v == null ? "" : `<rect x="${i * 10 + 1.5}" y="${dir > 0 ? mid - 1 - Math.max(.8, v / mx * (mid - 2)) : mid + 1}" width="${bw}" height="${Math.max(.8, v / mx * (mid - 2))}" fill="var(${col})" opacity="${i === HIST_BINS - 1 ? 1 : .75}"/>`;
    const first = (LIVE[p.ids.rx] || [])[0]?.[0], mins = first ? Math.min(60, Math.max(1, Math.round((now - first) / 60e3))) : 0;
    return `<div class="phist-ax"><span>↓ ${rateK(mx / 1.1)}</span><span>${mins >= 60 ? TR("last_hour") : mins ? TR("since_n", TR("n_min", mins)) : ""}</span></div>
      <svg class="plive" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      ${rx.map((v, i) => bar(v, i, 1, "--rx")).join("")}${tx.map((v, i) => bar(v, i, -1, "--tx")).join("")}
      <line x1="0" x2="${W}" y1="${mid}" y2="${mid}" stroke="var(--sep)" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>
      <div class="phist-ax"><span>↑ ${rateK(mx / 1.1)}</span><span>${TR("now")}</span></div>`;
  }
  // Nachbarn: Uplink (Gerät weiter oben in der Kette: Gateway > Aggregation > Switch) und Bündel (mehrere Ports zum selben Gerät)
  const portRange = l => { const n = l.map(Number).sort((x, y) => x - y); return n.length > 2 && n.at(-1) - n[0] === n.length - 1 ? `${n[0]}–${n.at(-1)}` : n.join(", "); };
  // Port-Symbole wie im UniFi-Controller (weiß auf der Portfarbe)
  const PI = (d, extra = "") => `<svg class="pi" viewBox="0 0 12 12" aria-hidden="true"><path d="${d}"/>${extra}</svg>`;
  const PORT_ICON = {
    poe: PI("M6.6 1.5 3.4 6.4h2.4l-.5 4.1 3.3-5.2H6.2z", '<path d="M9 1.3v2.4M7.8 2.5h2.4"/>'),
    poe2: PI("M5.6 1.5 2.4 6.4h2.4l-.5 4.1 3.3-5.2H5.2z", '<path d="M9 1.3v2.4M7.8 2.5h2.4M9 6.8v2.4M7.8 8h2.4"/>'),
    up: PI("M2.8 7.6 6 4.4l3.2 3.2"),
    lag: PI("M3.2 2.6c0 2.6.8 3.4 3 3.4h3.3M3.2 9.4c0-2.6.8-3.4 3-3.4M8 4.4 9.6 6 8 7.6", '<circle cx="3.2" cy="2" r=".9"/><circle cx="3.2" cy="10" r=".9"/>'),
  };
  const NET_TIER = { gw: 0, sfp: 1, switch: 2 };
  const devNamed = n => n && DEVICES.concat(ZERO_U).find(x => x.name && x.name.toLowerCase() === String(n).toLowerCase());
  function portRoles(d) {
    const cnt = {}, me = NET_TIER[d.type] ?? 3;
    d.ports.forEach(p => p.peer && (cnt[p.peer] = (cnt[p.peer] || 0) + 1));
    let up = null;
    for (const p of d.ports) { const o = devNamed(p.peer), t = o ? NET_TIER[o.type] ?? 3 : 9; if (t < me && (!up || t < up.t)) up = { o, t, name: p.peer }; }
    // Kein eigener Hinweis (z. B. UniFi ohne Nachbar-Attribute): umgekehrt suchen, wer dieses Gerät als Nachbar meldet
    if (!up) for (const o of DEVICES) { const t = NET_TIER[o.type] ?? 3; if (o !== d && t < me && (o.ports || []).some(x => x.peer && x.peer.toLowerCase() === d.name.toLowerCase()) && (!up || t < up.t)) up = { o, t, name: o.name }; }
    const back = up ? (up.o.ports || []).filter(x => x.peer && x.peer.toLowerCase() === d.name.toLowerCase()) : [];
    return { lag: n => cnt[n] > 1, up, remote: back.map(x => x.label), back, isUp: p => !!up && p.peer === up.name };
  }
  function portCard(d) {
    const busy = p => (p.rx || 0) + (p.tx || 0), R = portRoles(d);
    if (!S.port || !d.ports.find(p => p.n === S.port)) S.port = ([...d.ports].filter(p => p.speed).sort((a, b) => busy(b) - busy(a))[0] || d.ports[0]).n;
    const sel = d.ports.find(p => p.n === S.port), up = d.ports.filter(p => p.speed).length;
    if (sel.ids?.rx) loadPortHistory(sel);
    LIVE_SEL = sel.ids?.rx ? sel : null;
    const poeIc = p => p.poePP ? PORT_ICON.poe2 : PORT_ICON.poe;
    const icon = p => R.isUp(p) ? PORT_ICON.up : R.lag(p.peer) ? PORT_ICON.lag : p.poeCap ? poeIc(p) : !p.speed && p.kind !== "rj45" ? `<span class="pt">${p.kind === "sfp28" ? "SFP28" : "SFP"}</span>` : "";
    // Je Gruppe zwei Portreihen (oben ungerade, unten gerade) – wie im UniFi-Controller
    const grp = ([kind, nums]) => { const cols = Math.ceil(nums.length / 2); return `<div class="pgrp" style="flex:${cols} 1 0;grid-template-columns:repeat(${cols},minmax(0,1fr))">${nums.map((n, k) => {
      const p = d.ports.find(x => x.n === n), c = Math.floor(k / 2) + 1, top = k % 2 === 0;
      return `<button class="port ${kind} ${p.speed ? "up s" + p.speed.replace(".", "_") : ""} ${S.port === n ? "sel" : ""}" style="grid-area:${top ? 1 : 2}/${c}" data-port="${n}" aria-label="Port ${p.label}${p.peer ? ", " + p.peer : ""}">${icon(p)}</button>`;
    }).join("")}</div>`; };
    const tr = d.traffic;
    const head = `<h2>Ports <em>${TR("n_of_n_connected", up, d.ports.length)}${tr && (tr[0] || tr[1]) ? ` · ↓ ${rateK(tr[0])} ↑ ${rateK(tr[1])}` : ""}</em></h2>`;
    const upl = R.up ? `<div class="conn">${TR("connected_to")} <button data-id="${R.up.o.id}">${R.up.o.name}</button>${R.remote.length ? `<span>Port ${portRange(R.remote)}</span>` : ""}</div>`
      : d.wan && d.wan.isp ? `<div class="conn">Internet <span>${d.wan.isp}</span></div>` : "";
    const peerDev = devNamed(sel.peer), role = R.isUp(sel) ? "Uplink" : R.lag(sel.peer) ? TR("bundle") : "";
    const info = `<div class="pinfo"><span class="pn">${sel.label}</span>
        <span class="pd">${sel.peer ? peerDev ? `<button class="peer" data-id="${peerDev.id}">${sel.peer} ›</button>` : `<b>${sel.peer}</b>` : `<b>Port ${sel.label}${sel.speed ? "" : (" " + TR("bullet_n", TR("free")))}</b>`}
          <span>${sel.peer ? `Port ${sel.label} · ` : ""}${KIND_TXT[sel.kind] || sel.kind}${sel.speed ? " · " + SPEED_TXT[sel.speed] : ""}${role ? " · " + role : ""}${sel.poe ? ` · ${sel.poePP ? "PoE++" : "PoE+"} ${fmt(sel.poe, 1)} W` : ""}</span></span>
        ${sel.speed ? `<span class="tr"><span><i class="dl"></i>↓ <b>${rate(sel.rx)}</b></span><span><i class="ul"></i>↑ <b>${rate(sel.tx)}</b></span></span>` : ""}</div>`;
    const live = sel.ids?.rx && sel.speed ? `<div class="plive-wrap">${liveSvg(sel)}</div>` : "";
    // Wenige Ports (z. B. Gateway): Kacheln wie bei den Schnittstellen eines Servers
    if (d.ports.length <= 8) {
      const tiles = d.ports.map(p => `<button class="if2 ${p.speed ? "up s" + p.speed.replace(".", "_") : "down"} ${S.port === p.n ? "sel" : ""}" data-port="${p.n}" aria-label="Port ${p.label}">
        <span class="ifg">${IF_GLYPH[p.kind === "rj45" ? "rj45" : "sfp"]}</span><b>Port ${p.label}</b>
        <span class="ifs-sp">${p.speed ? p.peer || SPEED_TXT[p.speed] : TR("free")}</span>
        <span class="ifrates">${p.speed && (p.rx != null || p.tx != null) ? `<span><i></i>${rateK(p.rx)}</span><span><i class="ul"></i>${rateK(p.tx)}</span>` : `<span>${p.peer && p.speed ? SPEED_TXT[p.speed] : KIND_TXT[p.kind] || p.kind}</span>`}</span></button>`).join("");
      return `<section class="card${live ? " pgrow" : ""}">${head}${upl}<div class="ifs" style="grid-template-columns:repeat(${Math.min(4, d.ports.length)},minmax(0,1fr))">${tiles}</div>${info}${live}</section>`;
    }
    const has = f => d.ports.some(f), sw = c => `<i class="sw" style="background:var(${c})"></i>`;
    const legend = [...["100M", "1G", "2.5G", "10G", "25G"].filter(x => has(p => p.speed === x)).map(x => `<span>${sw(SPD_COL[x])}${SPD_SHORT[x]}</span>`),
      `<span>${sw("--fill-2")}${TR("not_connected")}</span>`,
      has(p => p.poeCap && !p.poePP) && `<span>${PORT_ICON.poe}PoE+</span>`, has(p => p.poeCap && p.poePP) && `<span>${PORT_ICON.poe2}PoE++</span>`,
      has(R.isUp) && `<span>${PORT_ICON.up}Uplink</span>`, has(p => !R.isUp(p) && R.lag(p.peer)) && `<span>${PORT_ICON.lag}${TR("bundle")}</span>`].filter(Boolean).join("");
    return `<section class="card${live ? " pgrow" : ""}">${head}${upl}
      <div class="ports pp">${d.portLayout.map(grp).join("")}</div>
      <div class="plegend pl3">${legend}</div>${info}${live}
    </section>`;
  }

  function wanCard(d) {
    const w = d.wan;
    const card = trendCard("Internet", [
      { label: "Download", id: w.ids.down, cur: w.down, unit: "Mbit/s", color: "--rx", dec: 1 },
      { label: "Upload", id: w.ids.up, cur: w.up, unit: "Mbit/s", color: "--tx", dec: 1 },
    ]);
    const foot = [w.avail != null && `${TR("available")} <b>${fmt(w.avail, 1)} %</b>`, w.loss != null && `${TR("loss")} <b>${fmt(w.loss, 1)} %</b>`, w.drops != null && `${TR("drops")} <b>${fmt(w.drops)}</b>`].filter(Boolean).join(" · ");
    return card.replace(/<\/section>$/, `${foot || w.isp ? `<div class="wanfoot"><span>${foot}</span></div>` : ""}</section>`);
  }
  function poeCard(d) {
    const top = d.ports.filter(p => p.poe).sort((a, b) => b.poe - a.poe), max = top[0]?.poe || 1;
    const pct = d.poe.budget ? Math.round(d.poe.used / d.poe.budget * 100) : null;
    return `<section class="card grow"><h2>PoE <em>${TR(top.length === 1 ? "n_device_powered" : "n_devices_powered", top.length)}</em></h2>
      <div class="mini" style="border-top:0;padding-top:0"><span><b style="font:700 26px var(--font-display)">${fmt(d.poe.used)} W</b>${d.poe.budget ? ` ${TR("of_n", `${d.poe.budget} W`)}` : ""}</span>${pct != null ? `<b>${pct} %</b>` : ""}</div>
      ${pct != null ? `<div class="meter"><b style="width:${pct}%;background:var(--orange)"></b></div>` : ""}
      <div class="poelist">${top.slice(0, 8).map(p => `<div><span>Port ${p.label}</span><i><b style="width:${p.poe / max * 100}%"></b></i><em>${fmt(p.poe, 1)} W</em></div>`).join("")}</div>
    </section>`;
  }

  // Ausgänge senkrecht wie an der Stromleiste: je Gruppe eine Liste mit Nummer, Belegung und Zustand
  function outletCard(d) {
    const os = d.outlets, unk = d.outletsUnknown, on = os.filter(x => x.on).length;
    const groups = []; for (let i = 0; i < os.length; i += 8) groups.push(os.slice(i, i + 8));
    const named = os.filter(x => x.name).length;
    // Noch nichts benannt: kompakte Leiste wie am Gerät statt 24 Zeilen „frei“
    if (!named) return `<section class="card"><h2>${TR("outlets")} <em>${TR("n_outlets", os.length)}${unk ? "" : ` · ${TR("n_on", on)}`}</em></h2>
      <div class="ostrip">${groups.map(g => `<div class="og"><span class="ogl">${g[0].n}–${g.at(-1).n}</span>${g.map(x => `<span class="sock ${x.kind} ${x.on && !unk ? "on" : ""}">${x.n}</span>`).join("")}</div>`).join("")}</div>
      <p class="note" style="margin:8px 0 0;font-size:12px">${TR("which_device_is_plugged_into_which_outlet_can", d.name)}</p></section>`;
    return `<section class="card ocard"><h2>${TR("outlets")} <em>${unk ? TR("n_of_n_used", named, os.length) : TR("n_of_n_on", on, os.length)}</em></h2>
      <div class="ovlist">${groups.map(g => `<div class="obank"><span class="obh">${g[0].n}–${g.at(-1).n}</span>${g.map(x => `
        <div class="orow"><span class="onum ${x.on && !unk ? "on" : ""}">${x.n}</span><span class="onm ${x.name ? "" : "empty"}">${x.name || TR("free")}</span><i class="okind">${x.kind}</i>${unk ? "" : `<i class="ost ${x.on ? "on" : ""}">${x.on ? "an" : "aus"}</i>`}</div>`).join("")}</div>`).join("")}</div>
      ${unk ? `<span class="note onote">${TR("the_pdu_currently_does_not_report_the_switching")}</span>` : ""}
    </section>`;
  }

  /* ---------- Detailansicht aus Blöcken ---------- */
  // Modulrahmen: Steckplätze mit eingebauten (gefüllt) oder geplanten (gestrichelt) Modulen
  // Fachboden-Front: Rückwand, Wangen, Boden mit Kante; Kleingeräte nebeneinander (Breite in % der Rackbreite)
  const SHELF_KIND = { ck: { w: 27, h: 36 }, mini: { w: 16, h: 42 }, nas: { w: 20, h: 70 }, box: { w: 30, h: 52 }, ap: { w: 18, h: 16 } };
  function shelfInner(d) {
    const items = d.shelfItems || [], tot = items.reduce((s, it) => s + (SHELF_KIND[it.kind] || SHELF_KIND.box).w, 0) + Math.max(0, items.length - 1) * 4;
    let x = Math.max(6, (100 - tot) / 2);
    return `<i class="sh-back"></i><i class="sh-wall l"></i><i class="sh-wall r"></i>${items.map(it => { const k = SHELF_KIND[it.kind] || SHELF_KIND.box, el = `<i class="sh-it ${it.kind || "box"}" style="left:${x}%;width:${k.w}%;height:${k.h}%">${it.self || it.kind === "ck" ? `<b class="sh-led ${it.self ? d.state : "ok"}"></b>` : ""}</i>`; x += k.w + 4; return el; }).join("")}<i class="plate"></i>`;
  }
  // Modulrahmen: Steckplätze, Module können mehrere Plätze breit sein (m.w); Fronten je Art (m.kind) als Zeichnung
  const SLOT_FACE = {
    temp: { w: 56, c: "#d0621f", draw: (m, v, on) => `<text x="8" y="24" class="t1">RACK</text><text x="8" y="33" class="t1" style="fill:#d0621f">TEMP</text>
      <rect x="41.5" y="13" width="5" height="17" rx="2.5" fill="none" stroke="#c9c5ba" stroke-width="1.4"/><circle cx="44" cy="32" r="4.2" fill="none" stroke="#c9c5ba" stroke-width="1.4"/><circle cx="44" cy="32" r="2.5" fill="#d0621f"/><rect x="43.3" y="19" width="1.4" height="11" fill="#d0621f"/>
      <path d="M49 16h3M49 20h3M49 24h3" stroke="#c9c5ba" stroke-width="1.2"/>
      <rect x="11" y="39" width="34" height="1.3" fill="#d0621f"/><rect x="12" y="41.5" width="32" height="10" fill="#2a2926"/><rect x="11" y="53.3" width="34" height="1.3" fill="#d0621f"/>
      ${v ? `<text x="28" y="49.4" class="lcd" style="fill:${on}">${v}</text>` : ""}
      <rect x="11" y="59" width="1.3" height="19" fill="#d0621f"/><rect x="43.7" y="59" width="1.3" height="19" fill="#d0621f"/>${SLOT_RJ(19, 61)}<text x="28" y="85" class="t2">LAN / PoE</text>` },
    ntp: { w: 56, c: "#1f4f8f", draw: (m, v, on) => `<text x="28" y="23" class="t0">NTP</text><text x="28" y="28.5" class="t2">TIME SERVER</text>
      <rect x="11" y="31.5" width="34" height="1.3" fill="#1f4f8f"/><rect x="12" y="34" width="32" height="8.5" fill="#2a2926"/><rect x="11" y="44" width="34" height="1.3" fill="#1f4f8f"/>
      <text x="28" y="40.6" class="lcd" style="fill:#9fe7ff">${new Date().toLocaleTimeString(rdLoc(), { hour: "2-digit", minute: "2-digit" })}</text>
      <text x="17" y="51" class="t3">DISPLAY</text><text x="37.5" y="51" class="t3">PWR PPS</text>
      <circle cx="17" cy="56.5" r="4.2" fill="#1f4f8f"/><circle cx="33" cy="56.5" r="2.4" fill="#1a1a1a" stroke="#c9c5ba" stroke-width=".9"/><circle cx="33" cy="56.5" r="1.4" fill="${on}"/>
      <circle cx="42" cy="56.5" r="2.4" fill="#1a1a1a" stroke="#c9c5ba" stroke-width=".9"/><circle cx="42" cy="56.5" r="1.4" fill="${on}" class="${on === SLOT_OK ? "pps" : ""}"/>
      <circle cx="17" cy="70" r="5" fill="#55534f" stroke="#1d1d1d" stroke-width="1.4"/>${SLOT_RJ(29, 63)}
      <text x="17" y="82" class="t2">GNSS</text><text x="38" y="82" class="t2">LAN / PoE</text><text x="28" y="88" class="t3">GNSS DISCIPLINED</text>` },
    cloudkey: { w: 168, c: null, plate: "#2e2e2e", draw: (m, v, on, k) => { const f = k?.blocks ? factsOf(k) : [], num = re => f.find(x => re.test(x[0]))?.[1]?.split(" ")[0];
      const cl = num(/client/i) ?? "–", dv = (+num(/ap/i) || 0) + (+num(/switch/i) || 0) || "–", up = on === SLOT_OK;
      return `<rect x="22" y="27" width="124" height="28" rx="5" fill="#0d0e10"/>
      <rect x="26" y="29.5" width="116" height="23" rx="4.5" fill="url(#ckb)"/><rect x="28" y="31.2" width="112" height="19.6" rx="3.4" fill="#0a0a0b"/>
      <rect x="99" y="33" width="38" height="12.6" rx="1" fill="#141416"/>
      <text x="101" y="36.4" style="font-size:2.6px;text-anchor:start;fill:#6e6e73">UniFi Network</text>
      <circle cx="102.4" cy="39.6" r="1.5" fill="none" stroke="#e6e6e8" stroke-width=".35"/><path d="M100.9 39.6h3M102.4 38.1v3" stroke="#e6e6e8" stroke-width=".3"/>
      <text x="104.6" y="40.6" style="font-size:3px;text-anchor:start;fill:${up ? "#f2f2f4" : "#ff9f0a"}">${up ? "Online" : "Offline"}</text>
      <circle cx="133.6" cy="38.2" r="2.3" fill="#f2f2f4"/><circle cx="133.6" cy="38.2" r="1.2" fill="none" stroke="#141416" stroke-width=".35"/>
      <path d="M99 42.4h38M106 42.4v3.2" stroke="#2c2c2e" stroke-width=".3"/>
      <path d="M101.2 44.6a1 1 0 0 1 .4-1.9a1.4 1.4 0 0 1 2.6.3a.8.8 0 0 1 .1 1.6z" fill="none" stroke="#e6e6e8" stroke-width=".3"/>
      <circle cx="117" cy="44" r="1.1" fill="none" stroke="#6e6e73" stroke-width=".3"/><text x="118.8" y="45.1" style="font-size:3px;text-anchor:start;fill:#f2f2f4">${cl}</text>
      <rect x="127" y="42.9" width="2" height="2.1" rx=".3" fill="none" stroke="#6e6e73" stroke-width=".3"/><text x="130.3" y="45.1" style="font-size:3px;text-anchor:start;fill:#f2f2f4">${dv}</text>
      <text x="118" y="49.2" style="font-size:2.7px;font-weight:600;fill:#5a5a5e">Cloud Key Plus</text>
      <text x="108" y="75" class="t2" style="font-size:5.5px">LAN/PoE</text><rect x="118" y="68" width="11" height="10" fill="#0c0d0f" stroke="#555" stroke-width=".6"/><rect x="120.5" y="70" width="6" height="3" fill="#1d1e20"/>`; } },
  };
  const SLOT_OK = "#34c759";
  const SLOT_RJ = (x, y) => `<rect x="${x}" y="${y}" width="18" height="14" fill="#5a5853"/><rect x="${x + 2}" y="${y + 2}" width="14" height="10" fill="#161616"/><rect x="${x + 6}" y="${y + 2}" width="6" height="2.5" fill="#5a5853"/><path d="M${x + 4.5} ${y + 9}h9" stroke="#8c8a84" stroke-width="1.6" stroke-dasharray=".7 .7"/>`;
  function slotFace(m, d) {
    const f = SLOT_FACE[m.kind]; if (!f) return '<i class="oled"></i><i class="rj"></i>';
    const s = m.entity && st(m.entity), v = s && m.kind === "temp" ? (() => { const x = valueOf(m.entity); return x.v + (x.u === "°C" ? "°" : ""); })() : "";
    const lp = m.entity ? (s ? lamp(m.entity) : "warn") : d.state === "alert" ? "alert" : d.state === "warn" ? "warn" : "ok";
    const on = lp === "alert" ? "#ff3b30" : lp === "warn" ? "#ffcc00" : lp === "off" ? "#3a3a3a" : SLOT_OK;
    const W = f.w, holes = W > 60 ? [[14, 10], [W - 14, 10], [14, 90], [W - 14, 90]] : [[W / 2, 9], [W / 2, 91]];
    return `<svg class="sface" viewBox="0 0 ${W} 100" preserveAspectRatio="none"><defs><linearGradient id="ckb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfbfc"/><stop offset="1" stop-color="#dcdee2"/></linearGradient></defs>
      <rect width="${W}" height="100" rx="2" fill="${f.plate || "#0b0b0c"}"/>${f.c ? `<rect x="3" y="3" width="${W - 6}" height="94" rx="3" fill="none" stroke="${f.c}" stroke-width="1.6"/>` : ""}
      ${holes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#8d9096"/><circle cx="${x}" cy="${y}" r="1.6" fill="#4a4c50"/>`).join("")}${f.draw(m, v, on, d)}</svg>`;
  }
  // Steckplätze mit Belegung: [{n, m, w}] – ein breites Modul belegt die folgenden Plätze mit
  function slotRuns(d) {
    const n = d.slots || 10, mods = d.modules || [], out = [];
    for (let i = 1; i <= n;) { const m = mods.find(x => x.slot === i), w = m ? Math.max(1, Math.min(+m.w || 1, n - i + 1)) : 1; out.push({ n: i, m, w }); i += w; }
    return out;
  }
  const kidOf = (f, m) => m?.device ? (f.kids || []).find(k => k.id === m.device) : null;
  // Kopfbild eines Moduls: der ganze Rahmen, das Modul hervorgehoben
  function slotThumb(d) {
    const f = DEVICES.find(x => x.id === d.parent); if (!f || !d.mod) return "";
    f._hl = d.mod.slot; const html = face(f); f._hl = null; const ar = 9.9 / (f.h || 2);
    return `<div class="thumb" style="aspect-ratio:${ar};--ar:${ar}">${html}</div>`;
  }
  // Kennzahlen eines Geräts aus seinem Kopf-Modul (für Übersichten)
  function factsOf(k) {
    const hb = k.blocks?.find(b => b.type === "header"); if (!hb?.items?.length || k.off) return k.facts || [];
    return hb.items.slice(0, 4).map(ref => [ref, entOf(ref, k.R)]).filter(x => x[1] && st(x[1])).map(([ref, id]) => { const v = valueOf(id); return [nameOf(hb, ref, id), `${v.v}${v.u ? " " + v.u : ""}`]; });
  }
  function frameInner(d) {
    const n = d.slots || 10;
    return `<i class="in"><span class="slots ${d._hl ? "hl" : ""}" style="--n:${n}">${slotRuns(d).map(({ m, w }) =>
      `<span class="slot ${m ? (m.status === "planned" ? "planned" : "mod " + (m.kind || "")) : ""} ${m && d._hl === m.slot ? "on" : ""}" style="${w > 1 ? `grid-column:span ${w}` : ""}">${m && m.status !== "planned" ? slotFace(m, kidOf(d, m) || d) : ""}</span>`).join("")}</span></i>`;
  }
  function slotsCard(d) {
    const n = d.slots || 10, mods = d.modules || [], runs = [];
    // aufeinanderfolgende freie Plätze zu einer Zeile zusammenfassen
    slotRuns(d).forEach(x => { const p = runs[runs.length - 1]; if (!x.m && p && !p.m) p.w += x.w; else runs.push({ ...x }); });
    const used = runs.filter(x => x.m && x.m.status !== "planned").reduce((a, x) => a + x.w, 0), plan = mods.filter(m => m.status === "planned").length;
    const tile = ({ n: i, m, w }) => {
      const pos = w > 1 ? `${i}–${i + w - 1}` : `${i}`;
      if (!m) return `<div class="slt free"><span class="sn">${pos}</span><b>${TR("free")}</b></div>`;
      const k = kidOf(d, m), s = m.entity && st(m.entity), trk = s && m.entity.startsWith("device_tracker.");
      const state = k ? (k.passive ? "off" : k.state) : s ? ({ alert: "alert", warn: "warn", off: "off" }[lamp(m.entity)] || "ok") : m.status === "planned" ? "off" : "";
      const txt = k ? STATE_TXT()[state] : trk ? (s.state === "home" ? "Online" : "Offline") : m.status === "planned" ? TR("planned") : s ? "" : "";
      const facts = k ? factsOf(k).slice(0, 3) : s && !trk ? [[TR("value"), (v => `${v.v}${v.u ? " " + v.u : ""}`)(valueOf(m.entity))]] : trk && s.attributes.ip ? [["IP", s.attributes.ip]] : [];
      const tag = k ? "button" : "div";
      return `<${tag} class="slt ${m.status === "planned" ? "planned" : ""} ${k ? "link" : ""}" ${k ? `data-id="${k.id}"` : ""} style="--w:${w}">
        <span class="slf">${m.status !== "planned" ? `<span class="slot mod ${m.kind || ""}">${slotFace(m, k || d)}</span>` : ""}</span>
        <span class="slm"><span class="slh"><b>${m.name}</b>${txt ? `<span class="chip ${state}"><i></i>${txt}</span>` : ""}</span>
          <em>${TR("slot")} ${pos}${m.desc ? ` ${TR("bullet_n", m.desc)}` : ""}</em>
          ${facts.length ? `<span class="slx">${facts.map(([a, b]) => `<span><small>${a}</small><b>${b}</b></span>`).join("")}</span>` : ""}</span>${k ? '<i class="chev">›</i>' : ""}</${tag}>`; };
    return `<section class="card slotc"><h2>${TR("slots")} <em>${TR("n_of_n_used", used, n)}${plan ? ` · ${plan} ${TR("planned")}` : ""}</em></h2>
      <div class="sltl">${runs.map(tile).join("")}</div></section>`;
  }
  // Einschalten (z. B. IPMI): erst beim zweiten Tippen innerhalb von 4 s
  function powerOnBtn(d) {
    const id = d.options.power_on, arm = ARMED?.id === id && Date.now() - ARMED.t < 4000;
    return `<button class="pwrchip ${arm ? "armed" : ""}" data-press="${id}" data-confirm="${TR("tap_again")}">${arm ? TR("tap_again") : TR("power_on")}</button>`;
  }
  // Module, die bei ausgeschaltetem Gerät als graues Gerüst (ohne Werte) stehen bleiben; alle anderen werden zum Platzhalter
  const OFF_SKELETON = ["bays", "array"];
  // Entitäten eines Moduls (für „läuft auch bei ausgeschaltetem Gerät“)
  const blockEnts = (d, b) => [...(b.items || []), b.source].filter(Boolean).map(ref => entOf(ref, d.R)).filter(Boolean);
  function headCard(d) {
    const hb = d.blocks.find(b => b.type === "header");
    if (hb?.items?.length && !d.off) d.facts = hb.items.slice(0, 4).map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1]).map(([ref, id]) => { const v = valueOf(id); return [nameOf(hb, ref, id), `${v.v}${v.u ? " " + v.u : ""}`]; });
    const mm = members(d.id), lo = Math.min(...mm.map(x => x.u)), hi = Math.max(...mm.map(x => x.u + x.h - 1));
    const where = d.parent ? `${d.frameName || TR("module_frame")} · ${d.mod?.w > 1 ? TR("slots_nn", d.mod.slot, d.mod.slot + d.mod.w - 1) : TR("slot_n", d.mod?.slot ?? "–")}` : d.u ? `${d.type === "shelf" ? TR("on_shelf") + " " : ""}${TR("u_n", `${lo}${hi > lo ? "–" + hi : ""}`)}` : `${TR("rear")}, ${TR("n_u", 0)}`;
    return `<section class="card"><div class="dhero">
      <div class="top"><div style="min-width:0"><h1 data-ed-name style="font:700 24px/1.1 var(--font-display);margin:0 0 4px">${d.name}</h1><div class="sub" style="color:var(--label-2);font-size:13px">${d.model} · ${where}</div></div>
        ${d.off && d.options?.power_on && st(d.options.power_on) ? powerOnBtn(d) : `<span class="chip ${d.passive ? "off" : d.state}"><i></i>${d.off ? TR("off") : STATE_TXT()[d.passive ? "off" : d.state]}</span>`}</div>
      ${headThumb(d)}
      ${d.facts ? `<div class="facts4">${d.facts.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("")}</div>` : ""}
      ${warnMsgsOf(d).slice(0, 2).map(m => `<div class="hmsg ${m[0]}"><i></i><b>${m[1]}</b><span>${m[2] || ""}</span></div>`).join("")}
    </div></section>`;
  }
  function tilesCard(d) {
    return `<section class="card"><h2>${TR("current")}</h2><div class="grid t3">${d.tiles.slice(0, 6).map(([k, v, unit, meter, stt, hint]) => `
      <div class="tile ${stt || ""}"><span class="k">${k}</span><span class="v">${v}<small>${unit}</small></span>
      ${meter != null ? `<div class="meter"><b style="width:${meter}%;${meter > 85 && !hint ? "background:var(--orange)" : ""}"></b></div>` : ""}
      ${hint ? `<span class="h">${hint}</span>` : ""}</div>`).join("")}</div></section>`;
  }
  // Durchsatz-Sensor in Mbit/s umrechnen (System Monitor liefert z. B. kB/s oder MB/s)
  function mbit(id) {
    const s = st(id), x = num(id); if (x == null) return null;
    const f = { "bit/s": 1e-6, "kbit/s": 1e-3, "Mbit/s": 1, "Gbit/s": 1e3, "B/s": 8e-6, "kB/s": 8e-3, "KiB/s": 8.192e-3, "MB/s": 8, "MiB/s": 8.389, "GB/s": 8e3 }[s.attributes.unit_of_measurement];
    return f == null ? x : x * f;
  }
  // Kurzform für enge Kacheln: 224 k / 7,2 M / 1,2 G (bit/s)
  const rateK = x => x == null ? "–" : x >= 1000 ? `${fmt(x / 1000, 1)} G` : x >= 1 ? `${fmt(x, x < 10 ? 1 : 0)} M` : `${fmt(x * 1000)} k`;
  // Schnittstellen eines Servers: Link-Status und Geschwindigkeit (Attribute eines Sensors) + Live-Durchsatz je Port.
  // Ports eines Bündels (z. B. LACP) stehen gemeinsam unter einer Klammer.
  const IF_GLYPH = {
    sfp: '<svg viewBox="0 0 40 28" aria-hidden="true"><rect x="2" y="3" width="36" height="22" rx="3" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="8" y="9" width="24" height="10" rx="1.5" fill="currentColor" opacity=".35"/><path d="M8 14h24" stroke="currentColor" stroke-width="2"/></svg>',
    rj45: '<svg viewBox="0 0 40 28" aria-hidden="true"><path d="M6 4h28v16h-7v4H13v-4H6z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M12 9v4M16 9v4M20 9v4M24 9v4M28 9v4" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".55"/></svg>',
  };
  function ifacesCard(d, b) {
    const src = st(b.source)?.attributes, ports = b.ifaces || [];
    if (!ports.length || !src) return "";                       // ohne Link-Daten lieber nichts als falschen Zustand
    const spd = m => m >= 25000 ? "25G" : m >= 10000 ? "10G" : m >= 2500 ? "2.5G" : m >= 1000 ? "1G" : m > 0 ? "100M" : null;
    const spdTxt = s => ({ "25G": "25 Gbit/s", "10G": "10 Gbit/s", "2.5G": "2,5 Gbit/s", "1G": "1 Gbit/s", "100M": "100 Mbit/s" })[s] || TR("connected");
    const tile = p => {
      const a = src[p.key] || {}, up = a.state === "up", sp = up ? spd(a.speed) : null, rx = up ? mbit(p.rx) : null, tx = up ? mbit(p.tx) : null;
      return `<div class="if2 ${up ? "up" : "down"} ${sp ? "s" + sp.replace(".", "_") : ""}">
        <span class="ifg">${IF_GLYPH[p.kind] || IF_GLYPH.rj45}</span>
        <b>${p.name}</b><span class="ifs-sp">${up ? spdTxt(sp) : a.state === "missing" ? "fehlt" : TR("free")}</span>
        <span class="ifrates">${up ? `<span><i></i>${rateK(rx)}</span><span><i class="ul"></i>${rateK(tx)}</span>` : "&nbsp;"}</span></div>`;
    };
    const bondKeys = new Set(b.bond?.members || ports.filter(p => p.kind === "sfp").map(p => p.key));
    const bd = b.bond && src[b.bond.key], inBond = ports.filter(p => bd && bondKeys.has(p.key)), rest = ports.filter(p => !inBond.includes(p));
    const bond = inBond.length ? `<div class="ifgrp ${bd.state === "up" ? "up" : ""}" style="grid-column:span ${inBond.length}">
        <div class="ifbr"><span>${b.bond.name || TR("bundle")}${bd.state === "up" ? ` · ${fmt(bd.speed / 1000)}G` : " · " + TR("disconnected_lower")}</span>${bd.state === "up" ? `<em>↓ ${rateK(mbit(b.bond.rx))} · ↑ ${rateK(mbit(b.bond.tx))}</em>` : ""}</div>
        <div class="ifrow" style="grid-template-columns:repeat(${inBond.length},minmax(0,1fr))">${inBond.map(tile).join("")}</div></div>` : "";
    const upN = ports.filter(p => src[p.key]?.state === "up").length;
    return `<section class="card"><h2>${b.label || TR("interfaces")} <em>${TR("n_of_n_connected", upN, ports.length)}</em></h2>
      <div class="ifs" style="grid-template-columns:repeat(${ports.length},minmax(0,1fr))">${bond}${rest.map(tile).join("")}</div></section>`;
  }
  // Ringe: Auslastung auf einen Blick (Prozent, sonst Bereich min–max)
  // Auslastung im selben Kachel-Stil wie System (Wert, Pegel, 24-Std.-Kurve)
  function ringsCard(d, b) {
    const COL = ["--blue", "--indigo", "--teal", "--green", "--orange"];
    const items = b.items.map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1] && st(x[1]));
    items.forEach(([, id]) => HIST.want.add(id));
    return trendCard(b.label || TR("load"), items.map(([ref, id], i) => ({ label: nameOf(b, ref, id), id, cur: num(id), unit: st(id).attributes.unit_of_measurement || "%", color: b.colors?.[i] || COL[i % COL.length], dec: 0 })));
  }
  // Laufwerksschächte (z. B. Unraid): je Platte Gesundheits- und/oder Belegungssensor, Attribute liefern Typ, Größe, Temperatur, Ruhezustand
  const sizeTB = s => { const m = String(s ?? "").match(/([\d.,]+)\s*([KMGTP]?)i?B/i); if (!m) return null; const x = parseFloat(m[1].replace(",", ".")); return x * ({ "": 1e-12, K: 1e-9, M: 1e-6, G: 1e-3, T: 1, P: 1e3 }[m[2].toUpperCase()] ?? 0); };
  const tbTxt = x => x >= 1 ? `${fmt(x, x >= 10 || Math.abs(x - Math.round(x)) < .05 ? 0 : 1)} TB` : `${fmt(x * 1000)} GB`;
  const DISK_ST = rdPerLang(() => ({ DISK_OK: "OK", DISK_NEW: TR("new_unassigned"), DISK_NP: TR("missing"), DISK_NP_DSBL: TR("missing"), DISK_DSBL: TR("disabled"), DISK_DSBL_NEW: TR("disabled"), DISK_INVALID: TR("invalid"), DISK_WRONG: TR("wrong_disk"), DISK_EMULATED: TR("emulated") }));
  function bayDisks(d, b) {
    const ROLE = { PARITY: "parity", DATA: "data", CACHE: "cache", FLASH: "flash" };
    const seen = new Set();
    return (b.items || []).map(ref => entOf(ref, d.R)).filter(Boolean).map(id => {
      const key = (id.match(/_disk_([a-z0-9]+)_(?:health|usage)$/) || [])[1] || id;
      if (seen.has(key)) return null; seen.add(key);
      const h = id.startsWith("binary_sensor.") ? id : id.replace(/^sensor\.(.*)_usage$/, "binary_sensor.$1_health");
      const u = id.startsWith("sensor.") ? id : id.replace(/^binary_sensor\.(.*)_health$/, "sensor.$1_usage");
      const hs = st(h), us = st(u); if (!hs && !us) return null;
      const A = { ...(hs?.attributes || {}), ...(us?.attributes || {}) };
      const role = ROLE[String(A.type || "").toUpperCase()] || (/parity/.test(key) ? "parity" : /cache/.test(key) ? "cache" : /flash/.test(key) ? "flash" : "data");
      const nr = (key.match(/\d+$/) || [""])[0];
      const short = role === "parity" ? "P" + (nr || "") : role === "cache" ? "C" + (nr || "1") : nr || key.slice(0, 3);
      const name = b.names?.[id] || b.names?.[h] || b.names?.[u] || (role === "parity" ? TR("parity") + (nr ? " " + nr : "") : role === "cache" ? "Cache" + (nr ? " " + nr : "") : TR("disk") + " " + (nr || key));
      const spun = A.spin_state ? A.spin_state === "active" : A.standby != null ? !A.standby : A.spinning !== false;
      const used = num(u), tb = sizeTB(A.total);
      return { id: hs ? h : u, key, dev: A.device || null, serial: A.serial || A.serial_number || null, role, short, name, tb: tb > 0 ? tb : null, temp: A.temperature_celsius ?? A.temperature ?? null, used: used != null ? Math.round(used) : null, spun,
        bad: hs?.state === "on" || (A.num_errors > 0), status: A.status ? (DISK_ST()[A.status] || A.status) : hs ? (hs.state === "on" ? "Problem" : "OK") : null, errors: A.num_errors || 0 };
    }).filter(x => x && x.role !== "flash");
  }
  function baysCard(d, b) {
    const disks = bayDisks(d, b); if (!disks.length) return "";
    if (d.off) disks.forEach(x => { x.temp = null; x.bad = false; x.used = null; x.spun = true; x.status = null; x.errors = 0; });   // aus: nur das Gerüst
    // Front-Schächte: Parität und Daten; Cache-SSDs sitzen intern (zusätzlich zu den Schächten), außer b.cache_in_bays
    const inBay = x => x.role !== "cache" || b.cache_in_bays, ord = { parity: 0, data: 1, cache: 2 };
    const list = disks.filter(inBay).sort((x, y) => ord[x.role] - ord[y.role]), internal = disks.filter(x => !inBay(x));
    // Zuordnung: im Editor je Platte eine Schacht-Nummer (bay_map), sonst der Reihe nach
    const M = b.bay_map || {}, slotOf = x => +(M[x.key] ?? NaN);
    // Stehend: alle Schächte in einer Reihe (wie die Front eines Storage-Gehäuses), Anzahl = „Schächte vorne“
    const vert = b.style === "vertical", slots = Math.max(list.length, b.slots || (vert ? 12 : 24)), cols = vert ? slots : b.cols || 4;
    // Zuordnung: Platten mit fester Schacht-Nummer zuerst, die übrigen in die freien Schächte der Reihe nach
    const at = Array(slots).fill(null);
    list.forEach(x => { const n = slotOf(x); if (n >= 1 && n <= slots && !at[n - 1]) at[n - 1] = x; });
    list.filter(x => !at.includes(x)).forEach(x => { const k = at.indexOf(null); if (k >= 0) at[k] = x; });
    const bays = at.map((x, i) => x ? { ...x, n: i + 1 } : { n: i + 1, role: "empty" });
    internal.forEach((x, i) => { x.n = null; x.slot = TR("internal_n", i + 1); });
    const all = [...bays, ...internal];
    const sel = (S.bay && all.find(x => x.key === S.bay)) || all.find(x => x.bad) || all.find(x => x.role !== "empty");
    // Temperatur: HDD ab 45/55 °C, SSD ab 55/65 °C gelb/rot (warn/alert im Modul überschreibbar)
    const tcol = x => { if (x.temp == null || !x.spun) return ""; const ssd = x.role === "cache", w = b.warn ?? (ssd ? 55 : 45), al = b.alert ?? (ssd ? 65 : 55);
      return x.temp >= al ? "t-alert" : x.temp >= w ? "t-warn" : ""; };
    // Stehend: Einschübe senkrecht wie in einem Storage-Gehäuse (Griff in Rollenfarbe, LEDs, Füllstand = Belegung)
    const vtile = x => `<button class="bv ${x.role} ${x.spun ? "" : "down"} ${x.bad ? "bad" : ""} ${sel === x && !d.off ? "sel" : ""}" data-bay="${x.key}" aria-label="${x.name}"><i class="bv-h"></i><i class="bv-led ${x.bad ? "alert" : x.spun ? "ok" : "off"}"></i>${x.used != null ? `<b style="height:${x.used}%"></b>` : ""}<em class="${tcol(x)}">${x.spun ? (x.temp != null ? fmt(x.temp) + "°" : "") : "zz"}</em><span>${x.short}</span></button>`;
    const tile = x => vert ? vtile(x) : `<button class="bay24 ${x.role} ${x.spun ? "" : "down"} ${x.bad ? "bad" : ""} ${sel === x && !d.off ? "sel" : ""}" data-bay="${x.key}" aria-label="${x.name}"><i></i><span>${x.short}</span><em class="${tcol(x)}">${x.spun ? (x.temp != null ? fmt(x.temp) + "°" : "") : "zz"}</em>${x.used != null ? `<b style="width:${x.used}%"></b>` : ""}</button>`;
    const roleTxt = { parity: TR("parity"), data: TR("data"), cache: "Cache" };
    const bad = disks.filter(x => x.bad).length, hot = disks.filter(x => tcol(x)).length;
    const temps = disks.filter(x => x.spun && x.temp != null).map(x => x.temp), tmax = temps.length ? Math.max(...temps) : null;
    return `<section class="card bayc"><h2>${b.label || TR("bays")} <em>${bad ? `<b class="hv" style="color:var(--red)">${TR("n_with_problems", bad)}</b> · ` : ""}${hot ? `<b class="hv" style="color:var(--warn-ink)">${TR("n_warm", hot)}</b> · ` : ""}${TR("n_of_n_used", list.length, slots)}${tmax != null ? ` · max. ${fmt(tmax)} °C` : ""}</em></h2>
      <div class="${vert ? `baysv ${slots > 14 ? "dense" : ""}` : "bays24"} ${b.order === "cols" && !vert ? "bycol" : ""}" style="--bc:${cols};--br:${Math.ceil(slots / cols)}">${bays.map(x => x.role === "empty" ? (vert ? `<div class="bv empty"><i class="bv-h"></i><span>${x.n}</span></div>` : `<div class="bay24"><span>${x.n}</span></div>`) : tile(x)).join("")}</div>
      ${internal.length ? `<div class="bayint"><span class="lbl">${TR("internal")}</span><div class="${vert ? "baysv int" : "bays24"}" style="--bc:${vert ? Math.max(internal.length, Math.min(slots, 12)) : cols}">${internal.map(tile).join("")}</div></div>` : ""}
      <div class="plegend blg"><span><i style="background:var(--indigo)"></i>${TR("parity")}</span><span><i style="background:var(--blue)"></i>${TR("data")}</span><span><i style="background:var(--teal)"></i>Cache</span><span><i style="background:var(--fill-2)"></i>${TR("empty")}</span><span class="hint-sleep">${TR("faded_spun_down")}</span></div>
      ${d.off ? "" : `<div class="pinfo"><span class="pn" ${sel.bad ? `style="color:var(--red)"` : ""}>${sel.short}</span><span class="pd"><b>${sel.name}${sel.tb ? " · " + tbTxt(sel.tb) : ""}</b><span>${sel.n ? TR("bay_n", sel.n) : sel.slot} · ${roleTxt[sel.role]}${sel.used != null ? ` · ${sel.used} % ${TR("used")}` : ""}${sel.status ? ` · <em style="font-style:normal;${sel.bad ? "color:var(--red)" : ""}">${sel.status}</em>` : ""}${sel.errors ? ` · ${TR("n_errors", sel.errors)}` : ""}</span></span>
        <span class="tr ${tcol(sel)}">${sel.spun ? (sel.temp != null ? `<b>${fmt(sel.temp)} °C</b>` : "") : TR("spun_down")}</span></div>`}
    </section>`;
  }
  // Array (z. B. Unraid): Belegung aus dem Belegungssensor (Attribute total/used/free), Zustand, Cache-Pools, Parität
  function arrayCard(d, b) {
    const ids = (b.items || []).map(ref => entOf(ref, d.R)).filter(id => id && st(id)); if (!ids.length) return "";
    if (d.off) return `<section class="card grow arrc"><h2>${b.label || "Array"}</h2><div class="arr2"><div class="arroff off"><b>${TR("server_off")}</b><span>${TR("usage_cache_and_parity_appear_after_power_on")}</span></div>
      ${ids.filter(id => /_disk_cache\d*_usage$/.test(id)).map(id => { const nr = (id.match(/cache(\d*)_usage$/) || [])[1]; return `<div class="crow"><span>${b.names?.[id] || "Cache" + (nr ? " " + nr : "")}</span><div class="meter"><b style="width:0"></b></div><b>–</b></div>`; }).join("")}</div></section>`;
    const find = re => ids.find(id => re.test(id));
    const uid = find(/_array_usage$/) || ids.find(id => st(id).attributes.unit_of_measurement === "%" && st(id).attributes.total != null);
    const sid = find(/_array_state$/), pid = find(/_parity_status$/) || find(/_parity_valid$/), cids = ids.filter(id => /_disk_cache\d*_usage$/.test(id));
    const U = uid ? st(uid).attributes : {}, tot = sizeTB(U.total), usedTB = sizeTB(U.used), freeTB = sizeTB(U.free), pct = num(uid);
    const state = sid && st(sid).state, running = !state || state === "started" || state === "STARTED";
    const stTxt = sid ? valueOf(sid).v : "";
    const P = pid ? st(pid) : null, pst = P?.attributes?.status;
    const PST = { completed: TR("completed"), cancelled: TR("cancelled"), running: TR("running_2"), paused: TR("paused_2"), failed: TR("failed"), never_run: TR("never_run") };
    const parTxt = P ? [P.state === "on" ? "Problem" : "", pst ? PST[pst] || pst : P.state === "on" ? "" : "OK", P.attributes?.errors ? TR("n_errors", P.attributes.errors) : ""].filter(Boolean).join(" · ") : "";
    return `<section class="card grow arrc"><h2>${b.label || "Array"} <em ${running ? "" : `style="color:var(--warn-ink)"`}>${stTxt || ""}</em></h2>
      <div class="arr2">
        ${running && tot ? `<div><div class="big2">${tbTxt(usedTB || 0)}<small>${TR("of_n", tbTxt(tot))}</small></div>
          <div class="capb"><b style="width:${Math.round(pct ?? 0)}%"></b></div>
          <div class="mini" style="border-top:0;padding-top:0"><span>${TR("n_used", fmt(pct ?? 0))}</span><span>${TR("free")} <b>${tbTxt(freeTB || 0)}</b></span></div></div>`
        : `<div class="arroff"><b>${running ? TR("no_usage") : TR("array_stopped")}</b><span>${running ? TR("the_sensor_does_not_report_sizes_yet") : `${stTxt}. ${TR("disks_and_shares_after_start")}`}</span></div>`}
        ${cids.map(id => { const A = st(id).attributes, t = sizeTB(A.total), v = num(id); const nr = (id.match(/cache(\d*)_usage$/) || [])[1];
          return `<div class="crow"><span>${b.names?.[id] || "Cache" + (nr ? " " + nr : "")}${t > 0 ? ` <small>${tbTxt(t)}</small>` : ""}</span><div class="meter"><b style="width:${v ?? 0}%;background:var(--teal)"></b></div><b>${v != null ? fmt(v) + " %" : "–"}</b></div>`; }).join("")}
        ${P ? `<div class="mini"><span>${TR("parity_check")}</span><b ${P.state === "on" ? `style="color:var(--red)"` : ""}>${parTxt}</b></div>` : ""}
      </div>
    </section>`;
  }
  // Hardware (z. B. IPMI): Temperaturen als Kacheln mit Balken, Lüfter als drehende Symbole (Tempo = Drehzahl)
  function hwCard(d, b) {
    const ids = (b.items || []).map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1] && st(x[1]));
    const temps = ids.filter(([, id]) => st(id).attributes.unit_of_measurement === "°C" && ok(st(id)) && !(d.off && num(id) === 0)), fans = ids.filter(([, id]) => st(id).attributes.unit_of_measurement === "rpm" && ok(st(id)));
    if (!temps.length && !fans.length) return "";
    const warn = b.warn ?? 60, alert = b.alert ?? 75, lo = b.min ?? 20, hi = b.max ?? 90;
    const tcol = (id, n) => lamp(id) === "alert" || n >= alert ? "--red" : lamp(id) === "warn" || n >= warn ? "--yellow" : n >= 45 ? "--green" : "--teal";
    const tiles = temps.map(([ref, id]) => { const n = num(id), c = tcol(id, n), p = Math.max(4, Math.min(100, (n - lo) / (hi - lo) * 100));
      return `<div class="hwt"><span>${nameOf(b, ref, id)}</span><b ${c === "--red" ? `style="color:var(--red)"` : c === "--yellow" ? `style="color:var(--warn-ink)"` : ""}>${fmt(n)}<small>°C</small></b><i><em style="width:${p}%;background:var(${c})"></em></i></div>`; }).join("");
    const fanEl = fans.map(([ref, id]) => { const n = num(id) || 0, bad = !d.off && (lamp(id) === "alert" || n < (b.fan_min ?? 200)), dur = n > 0 ? Math.max(.25, Math.min(4, 900 / n)).toFixed(2) : 0;
      const nm = nameOf(b, ref, id).replace(/^(FAN|Lüfter)\s*/i, "");
      return `<div class="hwf ${bad ? "bad" : ""}" title="${nameOf(b, ref, id)}"><svg viewBox="0 0 24 24" style="${dur ? `--fd:${dur}s` : ""}"><circle class="ring" cx="12" cy="12" r="11"/><g class="${dur && !bad ? "spin" : ""}"><g transform="translate(12 12)">${[0, 120, 240].map(r => `<path transform="rotate(${r})" d="M0-2C1.6-5 3.8-8.4 1.4-9.4-1.4-10.2-2.2-5.8-1.4-2.2Z"/>`).join("")}<circle r="2"/></g></g></svg><b>${n >= 1000 ? fmt(n / 1000, 1) + "k" : fmt(n)}</b><span>${nm}</span></div>`; }).join("");
    return `<section class="card mod hwc"><h2>${b.label || "Hardware"}${fans.length ? ` <em>${TR("fans_in_rpm")}</em>` : ""}</h2>${tiles ? `<div class="hwts">${tiles}</div>` : ""}${fanEl ? `<div class="hwfs">${fanEl}</div>` : ""}</section>`;
  }
  function compactCard(d, b) {
    const ids = (b.items || []).map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1] && ok(st(x[1]))); if (!ids.length) return "";
    const col = (id, v) => { const l = lamp(id); if (l === "alert") return "--red"; if (l === "warn") return "--warn-ink";
      if (v.u === "°C" && v.n != null) return v.n >= (b.alert ?? 75) ? "--red" : v.n >= (b.warn ?? 60) ? "--warn-ink" : ""; return ""; };
    const fans = ids.filter(([, id]) => st(id).attributes.unit_of_measurement === "rpm"), rest = ids.filter(x => !fans.includes(x));
    const pair = (k, v, c) => `<span class="cp"><span>${k}</span><b ${c ? `style="color:var(${c})"` : ""}>${v}</b></span>`;
    return `<section class="card mod cmpc">${b.label ? `<h2>${b.label}</h2>` : ""}<div class="cps">${rest.map(([ref, id]) => { const v = valueOf(id); return pair(nameOf(b, ref, id), `${v.v}${v.u ? " " + v.u : ""}`, col(id, v)); }).join("")}
      ${fans.length ? (() => { const fv = fans.map(([, id]) => { const v = valueOf(id); return { v, c: col(id, v) }; }), bad = fv.filter(x => x.c), ns = fv.map(x => x.v.n).filter(n => n != null);
        // Alle Lüfter in Ordnung: Spanne min–max, sonst die auffälligen einzeln
        const txt = bad.length ? bad.map(x => `<em style="color:var(${x.c})">${x.v.v}</em>`).join(" · ") : ns.length ? (Math.min(...ns) === Math.max(...ns) ? fmt(ns[0]) : `${fmt(Math.min(...ns))}–${fmt(Math.max(...ns))}`) : "–";
        return pair(`${b.fan_label || TR("fans")}${fans.length > 1 ? ` (${fans.length})` : ""}`, `${txt} <small>${TR("rpm")}</small>`, ""); })() : ""}</div></section>`;
  }
  // Thermometer: Temperaturen als Balken mit Ampelfarbe (Grenzen warn/alert, Standard 80/90 °C)
  function thermoCard(d, b) {
    const warn = b.warn ?? 80, alert = b.alert ?? 90, lo = b.min ?? 20, hi = b.max ?? 100;
    const rows = b.items.map(ref => entOf(ref, d.R)).filter(Boolean).map(id => ({ id, v: valueOf(id) })).filter(x => x.v.n != null).sort((x, y) => y.v.n - x.v.n);
    const hot = rows.reduce((m, x) => Math.max(m, x.v.n), -Infinity), wp = ((warn - lo) / (hi - lo) * 100).toFixed(1);
    return `<section class="card grow"><h2>${b.label || TR("temperatures")} <em>max. <b class="hv">${fmt(hot)} °C</b></em></h2><div class="thermo2">${rows.map(({ id, v }) => {
      const p = Math.max(3, Math.min(100, (v.n - lo) / (hi - lo) * 100)), col = v.n >= alert ? "--red" : v.n >= warn ? "--yellow" : v.n >= 60 ? "--green" : "--teal";
      const name = shortName(id).replace(/[- ]?Temperatur$/i, "").replace(/^CPU-Chiplet/, "Chiplet") || shortName(id);
      return `<div class="t2"><span>${name}</span><i style="--w:${wp}%"><b style="width:${p}%;background:var(${col})"></b></i><em style="${v.n >= warn ? `color:var(${v.n >= alert ? "--red" : "--warn-ink"})` : ""}">${fmt(v.n)}°</em></div>`; }).join("")}</div></section>`;
  }
  // Verfolgbarer Verlauf: 24 Std. in 5-Minuten-Schritten, Achsen, Warngrenze; Finger/Maus zeigt Zeitpunkt und Werte
  const TRACE = {};
  function fineSeries(id) {
    const pts = HIST.raw[id], now = Date.now(), start = now - 24 * 3600e3, out = [];
    if (!pts?.length) return HS(id, num(id) ?? 0).flatMap((v, i, arr) => i < arr.length - 1 ? Array(6).fill(v) : [v]);
    let k = 0, cur = null;
    for (let i = 0; i <= 288; i++) { const t = start + i * 300e3; const bin = []; while (k < pts.length && pts[k][0] <= t) { bin.push(pts[k][1]); cur = pts[k++][1]; } out.push(bin.length ? bin.reduce((s, x) => s + x, 0) / bin.length : cur); }
    const c = num(id); if (c != null) out[288] = c;
    return out;
  }
  function traceSvg(key, series, W, H, warn, unit) {
    const all = series.flatMap(s => s.v.filter(x => x != null)), pl = 4, pr = 30, pt = 8, pb = 16;
    let lo = Math.min(...all), hi = Math.max(...all, warn ?? -Infinity);
    const span = Math.max(hi - lo, unit === "°C" ? 10 : 1); lo = Math.floor((lo - span * .15) / 5) * 5; hi = Math.ceil((hi + span * .1) / 5) * 5;
    const n = series[0].v.length, X = i => pl + i / (n - 1) * (W - pl - pr), Y = y => pt + (1 - (y - lo) / ((hi - lo) || 1)) * (H - pt - pb);
    const path = v => { let d = "", on = false; v.forEach((y, i) => { if (y == null) { on = false; return; } d += `${on ? "L" : "M"}${X(i).toFixed(1)},${Y(y).toFixed(1)}`; on = true; }); return d; };
    const grid = [0, .5, 1].map(f => lo + (hi - lo) * f).map(y => `<line x1="${pl}" x2="${W - pr}" y1="${Y(y)}" y2="${Y(y)}" stroke="var(--sep)"/><text x="${W - pr + 4}" y="${Y(y) + 3.5}" class="tax">${fmt(y)}${unit === "°C" ? "°" : ""}</text>`).join("");
    const now = new Date(), hrs = [18, 12, 6].map(h => { const t = new Date(now - h * 3600e3); return [24 - h, `${String(t.getHours()).padStart(2, "0")}:00`]; });
    const times = hrs.map(([h, l]) => `<text x="${X(h / 24 * (n - 1))}" y="${H - 3}" class="tax" text-anchor="middle">${l}</text>`).join("");
    TRACE[key] = { series, X, Y, n, W, pl, pr, H, pt, pb, unit };
    const gid = "tg" + key;
    return `<svg class="trace-svg" data-k="${key}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${series[0].color}" stop-opacity=".22"/><stop offset="1" stop-color="${series[0].color}" stop-opacity="0"/></linearGradient></defs>
      ${grid}${times}${warn != null && warn <= hi ? `<line x1="${pl}" x2="${W - pr}" y1="${Y(warn)}" y2="${Y(warn)}" stroke="var(--orange)" stroke-dasharray="4 3"/>` : ""}
      <path d="${path(series[0].v)}L${X(n - 1)},${H - pb}L${X(0)},${H - pb}Z" fill="url(#${gid})"/>
      ${series.map(s => `<path d="${path(s.v)}" fill="none" stroke="${s.color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`).join("")}
      <g class="tguide" style="display:none"><line y1="${pt}" y2="${H - pb}" stroke="var(--label-2)" stroke-width="1"/>${series.map(s => `<circle r="3.5" fill="${s.color}" stroke="var(--glass)" stroke-width="1.5"/>`).join("")}</g></svg>`;
  }
  function traceCard(c) {
    const key = Math.random().toString(36).slice(2, 8), unit = c.series[0].unit;
    const soft = v => { const f = v.map(x => x ?? null); if (f.some(x => x == null)) return f; return smooth(smooth(f)); };  // leicht glätten, Messrauschen raus
    const series = c.series.map(s => ({ ...s, v: soft(fineSeries(s.id)), color: css(s.color) }));
    const warn = c.series.find(s => s.warn != null)?.warn ?? c.warn;
    return `<section class="card grow trace"><h2>${c.label} <em class="tread" data-k="${key}">${TR("24_h")}</em></h2>
      <div class="serleg">${c.series.map(s => `<span><i style="background:var(${s.color})"></i>${s.label} <b data-s="${s.id}">${valueOf(s.id).v} ${s.unit}</b></span>`).join("")}</div>
      ${lazy((W, H) => traceSvg(key, series, W, H, warn, unit))}</section>`;
  }
  function traceMove(e) {
    const svg = e.target.closest?.(".trace-svg"); if (!svg) return;
    const T = TRACE[svg.dataset.k]; if (!T) return;
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * (T.W / r.width);
    const i = Math.max(0, Math.min(T.n - 1, Math.round((x - T.pl) / (T.W - T.pl - T.pr) * (T.n - 1))));
    const g = svg.querySelector(".tguide"); g.style.display = "";
    g.querySelector("line").setAttribute("x1", T.X(i)); g.querySelector("line").setAttribute("x2", T.X(i));
    g.querySelectorAll("circle").forEach((c, k) => { const v = T.series[k].v[i]; c.style.display = v == null ? "none" : ""; c.setAttribute("cx", T.X(i)); if (v != null) c.setAttribute("cy", T.Y(v)); });
    const card = svg.closest(".card"), t = new Date(Date.now() - (T.n - 1 - i) * 300e3);
    card.querySelector(".tread").textContent = i === T.n - 1 ? TR("now") : t.toLocaleTimeString(rdLoc(), { hour: "2-digit", minute: "2-digit" }) + (" " + TR("clock"));
    T.series.forEach(s => { const b = card.querySelector(`b[data-s="${s.id}"]`); if (b) b.textContent = `${fmt(s.v[i], s.dec ?? 0)} ${unescH(s.unit)}`; });
  }
  function traceLeave(e) {
    const card = e.target.closest?.(".trace"); if (!card) return;
    const svg = card.querySelector(".trace-svg"), T = svg && TRACE[svg.dataset.k]; if (!T) return;
    svg.querySelector(".tguide").style.display = "none"; card.querySelector(".tread").textContent = TR("24_h");
    T.series.forEach(s => { const b = card.querySelector(`b[data-s="${s.id}"]`); if (b) b.textContent = unescH(`${valueOf(s.id).v} ${s.unit}`); });
  }
  function chartCard(c) {
    if (c.style === "trace") return traceCard(c.multi ? c : { label: c.label, warn: c.warn, series: [{ id: c.entity, label: c.label, unit: c.unit, color: c.color, dec: c.dec, warn: c.warn }] });
    if (c.multi) return trendCard(c.label, c.series.map(x => ({ ...x, cur: num(x.id) })));
    if (false) {
      const COL = ["--blue", "--orange", "--green"], vals = c.series.map(x => HS(x.id, num(x.id) || 0));
      const all = vals.flat(), lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * .1 || 1;
      return `<section class="card grow"><h2>${c.label} <em>${TR("24_h")}</em></h2>
        <div class="serleg">${c.series.map((x, i) => `<span><i style="background:var(${COL[i]})"></i>${x.label} <b>${valueOf(x.id).v} ${x.unit}</b></span>`).join("")}</div>
        ${lazy((W, H) => chartMulti(c.series.map((x, i) => ({ v: vals[i], color: css(COL[i]), fill: i === 0 })), { lo: lo - pad, hi: hi + pad, W, H }))}</section>`;
    }
    const now = HS(c.entity, c.base).at(-1);
    return `<section class="card grow"><h2>${c.label} <em><b class="hv">${fmt(now, c.dec)} ${c.unit}</b> ${TR("bullet_n", c.warn != null ? TR("limit_n", `${fmt(c.warn)} ${c.unit}`) : TR("24_h"))}</em></h2>${lazy((W, H) => chartSVG(c, 0, W, H))}</section>`;
  }
  // Warnungen/Störungen stehen im Gerätekopf; die Karte „Meldungen“ zeigt die übrigen Infos
  const warnMsgsOf = d => (d.msgs || []).filter(m => m[0] !== "ok");
  let EDIT_HOOK = null, HOLD = false;
  function fitDetail() {
    // Rastermodus: Zellen markieren, deren Inhalt nicht ganz passt (Listen bekommen dann einen weichen Auslauf)
    ROOT.querySelectorAll(".dgrid.gm>.card").forEach(c => c.classList.toggle("cut", c.scrollHeight > c.clientHeight + 2));
    if (EDIT_HOOK) queueMicrotask(EDIT_HOOK);
    placeDots();
    const g = ROOT.querySelector(".panel.detail .dgrid"); if (!g) return;
    if (![...g.children].some(c => c.scrollHeight > c.clientHeight + 2)) return;
    const h = g.querySelector(".msgs.hasl"); if (!h) return;
    if (h.querySelector(".msg")) h.querySelector(".dlog")?.remove(); else h.remove();
  }
  function msgsCard(d) {
    const rest = (d.msgs || []).filter(m => m[0] === "ok").concat(warnMsgsOf(d).slice(2));
    loadDevLog(d, d.haDevs);
    const log = [...(DLOG[d.id]?.rows || [])];
    // Letzter Start mit Firmware-Stand (wie „has updated to …“ im Controller); Zeitpunkt aus der Laufzeit
    const up = st(d.R?.uptime), fw = st(d.R?.firmware)?.attributes.installed_version;
    if (up && ok(up)) { const x = parseFloat(up.state), t = up.attributes.unit_of_measurement === "s" ? Date.now() - x * 1000 : Date.parse(up.state);
      if (!isNaN(t) && !log.some(r => Math.abs(r[1] - t) < 30 * 60e3)) log.push([fw ? TR("started_with_firmware_n", fw.split(".").slice(0, 3).join(".")) : TR("restarted"), t]); }
    log.sort((p, q) => q[1] - p[1]);
    if (!rest.length && !log.length) return "";
    const ms = rest.slice(0, 2);
    const hist = log.length ? `<div class="dlog"><h2>History</h2>${log.slice(0, rest.length ? 2 : 3).map(([t, w]) => `<div class="dl"><span>${t}</span><time>${whenTxt(w)}</time></div>`).join("")}</div>` : "";
    return `<section class="card wide msgs${hist ? " hasl" : ""}">${ms.length ? `<h2>${TR("messages")}${d.msgs.length > 2 ? ` <em>${TR("n_more_2", d.msgs.length - 2)}</em>` : ""}</h2>${ms.map(m => `<div class="msg ${m[0]}"><i></i><div>${m[1]}<time>${m[2]}</time></div></div>`).join("")}` : ""}${hist}</section>`;
  }
  // Jeder Block liefert eine Karte oder nichts (keine Daten). half = darf neben einem zweiten halben Block stehen.
  const BLOCK_RENDER = {
    tiles: d => d.tiles?.length && tilesCard(d),
    ports: d => d.ports && portCard(d),
    poe: d => d.poe && poeCard(d),
    system: d => d.sys && sysCard(d),
    internet: d => d.wan && wanCard(d),
    flow: d => d.flow && upsFlow(d),
    voltage: d => d.flow && voltCard(d),
    chart: (d, b) => { const c = chartOf(b, d.R); return c && chartCard(c); },
    outlets: d => d.outlets && outletCard(d),
    disks: d => d.disks && diskCard(d),
    recording: d => d.rec && recCard(d),
    messages: d => msgsCard(d),
    values: (d, b) => b.style === "hw" ? hwCard(d, b) : b.style === "compact" ? compactCard(d, b) : b.style === "ifaces" ? ifacesCard(d, b) : b.items?.length && (b.style === "rings" ? ringsCard(d, b) : `<section class="card"><h2>${b.label || TR("values")}</h2><div class="grid t3">${b.items.map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1]).map(([ref, id]) => { const v = valueOf(id);
      const txt = v.n == null && String(v.v).length > 9;   // Text statt Zahl (z. B. Client-Name): kleiner, höchstens zwei Zeilen
      return `<div class="tile"><span class="k">${nameOf(b, ref, id)}</span><span class="v ${txt ? "txt" : ""}" ${txt ? `title="${String(v.v).replace(/"/g, "&quot;")}"` : ""}>${v.v}<small>${v.u}</small></span>${v.u === "%" && v.n != null ? `<div class="meter"><b style="width:${Math.max(0, Math.min(100, v.n))}%"></b></div>` : ""}</div>`; }).join("")}</div></section>`),
    bars: (d, b) => b.items?.length && (b.style === "thermo" ? thermoCard(d, b) : `<section class="card grow"><h2>${b.label || TR("load")}</h2><div class="bars2 ${b.items.length > 5 && b.size === "full" ? "two" : ""}">${b.items.map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1]).map(([ref, id]) => { const v = valueOf(id), lo = b.min ?? 0, hi = b.max ?? 100;
      const p = v.n == null ? 0 : Math.max(0, Math.min(100, (v.n - lo) / ((hi - lo) || 1) * 100));
      return `<div class="b2"><span>${nameOf(b, ref, id)}</span><b>${v.v} ${v.u}</b><div class="meter"><b style="width:${p}%;${p > 85 ? "background:var(--orange)" : ""}"></b></div></div>`; }).join("")}</div></section>`),
    // Einzelwert: eine Entität als eigene Kachel, wahlweise mit 24-Std.-Kurve (wie eine Kachel aus „Auslastung“)
    entity: (d, b) => { const ref = b.items?.[0] || b.source, id = ref && entOf(ref, d.R); if (!id || !st(id)) return "";
      const v = valueOf(id), label = nameOf(b, ref, id);
      if (b.style !== "chart") return `<section class="card one"><span class="k">${label}</span><b class="v">${v.v}<small>${v.u}</small></b></section>`;
      HIST.want.add(id);
      return trendCard("", [{ label, id, cur: num(id), unit: v.u, color: b.colors?.[0] || "--blue", dec: Math.abs(num(id) || 0) < 10 ? 1 : 0, warn: b.warn }]).replace('<section class="card mtc">', '<section class="card mtc one">').replace(/<h2>[\s\S]*?<\/h2>/, ""); },
    status: (d, b) => b.items?.length && `<section class="card grow"><h2>${b.label || "Status"}</h2><div class="stat2">${b.items.map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1]).map(([ref, id]) => { const v = valueOf(id);
      return `<div class="s2 ${lamp(id)}"><i></i><span>${nameOf(b, ref, id)}</span><b>${v.v}${v.u ? " " + v.u : ""}</b></div>`; }).join("")}</div></section>`,
    ov_power: () => ovPower(ovData()),
    ov_temp: () => ovTemp(ovData()),
    ov_hints: () => ovHints(ovData()),
    ov_stats: () => ovStats(ovData()).replace('<div class="stats wide">', '<div class="stats ovstats">'),
    bays: (d, b) => baysCard(d, b),
    array: (d, b) => arrayCard(d, b),
    // ---- Einzel- und Bedien-Module (frei gestaltbar) ----
    gauge: (d, b) => { const o = oneEnt(d, b); if (!o) return ""; const lo = b.min ?? 0, hi = b.max ?? autoMax(o.v), p = frac(o.v.n, lo, hi), C = Math.PI * 40;
      return `<section class="card mod gauge"><span class="k">${o.label}</span><div class="gw"><svg viewBox="0 0 100 56"><path d="M10,50 A40,40 0 0 1 90,50" class="gtr"/><path d="M10,50 A40,40 0 0 1 90,50" class="gv" style="stroke:var(${thrCol(b, o.v.n)})" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}"/></svg>
        <b class="gval">${o.v.v}<small>${o.v.u}</small></b></div><span class="gmm"><i>${fmt(lo)}</i><i>${fmt(hi)}</i></span></section>`; },
    ring: (d, b) => { const o = oneEnt(d, b); if (!o) return ""; const lo = b.min ?? 0, hi = b.max ?? autoMax(o.v), p = frac(o.v.n, lo, hi), C = 2 * Math.PI * 42;
      return `<section class="card mod ringm"><div class="rw"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" class="gtr"/><circle cx="50" cy="50" r="42" class="gv" style="stroke:var(${thrCol(b, o.v.n)})" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 50 50)"/></svg>
        <b class="gval">${o.v.v}<small>${o.v.u}</small></b></div><span class="k">${o.label}</span></section>`; },
    stat: (d, b) => { const o = oneEnt(d, b); if (!o) return ""; HIST.want.add(o.id); const h = HIST.data[o.id], d0 = h ? h[0] : null, dv = o.v.n != null && d0 != null ? o.v.n - d0 : null;
      const tr = dv == null || Math.abs(dv) < 1e-9 ? "" : `<span class="trd ${dv > 0 ? "up" : "dn"}">${dv > 0 ? "▲" : "▼"} ${fmt(Math.abs(dv), Math.abs(dv) < 10 ? 1 : 0)} ${o.v.u} <em>${TR("vs_yesterday")}</em></span>`;
      return `<section class="card mod statm"><span class="k">${o.label}</span><b class="sv" style="color:var(${b.warn != null || b.alert != null ? thrCol(b, o.v.n) : "--label"})">${o.v.v}<small>${o.v.u}</small></b>${tr}</section>`; },
    progress: (d, b) => { const o = oneEnt(d, b); if (!o) return ""; const lo = b.min ?? 0, hi = b.max ?? autoMax(o.v), p = frac(o.v.n, lo, hi);
      return `<section class="card mod prog"><div class="ph"><span class="k">${o.label}</span><b>${o.v.v}<small>${o.v.u}</small></b></div><div class="pbar"><i style="width:${(p * 100).toFixed(1)}%;background:var(${thrCol(b, o.v.n)})"></i></div><span class="gmm"><i>${fmt(lo)}</i><i>${fmt(hi)}</i></span></section>`; },
    histogram: (d, b) => { const o = oneEnt(d, b); if (!o) return ""; HIST.want.add(o.id); const h = HS(o.id, o.v.n ?? 0), bars = [];
      for (let i = 0; i < 24; i++) bars.push(((h[i * 2] ?? 0) + (h[i * 2 + 1] ?? h[i * 2] ?? 0)) / 2);
      const mx = Math.max(...bars, 1e-9), col = b.colors?.[0] || "--blue", now = new Date().getHours();
      return `<section class="card mod histo"><div class="ph"><span class="k">${o.label}</span><b>${o.v.v}<small>${o.v.u}</small></b></div>
        <div class="hb">${bars.map((v, i) => `<i style="height:${Math.max(3, v / mx * 100).toFixed(0)}%;background:var(${col});opacity:${i === 23 ? 1 : .55}" title="${fmt(v, 1)} ${o.v.u}"></i>`).join("")}</div>
        <span class="gmm"><i>${String((now + 1) % 24).padStart(2, "0")}:00</i><i>${TR("now")}</i></span></section>`; },
    chips: (d, b) => { const ids = (b.items || []).map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1] && st(x[1])); if (!ids.length) return "";
      if (b.style === "list") { const ICON = { ok: "✓", alert: "!", warn: "!", off: "–" };
        return `<section class="card mod stlist">${b.label ? `<h2>${b.label}</h2>` : ""}<div class="sts">${ids.map(x => [...x, lamp(x[1])]).sort((x, y) => ({ alert: 0, warn: 1 }[x[2]] ?? 2) - ({ alert: 0, warn: 1 }[y[2]] ?? 2)).map(([ref, id, l]) => { const v = valueOf(id);
          return `<div class="st ${l}"><i>${ICON[l] || "✓"}</i><span>${nameOf(b, ref, id)}</span><b>${v.v}${v.u ? " " + v.u : ""}</b></div>`; }).join("")}${(() => { const okn = ids.filter(x => !["alert", "warn"].includes(lamp(x[1]))); return okn.length ? `<div class="st ok sum"><i>✓</i><span>${okn.length === ids.length ? TR("all_good") : TR("n_more", okn.length)}</span><b>${TR("no_problem")}</b></div>` : ""; })()}</div></section>`; }
      return `<section class="card mod chipsm">${b.label ? `<h2>${b.label}</h2>` : ""}<div class="chs">${ids.map(x => [...x, { alert: 0, warn: 1 }[lamp(x[1])] ?? 2]).sort((x, y) => x[2] - y[2]).map(([ref, id]) => { const v = valueOf(id); return `<span class="ch ${lamp(id)}"><i></i>${nameOf(b, ref, id)}<b>${v.v}${v.u ? " " + v.u : ""}</b></span>`; }).join("")}</div></section>`; },
    switch: (d, b) => { const ids = (b.items || []).map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1] && st(x[1])); if (!ids.length) return "";
      return `<section class="card mod swm">${b.label ? `<h2>${b.label}</h2>` : ""}${ids.map(([ref, id]) => { const on = ["on", "open", "playing", "home"].includes(st(id).state);
        return `<div class="swr"><span>${nameOf(b, ref, id)}</span><button class="tgl ${on ? "on" : ""}" data-toggle="${id}" role="switch" aria-checked="${on}" aria-label="${nameOf(b, ref, id)}"><i></i></button></div>`; }).join("")}</section>`; },
    button: (d, b) => { const ids = (b.items || []).map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1] && st(x[1])); if (!ids.length) return "";
      return `<section class="card mod btnm">${b.label ? `<h2>${b.label}</h2>` : ""}<div class="bts">${ids.map(([ref, id]) => `<button class="actb" data-press="${id}">${nameOf(b, ref, id)}</button>`).join("")}</div></section>`; },
    camera: (d, b) => { const o = oneEnt(d, b); if (!o) return ""; const pic = st(o.id).attributes.entity_picture; if (!pic) return "";
      return `<section class="card mod camm"><img src="${pic}${pic.includes("?") ? "&" : "?"}t=${Math.floor(Date.now() / 10000)}" alt="${o.label}" loading="lazy"><span class="camn">${o.label}</span></section>`; },
    heading: (d, b) => (b.label || b.text) && `<section class="card mod headm"><b>${b.label || ""}</b>${b.text ? `<span>${b.text}</span>` : ""}</section>`,
    clock: () => { const n = new Date(); return `<section class="card mod clockm"><b class="clk">${n.toLocaleTimeString(rdLoc(), { hour: "2-digit", minute: "2-digit" })}</b><span class="clkd">${n.toLocaleDateString(rdLoc(), { weekday: "long", day: "numeric", month: "long" })}</span></section>`; },
    note: (d, b) => d.slots ? slotsCard(d) : (b.text || d.passive) && `<section class="card"><p class="note" style="margin:0">${b.text || TR("passive_element_without_sensors_assignments_or")}</p></section>`,
  };
  // Community-Module (modules/<typ>/render.js): bekommen nur ctx mit fertig aufbereiteten Werten und liefern HTML
  for (const [type, mod] of Object.entries(RD_MODULES)) {
    const render = mod.render, tr = s => rdIsDe() ? (mod.de?.[s] ?? s) : s;   // Module schreiben Englisch, „de“ übersetzt
    const meta = rdCatalog().blocks[type] || {};
    BLOCK_RENDER[type] = (d, b) => {
      const items = (b.items || (b.source ? [b.source] : [])).map(ref => [ref, entOf(ref, d.R)]).filter(x => x[1] && st(x[1])).map(([ref, id]) => { const s = st(id), v = valueOf(id);
        return { id, name: nameOf(b, ref, id), state: s.state, value: v.v, unit: v.u, number: v.n ?? null, status: lamp(id), available: ok(s), attributes: { ...s.attributes } }; });
      if (meta.items && !items.length) return "";
      const opt = k => b[k] ?? (meta.options || []).find(o => o.key === k)?.default;
      const ctx = { device: unescDeep({ id: d.id, name: d.name, model: d.model, state: d.state, off: !!d.off }), items: unescDeep(items), option: k => unescDeep(opt(k)), fmt, esc: escH, t: tr, lang: () => RD_LANG };
      let html = "";
      try { html = render(ctx, unescDeep(b)) || ""; } catch (err) { console.warn(`Rack Display: Modul ${type}:`, err); html = `<p class="note">${TR("module_error")} ${escH(type)}</p>`; }
      return html && `<section class="card mod mod-${type}">${b.label !== "" ? `<h2>${b.label || escH(meta.name || type)}</h2>` : ""}${html}</section>`;
    };
  }
  function renderBlocks(d) {
    // Eigenes Layout (im Editor eingeschaltet): 12 Spalten × feste Zeilenzahl, Module der Reihe nach mit Breite × Höhe (wie HA-Abschnitte)
    if (d.options?.grid) {
      const G = rdGeometry(RAW?.display), span = b => { const l = b.layout || {}; return [Math.max(1, Math.min(12, l.w || 12)), Math.max(1, l.h || 3)]; };
      const cells = d.blocks.map((b, bi) => {
        if (!BLOCK_RENDER[b.type] && b.type !== "header") return "";
        const html = b.type === "header" ? headCard(d) : BLOCK_RENDER[b.type](d, b);
        const [w, h] = span(b), l = b.layout || {}, fixed = Number.isInteger(l.x) && Number.isInteger(l.y);
        // Feste Position (im Editor platziert) oder der Reihe nach einfüllen
        const stl = fixed ? `grid-column:${l.x + 1} / span ${Math.max(1, Math.min(w, 12 - l.x))} !important;grid-row:${l.y + 1} / span ${h} !important` : `grid-column:span ${w} !important;grid-row:span ${h} !important`;
        // Module ohne Daten: im Editor als leeres Feld sichtbar (damit man es anordnen kann), in der Anzeige ausgeblendet
        // Gerät aus: Module ohne erreichbare Werte grau (Platzhalter mit Titel, damit das Layout stehen bleibt)
        const dim = d.off && b.type !== "header" && !blockEnts(d, b).some(id => ok(st(id)));
        if (!html || (dim && !OFF_SKELETON.includes(b.type))) return dim ? `<section data-bi="${bi}" style="${stl}" class="gcell card offdim offph"><h2>${b.label || rdCatalog().blocks[b.type]?.name || b.type}</h2><p class="note">${TR("off_2")}</p></section>`
          : EDIT_HOOK ? `<section data-bi="${bi}" style="${stl}" class="gcell card empty-mod"><h2>${rdCatalog().blocks[b.type]?.name || b.type}</h2>${rdSkeleton(b.type)}</section>` : "";
        return html.replace(/<section class="/, `<section data-bi="${bi}" style="${stl}" class="gcell ${dim ? "offdim " : ""}`);
      }).join("");
      return `<div class="dgrid gm" style="--gc:12;--gr:${G.frows}">${cells}</div>`;
    }
    const items = [];
    for (const b of d.blocks) {
      if (b.type === "header" || !BLOCK_RENDER[b.type]) continue;
      const html = BLOCK_RENDER[b.type](d, b);
      if (html) items.push({ html, half: (b.size || rdCatalog().blocks[b.type]?.size) === "half" });
    }
    // Halbe Blöcke paarweise nebeneinander; ein halber Block ohne Partner geht über die volle Breite
    const wide = h => h.replace(/class="card(?![^"]*\bwide\b)/, 'class="card wide'), isWide = h => /class="card[^"]*\bwide\b/.test(h), grows = h => /class="card[^"]*\bgrow\b/.test(h);
    for (let i = 0; i < items.length; i++) {
      if (!items[i].half) { items[i].html = wide(items[i].html); continue; }
      if (items[i + 1]?.half) { i++; continue; }
      items[i].html = wide(items[i].html);
    }
    // Zeilen fürs Hochformat: Kopf + je Zeile (ganzes Modul oder Paar halber Module); Zeilen mit Verlauf/Liste wachsen mit
    const rows = ["auto"];
    for (let i = 0; i < items.length; i++) {
      const pair = items[i].half && items[i + 1]?.half && !isWide(items[i].html);
      const grow = grows(items[i].html) || (pair && grows(items[i + 1].html));
      rows.push(grow ? "minmax(0,1fr)" : "auto"); if (pair) i++;
    }
    // Port-Historie füllt nur dann den Rest, wenn sonst nichts wächst
    const pg = items.map((x, i) => /\bpgrow\b/.test(x.html) ? i : -1).filter(i => i >= 0);
    if (pg.length && rows.filter(r => r !== "auto").length > pg.length) {
      let ri = 1;
      for (let i = 0; i < items.length; i++) { const pair = items[i].half && items[i + 1]?.half && !isWide(items[i].html); if (/\bpgrow\b/.test(items[i].html)) { rows[ri] = "auto"; items[i].html = items[i].html.replace(" grow pgrow", " pgrow"); } ri++; if (pair) i++; }
    }
    if (!rows.includes("minmax(0,1fr)")) rows.push("minmax(0,1fr)");   // nichts wächst: freier Platz bleibt unten
    return `<div class="dgrid" style="--rows:${rows.join(" ")}">${headCard(d)}${items.map(x => x.html).join("")}</div>`;
  }

  function showDetail(d) {
    if (d.off && d.options?.grid && d.blocks?.length) return renderBlocks(d);
    if (d.off) return `<div class="dgrid nodata">${headCard(d)}<section class="card wide offc"><span class="offi">⏻</span><b>${TR("switched_off")}</b><span>${d.offSince ? TR("since_n", `${new Date(d.offSince).toLocaleString(rdLoc(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`) : TR("the_device_does_not_run_permanently")} ${TR("values_appear_here_automatically_once_it_is")}</span>${d.options?.power_on && st(d.options.power_on) ? (() => { const arm = ARMED?.id === d.options.power_on && Date.now() - ARMED.t < 4000;
      return `<button class="actb pwron ${arm ? "armed" : ""}" data-press="${d.options.power_on}" data-confirm="${TR("tap_again_to_power_on")}">${arm ? TR("tap_again_to_power_on") : TR("power_on")}</button>`; })() : ""}</section></div>`;
    if (!d.noData) return renderBlocks(d);
    const mm = members(d.id), lo = Math.min(...mm.map(x => x.u)), hi = Math.max(...mm.map(x => x.u + x.h - 1));
    return `<div class="dgrid nodata"><section class="card wide"><div class="dhero">
      <div class="top"><div style="min-width:0"><h1 style="font:700 24px/1.1 var(--font-display);margin:0 0 4px">${d.name}</h1><div class="sub" style="color:var(--label-2);font-size:13px">${d.model} · ${TR("u_n", `${lo}${hi > lo ? "–" + hi : ""}`)}</div></div>
        <span class="chip warn"><i></i>${TR("no_data")}</span></div>
      ${headThumb(d)}
      <p class="note" style="margin:6px 0 0">${TR("no_ha_device_linked")}</p>
    </div></section></div>`;
  }

  // Wärmekarte (Rack → Aussehen → Wärmekarte): Geräte im Rack nach Temperatur einfärben, eigener Knopf „Wärme“
  function heatPaint() {
    const temps = DEVICES.filter(d => d.temp != null), can = !!RACK.heatmap && temps.length >= 2, seg = ROOT.querySelector(".rack-meta .seg");
    let btn = $("sideHeat");
    if (can && !btn && seg) { seg.insertAdjacentHTML("beforeend", `<button id="sideHeat" aria-pressed="false">${TR("heat")}</button>`); btn = $("sideHeat"); }
    if (!can) { btn?.remove(); if (S.heat) { S.heat = false; } }
    const rack = $("rack"); rack?.classList.toggle("heat", !!S.heat);
    btn?.setAttribute("aria-pressed", String(!!S.heat));
    ROOT.querySelectorAll(".hits [data-id]").forEach(h => { const d = DEVICES.find(x => x.id === h.dataset.id), t = d?.temp;
      h.querySelector(":scope>.heat-t")?.remove(); h.style.removeProperty("--heat");
      if (!S.heat || t == null) return;
      const c = t >= TEMP_ALERT ? "#ff453a" : t >= TEMP_WARN ? "#ff9f0a" : t >= 65 ? "#ffd60a" : t >= 45 ? "#30d158" : "#64d2ff";
      h.style.setProperty("--heat", c); h.insertAdjacentHTML("beforeend", `<b class="heat-t">${fmt(t)}°</b>`); });
  }
  // Nachtmodus (Rack → Anzeige → Nachtmodus von/bis): dunkel, gedimmt, ohne Blinken
  function nightCheck() {
    const N = RAW?.display?.night, m = s => { const [h, mi] = String(s || "").split(":").map(Number); return h * 60 + (mi || 0); };
    let on = false;
    if (N?.from && N?.to) { const now = new Date(), t = now.getHours() * 60 + now.getMinutes(), a0 = m(N.from), b0 = m(N.to); on = a0 <= b0 ? t >= a0 && t < b0 : t >= a0 || t < b0; }
    if (WRAP.classList.contains("night") !== on) { WRAP.classList.toggle("night", on); WRAP.style.setProperty("--night-dim", String(N?.dim ?? 0.55)); WRAP.dispatchEvent(new CustomEvent("rd-night", { bubbles: true, composed: true })); }
  }
  function tick() { nightCheck(); ROOT.querySelectorAll(".clk").forEach(c => { c.textContent = new Date().toLocaleTimeString(rdLoc(), { hour: "2-digit", minute: "2-digit" }); }); const c = $("clock"); if (c) c.textContent = new Date().toLocaleTimeString(rdLoc(), { hour: "2-digit", minute: "2-digit" }); }

  /* ---------- Rendern ---------- */
  // Aussehen des Schranks: Gehäusefarbe (Vorgabe oder eigene Farbe), Türart, Farbe der Türbeschriftung
  const RACK_COLORS = { light: ["#f1f2f4", "#d6d8dc", "#b9bcc1"], graphite: ["#7b7f86", "#5d6168", "#45484e"], black: ["#3b3e43", "#26282c", "#17181b"], white: ["#ffffff", "#eef0f2", "#d5d8dc"] };
  function rackLook(rack) {
    const c = RACK.color || "light", set = RACK_COLORS[c];
    const v = set || [`color-mix(in srgb,${c} 70%,white)`, c, `color-mix(in srgb,${c} 72%,black)`];
    ["--steel-1", "--steel-2", "--steel-3"].forEach((k, i) => rack.style.setProperty(k, v[i]));
    rack.dataset.door = RACK.door || "mesh";
    rack.classList.toggle("rk-dark", c === "black" || c === "graphite" || (!set && /^#/.test(c) && parseInt(c.slice(1, 3), 16) * .3 + parseInt(c.slice(3, 5), 16) * .59 + parseInt(c.slice(5, 7), 16) * .11 < 110));
    rack.style.setProperty("--door-label", RACK.labelColor || "#e2372b");
  }
  let rackSig = "";
  function updateLeds() {
    for (const d of DEVICES) {
      if (!d.ports) continue;
      ROOT.querySelectorAll(`.leds[data-dev="${d.id}"] .pl-led.link`).forEach(el => {
        const n = +el.dataset.n, p = d.ports.find(x => x.n === n); if (!p) return;
        const v = `${ledDur(p, (n * 7919) % 100)}s`; if (el.style.animationDuration !== v) el.style.animationDuration = v;
      });
    }
  }
  function render(forceRack) {
    // Blinktempo der LEDs ändert sich mit dem Verkehr ständig: nicht neu zeichnen, sondern nur die Dauer anpassen
    const sig = JSON.stringify([RACK, S.sel, S.door, S.side, DEVICES.map(d => [d.id, d.u, d.h, d.state, d.image, (d.ports || []).map(p => [p.speed, p.poe ? 1 : 0])])]);
    if (forceRack || sig !== rackSig) { rackSig = sig; renderRack(); requestAnimationFrame(() => { cutDoor(); wledLayout(); }); }
    else updateLeds();
    heatPaint();
    renderPanel();
  }

  /* ---------- Bedienung ---------- */
  ROOT.addEventListener("pointermove", traceMove);
  ROOT.addEventListener("pointerdown", traceMove);
  ROOT.addEventListener("pointerleave", traceLeave, true);
  ROOT.addEventListener("click", e => {
    const t = e.target.closest("button,[data-back]");
    if (!t) return;
    const prevSel = S.sel;
    if (t.dataset.toggle) { const id = t.dataset.toggle, dom = id.split(".")[0]; HASS.callService(["light", "switch", "fan", "input_boolean", "cover", "lock"].includes(dom) ? dom : "homeassistant", "toggle", { entity_id: id }); t.classList.toggle("on"); return; }
    // Tasten mit Rückfrage: erst beim zweiten Tippen innerhalb von 4 s auslösen (Zustand übersteht Neuaufbau des Popups)
    if (t.dataset.press && t.dataset.confirm && !(ARMED?.id === t.dataset.press && Date.now() - ARMED.t < 4000)) { ARMED = { id: t.dataset.press, t: Date.now() };
      t.classList.add("armed"); t.textContent = t.dataset.confirm; setTimeout(() => { if (ARMED && Date.now() - ARMED.t >= 4000) { ARMED = null; renderPanel(); } }, 4100); return; }
    if (t.dataset.confirm) ARMED = null;
    if (t.dataset.press) { const id = t.dataset.press, dom = id.split(".")[0]; const [svc, act] = dom === "script" ? ["script", "turn_on"] : dom === "scene" ? ["scene", "turn_on"] : dom === "automation" ? ["automation", "trigger"] : [dom, "press"];
      HASS.callService(svc, act, { entity_id: id }); t.classList.add("pressed"); setTimeout(() => t.classList.remove("pressed"), 400); return; }
    if (t.dataset.wledPower !== undefined) { if (RAW?.wled?.entity_id) HASS.callService("light", "toggle", { entity_id: RAW.wled.entity_id }); return; }
    else if (t.dataset.port) { S.port = +t.dataset.port; }
    else if (t.dataset.bay) { S.bay = t.dataset.bay; }
    else if (t.dataset.id) { S.port = null; S.sel = S.sel === t.dataset.id && t.classList.contains("hit") ? null : t.dataset.id; }
    else if (t.dataset.back !== undefined) { S.sel = byId(S.sel)?.parent || null; }
    else if (t.id === "doorOpen" || t.id === "doorClosed" || t.id === "sideRear" || t.id === "sideHeat") {
      S.heat = t.id === "sideHeat";
      S.side = t.id === "sideRear" ? "rear" : "front"; S.door = t.id === "doorClosed";
      ["doorOpen", "doorClosed", "sideRear"].forEach(x => $(x).setAttribute("aria-pressed", x === t.id));
    }
    else return;
    if (S.sel !== prevSel) navAnim(S.sel ? "nav-in" : "nav-out");
    NAV.now = true; try { render(); } finally { NAV.now = false; }
  });
  let navT;
  function navAnim(cls) {
    WRAP.classList.remove("nav-in", "nav-out"); void WRAP.offsetWidth;
    WRAP.classList.add(cls); clearTimeout(navT); navT = setTimeout(() => WRAP.classList.remove(cls), 460);
    NAV.until = Date.now() + 480;
  }

  const timer = setInterval(tick, 10000);
  // Port-Historie alle 5 s auffrischen (nur die Balken, nicht die Karte)
  const liveTimer = setInterval(() => {
    const w = LIVE_SEL && ROOT.querySelector(".plive-wrap");
    if (w) w.innerHTML = liveSvg(LIVE_SEL);
  }, 5000);
  // Nach einer Weile ohne Berührung zurück zur Übersicht (Einstellung „display.idle“ in Sekunden, 0 = aus; Standard 60 s).
  // Die Editor-Vorschau wählt Geräte selbst aus und bleibt davon unberührt.
  let LAST_TOUCH = Date.now(), IDLE_OFF = false;
  ["pointerdown", "keydown", "wheel"].forEach(ev => ROOT.addEventListener(ev, () => { LAST_TOUCH = Date.now(); }, { passive: true, capture: true }));
  const idleTimer = setInterval(() => {
    const idle = RAW?.display?.idle ?? 60;
    if (IDLE_OFF || !idle || !(S.sel || S.side !== "front" || !S.door) || Date.now() - LAST_TOUCH < idle * 1000) return;
    S.sel = null; S.port = null; S.side = "front"; S.door = true; render();
  }, 5000);
  const histTimer = setInterval(() => { loadHistory(); loadEvents(); }, 60e3);
  const ro = new ResizeObserver(() => { if (!DEAD && RAW) { cutDoor(); wledLayout(); renderPanel(); } });
  ro.observe(WRAP);
  WLED.loop = true; requestAnimationFrame(wledFrame);

  // Beobachtete Entitäten einmal je Rack bestimmen; bei HA-Updates nur Objektvergleich (HA ersetzt geänderte Zustände)
  let WATCH = [], seen = [];
  function computeWatch() {
    WATCH = [...new Set(RAW.devices.flatMap(r => r.map ? [...Object.values(r.map.roles), ...r.map.problems, ...r.map.disks, ...Object.values(r.map.outlets),
      ...r.map.ports.flatMap(p => [p.speed, p.poe, p.rx, p.tx]), ...(r.map.cameras || [])] : []).concat(
      RAW.devices.flatMap(r => JSON.stringify(r.blocks || []).match(/\b(sensor|binary_sensor|switch|device_tracker)\.[a-z0-9_]+/g) || []),RAW.wled?.entity_id || [], RAW.temp_sensors || [], [...LIVE_WATCH]).filter(Boolean))];
    seen = [];
  }
  let lastRender = 0, pending = null;
  // Sprachwechsel (HA-Benutzer oder Rack → Anzeige → Sprache): feste Texte und Anzeige neu zeichnen
  rdFill(ROOT);
  const offLang = rdOnLang(() => { if (DEAD) return; rdFill(ROOT); if (RAW) { buildModel(RAW); render(true); } });
  return {
    setRack(rack) { rdForceLang(rack?.display?.lang); RAW = escDeep(rack); rack = RAW; setTimeout(nightCheck, 0); HIST.want.clear(); DISC.clear(); buildModel(rack); computeWatch(); render(true); loadHistory(true); loadEvents(); },
    setHass(h) {
      HASS = h; rdSetLang(h);
      if (!RAW) return;
      // nur neu zeichnen, wenn sich ein Zustand des Racks geändert hat (max. alle 2 s)
      let changed = false;
      for (let i = 0; i < WATCH.length; i++) { const s = h.states[WATCH[i]]; if (s !== seen[i]) { seen[i] = s; changed = true; } }
      if (!changed) return;
      recordLive(h);
      const go = () => { pending = null; if (HOLD) { pending = setTimeout(go, 500); return; } lastRender = Date.now(); buildModel(RAW); render(); };
      if (Date.now() - lastRender > 2000) go(); else if (!pending) pending = setTimeout(go, 2000);
    },
    // Für die Editor-Vorschau: Gerät von außen anzeigen (null = Übersicht)
    select(id) { IDLE_OFF = true; const g = id && byId(id); S.sel = g ? selOf(g) : null; S.port = null; if (g && ZERO_U.includes(g)) { S.side = "rear"; S.door = false; } render(); },
    // Editor: nach jedem Zeichnen der Detailansicht aufrufen (Bearbeitungsgriffe), Aktualisieren während Ziehen anhalten
    onPanel(fn) { EDIT_HOOK = fn; },
    // Editor-Bibliothek: ein Modul für ein Gerät in einen Behälter zeichnen (inkl. Kurven); false = keine Daten
    renderBlockInto(el, id, b) {
      b = escDeep(b);
      const d = id === "__ov" ? ovModel() : byId(id); if (!d) return false;
      const html = b.type === "header" ? headCard(d) : BLOCK_RENDER[b.type]?.(d, b); if (!html) { el.innerHTML = ""; return false; }
      const start = CHARTS.length; el.innerHTML = html;
      el.querySelectorAll(".cw").forEach(c => { const f = CHARTS[+c.dataset.ci]; if (+c.dataset.ci >= start && f) c.innerHTML = f(Math.max(120, c.clientWidth), Math.max(24, c.clientHeight || 40)); });
      CHARTS.length = start; return true;
    },
    hold(v) { HOLD = !!v; },
    destroy() { DEAD = true; offLang(); clearInterval(timer); clearInterval(idleTimer); clearInterval(liveTimer); clearInterval(histTimer); clearTimeout(pending); ro.disconnect(); },
  };
}

/* ---------- Anzeigegröße: Rack in fester Display-Fläche, passend skaliert (oder ganze Fläche) ---------- */
// Anzeige-Geometrie: Auflösung + Diagonale → Skalierung (gleiche Schriftgröße in mm wie auf dem 7"-Pi) und Raster der Detailansicht
const RD_INCH = { "pi-portrait": 7, "pi-landscape": 7, hd: 10.1, "hd-portrait": 10.1, fhd: 23.8, tablet: 9.7, custom: 15.6 };
function rdGeometry(disp = {}) {
  const D = rdCatalog().displays, p = D.find(x => x.key === (disp.preset || "pi-portrait")) || D[0];
  if (p.key === "fill") return { fill: true, key: "fill", frows: 14 };
  const w = p.key === "custom" ? Math.max(320, +disp.w || 480) : p.w || 480, h = p.key === "custom" ? Math.max(320, +disp.h || 800) : p.h || 800;
  const inch = +disp.inch || p.inch || RD_INCH[p.key] || 7, dpi = Math.hypot(w, h) / inch;
  const zoom = disp.scale ? disp.scale / 100 : Math.max(0.75, Math.min(3, Math.round(dpi / 133 * 20) / 20));
  const lw = Math.round(w / zoom), lh = Math.round(h / zoom);
  // Fläche der Detailansicht: hochkant die ganze Breite, quer nur rechts neben dem Rack; oben die Titelzeile
  const aw = lw > lh * 1.1 ? lw * 0.62 : lw, ah = lh - 50;
  const cols = Math.max(2, Math.min(16, Math.round(aw / 115))), rows = Math.max(3, Math.min(16, Math.round(ah / 95)));
  // Feines Raster für eigene Layouts: 12 Spalten wie bei HA, Zeilen à ca. 50 px
  const frows = Math.max(6, Math.min(40, Math.round(ah / 50)));
  return { w, h, inch, dpi: Math.round(dpi), zoom, lw, lh, cols, rows, frows, key: `${cols}x${rows}` };
}
function rdFrame(stage, wrap, rack, fill) {
  const g = rdGeometry(rack?.display), isFill = fill || g.fill;
  stage.classList.toggle("framed", !isFill); wrap.classList.toggle("framed", !isFill);
  wrap.style.width = isFill ? "" : `${g.lw}px`; wrap.style.height = isFill ? "" : `${g.lh}px`;
  wrap._fw = g.lw; wrap._fh = g.lh;
  const fit = () => { if (!wrap.classList.contains("framed")) return; const s = Math.min(stage.clientWidth / wrap._fw, stage.clientHeight / wrap._fh); if (s > 0) wrap.style.setProperty("--s", s.toFixed(4)); };
  if (!stage._ro) { stage._ro = new ResizeObserver(fit); stage._ro.observe(stage); }
  fit();
}

/* ---------- Web-Komponenten ---------- */
// Liefert true, wenn auf dem Server eine neuere Fassung liegt als die geladene
async function rdNewVersion() {
  try { const r = await fetch(`${RD_BASE}/version.txt`, { cache: "no-store" }); const v = r.ok ? (await r.text()).trim() : ""; return !!v && v !== RD_VERSION; }
  catch (e) { return false; }
}
const RD_HTML = `/*@@HTML@@*/`;

class RackDisplayElement extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: "open" }); }
  // Vor der Definition gesetzte Werte (HA ist schneller als der asynchrone Lader) an die Setter weiterreichen
  connectedCallback() { for (const k of ["narrow", "route", "panel", "hass"]) if (Object.prototype.hasOwnProperty.call(this, k)) { const v = this[k]; delete this[k]; this[k] = v; } }
  // Ändert sich die Karten-Konfiguration (Formular im Dashboard), die Anzeige damit neu aufbauen
  setConfig(config) { this._config = config || {}; if (this._started && this._app) { this.disconnectedCallback(); if (this._hass) this.hass = this._hass; } }
  _applyDark() { if (!this._wrap) return; const dk = !!this._hass?.themes?.darkMode || this._wrap.classList.contains("night"); this._wrap.classList.toggle("dark", dk); this._stage?.classList.toggle("dark", dk); }
  getCardSize() { return 12; }
  set narrow(v) {} set route(v) {} set panel(v) {}
  set hass(h) {
    this._hass = h; rdSetLang(h);
    if (!this._started) { this._started = true; this._start(); }
    else if (this._app) this._app.setHass(h);
    if (this._wrap) { this._applyDark(); }
  }
  async _start() {
    const isCard = this.tagName.toLowerCase() === "rack-display-card";
    // Anzeigegröße kommt aus dem Rack (Editor → Anzeige), Standard: Pi-Display hochkant 480 × 800, passend skaliert.
    // Karte mit layout: fill nutzt immer die ganze verfügbare Fläche.
    this.shadowRoot.innerHTML = `<link rel="stylesheet" href="${RD_BASE}/rack-display.css?v=${RD_VERSION}"><div class="stage"><div class="rd ${isCard ? "as-card" : ""}">${RD_HTML}</div></div>`;
    this._wrap = this.shadowRoot.querySelector(".rd");
    this._stage = this.shadowRoot.querySelector(".stage");
    rdFrame(this._stage, this._wrap, null, (this._config?.layout === "fill" || this._config?.view === "rack"));
    if (/touchkio|electron/i.test(navigator.userAgent)) this._wrap.classList.add("lite");
    this._applyDark(); this._wrap.addEventListener("rd-night", () => this._applyDark());
    this.style.height = isCard ? (this._config?.height || 720) + "px" : "100dvh";
    const app = this._app = createApp(this.shadowRoot, this._wrap);
    // Karte mit view: rack – nur Rack + Kopfzeile (mehrere Racks nebeneinander im Dashboard); Antippen öffnet das Gerät auf der Seite „Rack“
    if (isCard && this._config?.view === "rack") {
      this._wrap.classList.add("rack-only");
      if (!this._rackClick) this.shadowRoot.addEventListener("click", this._rackClick = e => { if (this._config?.view !== "rack") return; const h = e.target.closest?.(".hits [data-id], #pduHit"); if (!h) return; e.stopPropagation(); e.preventDefault();
        history.pushState(null, "", `/rack?rack=${encodeURIComponent(this._rackId || "")}&sel=${encodeURIComponent(h.dataset.id)}`); window.dispatchEvent(new CustomEvent("location-changed")); }, true);
    }
    // Seite „Rack“ / Kiosk: nach einem Update der Integration selbst neu laden (Karten in Dashboards nicht)
    if (!isCard) this._vt = setInterval(() => rdNewVersion().then(v => v && location.reload()), 3 * 60e3);
    this._app.setHass(this._hass);
    // erst zeigen, wenn das Rack da ist: dessen feste Sprache (Anzeige → Sprache) gilt sonst erst nach dem Laden
    this._wrap.style.visibility = "hidden";
    try { await this._load(); } finally { if (this._wrap) this._wrap.style.visibility = ""; }
    const unsub = await this._hass.connection.subscribeMessage(() => this._app && this._load(), { type: "rack_display/subscribe" });
    // Foto-Adressen sind signiert und laufen ab: einmal am Tag frisch laden (Kiosk läuft oft tagelang)
    clearInterval(this._rt); this._rt = setInterval(() => this._app && this._load(), 24 * 3600e3);
    if (this._app === app) this._unsub = unsub; else unsub();  // während des Starts geschlossen oder neu aufgebaut
  }
  async _load() {
    const r = await this._hass.connection.sendMessagePromise({ type: "rack_display/racks" });
    if (!this._app) return;
    const want = this._config?.rack_id || new URLSearchParams(location.search).get("rack");   // /rack?rack=<id> zeigt ein anderes Rack
    const rack = r.racks.find(x => x.id === want) || r.racks[0];
    if (rack) { this._rackId = rack.id; rdFrame(this._stage, this._wrap, rack, (this._config?.layout === "fill" || this._config?.view === "rack")); this._app.setRack(rack);
      // /rack?sel=<Gerät> öffnet direkt das Popup (z. B. aus einer Rack-Karte im Dashboard)
      const sel = !this._selDone && new URLSearchParams(location.search).get("sel"); this._selDone = true; if (sel) setTimeout(() => this._app?.select(sel), 300); }
    else this._wrap.innerHTML = `<p style="padding:24px">${TR("no_rack_created_yet")}${this._hass.user?.is_admin ? ` <a href="/rack-editor" style="color:var(--primary-color)">${TR("open_the_rack_editor")}</a>` : ""}</p>`;
  }
  disconnectedCallback() {
    this._app?.destroy(); this._unsub?.(); this._stage?._ro?.disconnect(); clearInterval(this._vt); clearInterval(this._rt);
    this._app = null; this._unsub = null; this._started = false;
  }
}
class RackDisplayPanel extends RackDisplayElement {}
class RackDisplayCard extends RackDisplayElement {
  // Karten-Auswahl im Dashboard: Vorgabe und Formular statt reinem YAML
  static getStubConfig() { return {}; }
  static getConfigForm() {
    // Sprache des HA-Benutzers (das Formular kann erscheinen, bevor eine Karte Daten bekommen hat)
    rdSetLang(document.querySelector("home-assistant")?.hass || { language: RD_USER });
    const L = { rack_id: TR("card_rack_id"), view: TR("card_view"), height: TR("card_height"), full: TR("card_view_full"), rack: TR("card_view_rack") };
    return {
      schema: [
        { name: "rack_id", selector: { text: {} } },
        { name: "view", selector: { select: { mode: "dropdown", options: [{ value: "full", label: L.full }, { value: "rack", label: L.rack }] } } },
        { name: "height", selector: { number: { min: 200, max: 2000, step: 10, mode: "box", unit_of_measurement: "px" } } },
      ],
      computeLabel: s => L[s.name],
    };
  }
}
if (!customElements.get("rack-display-panel")) customElements.define("rack-display-panel", RackDisplayPanel);
if (!customElements.get("rack-display-card")) customElements.define("rack-display-card", RackDisplayCard);
window.customCards = window.customCards || [];
if (!window.customCards.find(c => c.type === "rack-display-card")) {
  window.customCards.push({ type: "rack-display-card", name: "Rack Display", description: "Server rack with live values" });
}

// Für den Editor: Anzeige-Kern als Vorschau wiederverwenden
window.__rackDisplay = { rdSkeleton, rdT, rdObserve, rdSetLang, rdForceLang, rdLoc, createApp, RD_HTML, RD_BASE, RD_VERSION, get RD_CATALOG() { return rdCatalog(); }, TR, rdOnLang, rdNewVersion, rdFrame, rdGeometry };
