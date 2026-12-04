"use strict";

/* ============================================================
 * COINCAST — app.js (static front-end, no framework)
 *
 * Data rules (see ARCHITECTURE.md):
 *  - Frontend ONLY calls proxy /api/* — NEVER
 *    calls CoinGecko directly, no API key here.
 *  - When proxy is not up yet (e.g. file opened without server),
 *    frontend automatically uses SAMPLE DATA below that
 *    exactly matches the shape of /api/* responses.
 *  - "Signals" = clues from trading data, NOT price
 *    forecasts. The UI never shows prediction numbers.
 * ============================================================ */

/* ---------------- config ---------------- */

const API_BASE = "";            // empty = same origin (proxy at server/)
const REFRESH_MS = 60_000;      // "live" = polling every minute (server cache 60 seconds)

let inflight = 0;               // active fetch count -> island shows Connecting…
function beginLoad() { inflight += 1; updateIsland(); }
function endLoad() { inflight = Math.max(0, inflight - 1); updateIsland(); }

/* ---------------- small utils ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const numID = (v, min, max) =>
  Number(v).toLocaleString("en-US", {
    minimumFractionDigits: min,
    maximumFractionDigits: max == null ? min : max,
  });

// Money: "$3.14 B" (billion), "$2.35 M" (million), "$11,940", "$0.42"
function fmtUsd(v) {
  if (v == null || Number.isNaN(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e9) return "$" + numID(v / 1e9, 2, 2) + " B";
  if (a >= 1e6) return "$" + numID(v / 1e6, 2, 2) + " M";
  if (a >= 1000) return "$" + numID(Math.round(v), 0, 0);
  return "$" + numID(v, 2, 2);
}

// Signed money for PnL: "+$1.2 M" / "-$340"
function fmtSignedUsd(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return dash(v ?? null);
  return (n > 0 ? "+" : "-") + fmtUsd(Math.abs(n));
}

// Unit price: adjust decimal commas
function fmtPrice(v) {
  if (v == null || Number.isNaN(v)) return "–";
  const a = Math.abs(v);
  const d = a >= 100 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6;
  return "$" + numID(v, d, d);
}

// Coin count in wallet: "95 M", "1,850", "42.5"
function fmtBalance(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return numID(v / 1e9, 2, 2) + " M";
  if (a >= 1e6) return numID(v / 1e6, 2, 2) + " M";
  if (a >= 1e3) return numID(Math.round(v), 0, 0);
  return numID(v, 0, 2);
}

// Up/down chip in plain words (no jargon)
function chip(v) {
  if (v == null || Number.isNaN(v))
    return '<span class="chip flat">–</span>';
  const n = numID(Math.abs(v), 1, 1);
  if (v > 0) return '<span class="chip up">Up ' + n + "%</span>";
  if (v < 0) return '<span class="chip down">Down ' + n + "%</span>";
  return '<span class="chip flat">Stable</span>';
}

const chipText = (v) => {
  if (v == null || Number.isNaN(v)) return "–";
  if (v === 0) return "Stable";
  return (v > 0 ? "Up " : "Down ") + numID(Math.abs(v), 1, 1) + "%";
};

function relTime(iso) {
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return "";
  const s = Math.max(0, Math.round((Date.now() - d) / 1000));
  if (s < 30) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " hours ago";
  return Math.round(s / 86400) + " days ago";
}

function shortAddr(addr) {
  if (!addr) return "";
  return addr.length > 12 ? addr.slice(0, 4) + "…" + addr.slice(-4) : addr;
}

// Sanitize text from API: always safe string, never "undefined"
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Missing values -> dash, not text "undefined"
const dash = (v, fallback = "–") =>
  v == null || v === "" || Number.isNaN(v) ? fallback : v;

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/* Coin icon fallback (no logo image): premium gradient disc, not a flat circle.
   Gradient pair is picked by hashing the symbol so each coin keeps its own look. */
const COIN_GRADIENTS = [
  ["#5e5ce6", "#bf5af2"],
  ["#0a84ff", "#64d2ff"],
  ["#0fb8a5", "#30d158"],
  ["#ff9500", "#ff6b35"],
  ["#ff375f", "#ff6482"],
  ["#7c3aed", "#ec4899"],
  ["#0891b2", "#22c55e"],
  ["#4338ca", "#7c3aed"],
];
function coinIcon(sym, cls) {
  let h = 0;
  for (const c of String(sym)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const g = COIN_GRADIENTS[h % COIN_GRADIENTS.length];
  const style = "background:linear-gradient(135deg," + g[0] + "," + g[1] + ");" +
    "box-shadow:inset 0 0 0 1px rgba(255,255,255,.28),0 2px 6px rgba(0,0,0,.16);" +
    "text-shadow:0 1px 2px rgba(0,0,0,.25);";
  return '<span class="coin ' + (cls || "") + '" style="' + style + '">' +
    String(sym).slice(0, 2).toUpperCase() + "</span>";
}

function skeletonCards(n) {
  // Loading state lives in the notch (Connecting…), so the panels stay plain —
  // no fake gray lines pretending to be content.
  let s = "";
  for (let i = 0; i < n; i++) s += '<div class="card is-loading"></div>';
  return s;
}

/**
 * Show the plain loading cards only when the panel has no data yet. Once a view
 * has rendered something, refreshes keep the last snapshot visible while the
 * notch reports Connecting… / Live / Offline.
 */
function placeholderIfEmpty(root, n) {
  if (!root.querySelector(".card:not(.is-loading)")) root.innerHTML = skeletonCards(n);
}

function viewErrorHtml(message) {
  return '<div class="card"><div class="empty"><span class="big-emoji">⚠️</span>' +
    esc(message) + "</div></div>";
}

/* Label from score, if backend doesn't send one — CoinGecko ranges */
function greedLabelFromScore(score) {
  const s = Number(score);
  if (Number.isNaN(s)) return "–";
  if (s < 20) return "Extreme Fear";
  if (s < 40) return "Fear";
  if (s < 60) return "Neutral";
  if (s < 80) return "Greed";
  return "Extreme Greed";
}

/* ============================================================
 * Data layer: fetch proxy /api/* — no sample fallback. When an
 * endpoint is unreachable, callers render an honest error state.
 * ============================================================ */

async function fetchApi(path, timeoutMs = 4000) {
  beginLoad();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(API_BASE + path, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } catch {
    return null;
  } finally {
    endLoad();
  }
}

const epCache = {};

// ep("volume", "/api/volume") -> payload + source recorded (live only)
async function ep(name, path, timeoutMs) {
  const hit = epCache[name];
  const fresh = hit && Date.now() - hit.ts < REFRESH_MS && !hit.force;
  if (fresh) return hit.data;
  const live = await fetchApi(path, timeoutMs);
  if (live != null) {
    epCache[name] = { data: live, ts: Date.now(), force: false, source: "live" };
    updateIsland();
  }
  return live;
}

/* ---------------- Dynamic Island status ---------------- */

function updateIsland() {
  const dot = $("#live-dot");
  const label = $("#live-label");
  if (!dot || !label) return;
  if (inflight > 0) {
    const ROOTS = { home: "#home-root", market: "#market-root", portfolio: "#portfolio-root", alert: "#alert-root" };
    const root = document.querySelector(ROOTS[state.tab] || "#home-root");
    // The panel shows data already -> refreshing it ("Connecting…").
    // Otherwise this is the first open -> "Initializing…".
    const viewHasData = !!root && !!root.querySelector(".card:not(.is-loading)");
    dot.className = "dot connecting";
    label.textContent = viewHasData ? "Connecting…" : "Initializing…";
    return;
  }
  const hasLive =
    Object.values(epCache).some((c) => c.source === "live") ||
    (state.wallet && pfSrc === "live");
  if (!hasLive) {
    dot.className = "dot err";
    label.textContent = "Offline";
    return;
  }
  dot.className = "dot live";
  label.textContent = "Live";
}

/* ============================================================
 * Per-view renderers
 * ============================================================ */

/* "Coin" row used by home & market */
function gemRow(g) {
  const sym = dash(g.base_symbol || g.symbol, "–");
  const nm = esc(dash(g.base_name || g.name, "–"));
  const age = g.age_hours != null ? g.age_hours : g.pool_age_hours;
  const addr = g.base_token_address || g.token_address;
  const icon = g.image
    ? '<span class="coin photo"><img src="' + esc(g.image) + '" alt="" loading="lazy" onerror="this.parentNode.outerHTML=coinIcon(\'' + esc(sym).replace(/'/g, "\\'") + '\')"></span>'
    : coinIcon(sym);
  return '<div class="row tap" data-gem-addr="' + esc(addr || "") + '" title="Click to view details">' +
    icon +
    '<div class="meta">' +
      '<div class="t1">' + nm + '<span class="t1-sub">' + esc(sym) + "</span></div>" +
      '<div class="t2">Total value ' + fmtUsd(g.fdv_usd) + " · " + esc(dash(g.dex)) + " · age " + dash(age, "–") + " hours</div>" +
    "</div>" +
    '<div class="num"><div class="t1">' + fmtPrice(g.price_usd) + "</div>" +
    '<div class="t2">' + chip(g.change_24h_pct) + ' <span class="chev" aria-hidden="true">›</span></div></div>' +
  "</div>";
}

function nftRow(c) {
  const icon = c.image
    ? '<span class="coin photo nft"><img src="' + esc(c.image) + '" alt="" loading="lazy" onerror="this.parentNode.outerHTML=coinIcon(\'' + esc(dash(c.name, "?")).replace(/'/g, "\\'") + '\', \"nft\")"></span>'
    : coinIcon(dash(c.name, "?"), "nft");
  return '<div class="row tap" data-nft-id="' + esc(c.id || "") + '" title="Click to view details">' +
    icon +
    '<div class="meta">' +
      '<div class="t1">' + esc(dash(c.name, "–")) + "</div>" +
      '<div class="t2">Floor ' + fmtUsd(c.floor_price_usd) + " · 24h trade " + fmtUsd(c.volume_24h_usd) + " · " + dash(c.items != null ? c.items : c.total_supply, "–") + " works</div>" +
    "</div>" +
    '<div class="num"><div class="t1">' + fmtUsd(c.market_cap_usd) + "</div>" +
    '<div class="t2">' + chip(c.volume_change_24h_pct) + ' <span class="chev" aria-hidden="true">›</span></div></div>' +
  "</div>";
}


function volumeRow(t, maxVol) {
  const sym = dash(t.symbol, "–");
  const icon = t.image
    ? '<span class="coin photo"><img src="' + esc(t.image) + '" alt="" loading="lazy" onerror="this.parentNode.outerHTML=coinIcon(\'' + esc(sym).replace(/'/g, "\\'") + '\')"></span>'
    : coinIcon(sym);
  const w = Math.max(4, Math.round((t.volume_24h_usd / maxVol) * 100));
  return '<div class="row">' +
    icon +
    '<div class="meta">' +
      '<div class="t1">' + esc(dash(t.name, "–")) + '<span class="t1-sub">' + esc(dash(t.symbol, "–")) + "</span></div>" +
      '<div class="t2">24h traded: ' + fmtUsd(t.volume_24h_usd) + " · price " + fmtPrice(t.price_usd) + "</div>" +
      '<div class="vbar"><i data-w="' + w + '"></i></div>' +
    "</div>" +
    '<div class="num"><div class="t1">' + chipText(t.change_24h_pct) + "</div>" +
    '<div class="t2">Last 24 hours</div></div>' +
  "</div>";
}
function holdingRow(h, ctx) {
  const sym = dash(h.token || h.symbol, "–");
  const addr = h.token_address || h.address || "";
  const img = (ctx && ctx.imgByAddr && ctx.imgByAddr[addr]) || h.image;
  const icon = img
    ? '<span class="coin photo"><img src="' + esc(img) + '" alt="" loading="lazy" onerror="this.parentNode.outerHTML=coinIcon(\'' + esc(sym).replace(/'/g, "\\'") + '\')"></span>'
    : coinIcon(sym);
  const badges = [];
  const safe = ctx && ctx.safetyByAddr && ctx.safetyByAddr[addr];
  if (safe) {
    if (safe.flags.includes("honeypot")) badges.push('<span class="flag f-bad">honeypot</span>');
    if (safe.flags.includes("mint_authority")) badges.push('<span class="flag f-warn">mint authority</span>');
    if (safe.flags.includes("freeze_authority")) badges.push('<span class="flag f-warn">freeze authority</span>');
    if (safe.gt_score != null && safe.gt_score < 40) badges.push('<span class="flag f-warn">GT ' + safe.gt_score + "</span>");
  }
  const rwa = ctx && ctx.rwaByAddr && ctx.rwaByAddr[addr];
  if (rwa) badges.push('<span class="flag f-rwa">RWA · ' + esc(dash(rwa.name, rwa.symbol)) + "</span>");
  const badgeLine = badges.length ? '<div class="flags">' + badges.join("") + "</div>" : "";
  const pnl = ctx && ctx.pnlByAddr && ctx.pnlByAddr[addr];
  const pnlLine = pnl && pnl.total_pnl_usd != null
    ? '<div class="t3 pnl ' + (pnl.total_pnl_usd >= 0 ? "pos" : "neg") + '">PnL ' + fmtSignedUsd(pnl.total_pnl_usd) + "</div>"
    : "";
  return '<div class="row tap" data-gem-addr="' + esc(addr) + '" title="Click to view details">' +
    icon +
    '<div class="meta">' +
      '<div class="t1">' + esc(dash(h.name, "–")) + '<span class="t1-sub">' + esc(sym) + "</span></div>" +
      '<div class="t2">You have ' + (h.balance != null ? fmtBalance(h.balance) : "–") + " " + esc(sym) + " · price " + fmtPrice(h.price_usd) + "</div>" +
      badgeLine +
    "</div>" +
    '<div class="num"><div class="t1">' + fmtUsd(h.value_usd) + "</div>" +
    '<div class="t2">' + chip(h.change_24h_pct) + "</div>" +
    pnlLine +
    "</div>" +
  "</div>";
}
/* After card content renders, animate volume bars */
function animateBars(root) {
  requestAnimationFrame(() => {
    $$(".vbar i[data-w]", root).forEach((el) => {
      el.style.width = el.getAttribute("data-w") + "%";
    });
  });
}

/* ---------- HOME ---------- */

const SIG_RANK = { strong: 3, medium: 2, weak: 1 };
const SIG_TAG = {
  momentum: ['<span class="tag">Busy</span>', ""],
  volume: ['<span class="tag t-vol">Spiking</span>', "t-vol"],
  new: ['<span class="tag t-new">New</span>', "t-new"],
};

/* Weather states mapped to the CoinGecko Fear & Greed score. */
const WEATHER_STATES = {
  clear: {
    word: "Clear skies",
    copy: "The market feels brave right now. That can change fast, so keep your plan.",
  },
  cloudy: {
    word: "Cloudy",
    copy: "The market is waiting for a direction — no strong move either way.",
  },
  storm: {
    word: "Stormy",
    copy: "People are selling. Days like this are volatile — avoid rushed decisions.",
  },
};

function weatherKey(score) {
  var s = Number(score);
  if (!Number.isFinite(s)) return "cloudy";
  if (s >= 60) return "clear";
  if (s >= 40) return "cloudy";
  return "storm";
}

/* Deterministic rain: varied streaks so the pattern never visibly repeats. */
function rainDropsHtml(count) {
  var seed = 20261203;
  function rnd() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  var out = '';
  for (var i = 0; i < count; i += 1) {
    var near = i % 5 === 0;
    var x = (2 + rnd() * 96).toFixed(2);
    var delay = (-rnd() * 2.6).toFixed(2);
    var dur = near ? (0.42 + rnd() * 0.34).toFixed(2) : (0.62 + rnd() * 0.52).toFixed(2);
    var len = near ? (16 + rnd() * 14).toFixed(1) : (8 + rnd() * 11).toFixed(1);
    var width = near ? (1.5 + rnd() * 0.8).toFixed(2) : (0.7 + rnd() * 0.5).toFixed(2);
    var op = near ? (0.5 + rnd() * 0.32).toFixed(2) : (0.2 + rnd() * 0.26).toFixed(2);
    var drift = (-4 + rnd() * 12).toFixed(1);
    var fall = (300 + rnd() * 80).toFixed(0);
    out +=
      '<i style="--x:' + x + '%;--d:' + delay + 's;--t:' + dur + 's;--h:' + len +
      'px;--w:' + width + 'px;--o:' + op + ';--dr:' + drift + 'px;--f:' + fall + 'px"></i>';
  }
  return out;
}

function weatherHeroHtml(d) {
  var score = Number(d.score);
  var hasScore = Number.isFinite(score);
  var key = weatherKey(score);
  var state = WEATHER_STATES[key];

  var labelText = hasScore
    ? ((d.label != null && String(d.label).trim())
        ? dash(String(d.label).trim(), greedLabelFromScore(score))
        : greedLabelFromScore(score))
    : "No reading";

  // Sentiment chip color mapping
  var sent = (d.sentiment || '').toLowerCase().replace(/\s+/g, '_');
  var sentimentCls = '';
  if (/extreme\s*fear|extreme_fear/.test(sent)) sentimentCls = 'sent-extreme-fear';
  else if (/^\s*fear$|^_fear|_fear\b/.test(sent)) sentimentCls = 'sent-fear';
  else if (/neutral/.test(sent)) sentimentCls = 'sent-neutral';
  else if (/extreme\s*greed|extreme_greed/.test(sent)) sentimentCls = 'sent-extreme-greed';
  else if (/greed/.test(sent)) sentimentCls = 'sent-greed';

  var chip = hasScore
    ? '<span class="sentiment-chip ' + sentimentCls + '">' + esc(labelText) + '</span>'
    : '';

  var drops = rainDropsHtml(64);

  return (
    '<section class="card card-weather weather-' + key + '" ' +
      'aria-label="Crypto market weather: ' + (hasScore ? numID(score, 0, 0) : 'unavailable') + ' out of 100, ' + esc(labelText) + '">' +
      '<div class="weather-sky" aria-hidden="true">' +
        '<span class="weather-sun"></span>' +
        '<span class="weather-cloud c-a"></span>' +
        '<span class="weather-cloud c-b"></span>' +
        '<span class="weather-rain">' + drops + '</span>' +
      '</div>' +
      '<div class="weather-body">' +
        '<h2 class="weather-kicker">Crypto market weather</h2>' +
        '<div class="weather-temp">' + (hasScore ? numID(score, 0, 0) + '&deg;' : '&ndash;') + '</div>' +
        '<div class="weather-head">' + chip + '<span class="weather-state">' + esc(state.word) + '</span></div>' +
        '<p class="weather-copy">' + esc(hasScore ? state.copy : 'The Fear and Greed reading is unavailable right now — check back in a minute.') + '</p>' +
        '<p class="weather-source"><a href="https://www.coingecko.com" target="_blank" rel="noopener">Source: CoinGecko</a> — Fear and Greed Index</p>' +
      '</div>' +
    '</section>'
  );
}

async function loadHome() {
  placeholderIfEmpty($("#home-root"), 4);
  const [v, g, n, t, gr] = await Promise.all([
    ep("volume", "/api/volume", 15000),
    ep("gems", "/api/gems", 25000),
    ep("nfts", "/api/nfts", 15000),
    ep("trends", "/api/trends", 15000),
    ep("greed", "/api/greed", 15000),
  ]);

  if (!v) {
    $("#home-root").innerHTML = viewErrorHtml(
      "Market data is not available right now — check that the backend server is running.",
    );
    return;
  }

  const gemsTop = (g?.gems || []).slice(0, 3);
  const nftTop = (n?.collections || [])
    .filter((c) => c.volume_change_24h_pct > 0)
    .sort((a, b) => b.volume_change_24h_pct - a.volume_change_24h_pct)
    .slice(0, 3);
  const topSigs = (t?.signals || [])
    .map(normalizeSignal)
    .sort((a, b) => (SIG_RANK[b.strength] || 0) - (SIG_RANK[a.strength] || 0))
    .slice(0, 2);

  $("#home-root").innerHTML =
    (gr ? weatherHeroHtml(gr) : "") +
    '<div class="card card-hero">' +
      "<h2>Today</h2>" +
      '<p class="desc">How much money moved in the Solana market in the last 24 hours.</p>' +
      '<div class="big">' + fmtUsd(v.total_volume_24h_usd) + "</div>" +
      '<p class="hero-sub">From ' + v.tokens.length + " top coins · updated " + relTime(v.updated_at) + "</p>" +
    "</div>" +
    (gemsTop.length
      ? '<div class="card">' +
        "<h2>" + SIG_TAG["new"][0] + ' New coins getting busy</h2>' +
        '<div class="rows">' + gemsTop.map(gemRow).join("") + "</div>" +
        "</div>"
      : "") +
    (nftTop.length
      ? '<div class="card">' +
        "<h2>" + SIG_TAG["volume"][0] + ' Hot digital art</h2>' +
        '<div class="rows">' + nftTop.map(nftRow).join("") + "</div>" +
        "</div>"
      : "") +
    (topSigs.length
      ? '<div class="card">' +
        "<h2>Strongest signals right now</h2>" +
        '<div class="rows">' + topSigs.map(sigRow).join("") + "</div>" +
        '<div style="margin-top:10px"><button type="button" class="btn link" data-goto="alert">See all signals →</button></div>' +
        "</div>"
      : "");
}

/* ---------- MARKET ---------- */

async function loadMarket() {
  placeholderIfEmpty($("#market-root"), 4);
  const [v, g, n] = await Promise.all([
    ep("volume", "/api/volume", 15000),
    ep("gems", "/api/gems", 25000),
    ep("nfts", "/api/nfts", 15000),
  ]);

  if (!v) {
    $("#market-root").innerHTML = viewErrorHtml(
      "Market data is not available right now — check that the backend server is running.",
    );
    return;
  }

  const maxVol = Math.max(...v.tokens.map((t) => t.volume_24h_usd));
  const gemsAll = [...(g?.gems || [])].sort((a, b) => b.fdv_usd - a.fdv_usd);
  const nftsAll = [...(n?.collections || [])].sort((a, b) => b.volume_change_24h_pct - a.volume_change_24h_pct);

  $("#market-root").innerHTML =
    '<div class="card card-hero">' +
      "<h2>Trading today</h2>" +
      '<p class="desc">Total money moving through the Solana market in the last 24 hours.</p>' +
      '<div class="big">' + fmtUsd(v.total_volume_24h_usd) + "</div>" +
      '<p class="hero-sub">Updated ' + relTime(v.updated_at) + " · refreshes every minute</p>" +
      (v.note ? '<p class="fine">' + esc(v.note) + "</p>" : "") +
    "</div>" +

    '<div class="card">' +
      "<h2>Most traded</h2>" +
      '<p class="desc">Longer bar = more people buying and selling that coin today.</p>' +
      '<div class="rows">' + v.tokens.map((t) => volumeRow(t, maxVol)).join("") + "</div>" +
    "</div>" +

    (gemsAll.length
      ? '<div class="card">' +
        "<h2>" + SIG_TAG["new"][0] + " New coins (total value ≥ $1M)</h2>" +
        '<p class="desc">New coins in the last 48 hours with total value past $1 million. "Total value" = price × circulating supply.</p>' +
        '<div class="rows">' + gemsAll.map(gemRow).join("") + "</div>" +
        "</div>"
      : "") +

    (nftsAll.length
      ? '<div class="card">' +
        "<h2>Digital art (NFT)</h2>" +
        '<p class="desc">Digital art on Solana. "Floor price" = cheapest price for one piece. Rising sales means more people trading.</p>' +
        '<div class="rows">' + nftsAll.map(nftRow).join("") + "</div>" +
        '<p class="fine">Only showing collections listed in our data — not all digital art on Solana.</p>' +
        "</div>"
      : "");
}

/* ---------- PORTFOLIO ---------- */

let pfSrc = null;

function portfolioFormHtml() {
  return (
    '<div class="card">' +
      "<h2>Check your wallet</h2>" +
      '<p class="desc">Paste your Solana wallet address. Data is read directly from the chain, <strong>view-only</strong> — no password, no login, and can\'t move anything from your wallet.</p>' +
      '<form id="wallet-form" autocomplete="off">' +
        '<div class="field">' +
          '<input type="text" id="wallet-input" class="wallet" placeholder="Paste Solana wallet address… (32–44 characters)" spellcheck="false" autocomplete="off">' +
          '<button type="submit" class="btn">View contents</button>' +
        "</div>" +
        '<div class="field split">' +
          '<button type="button" id="connect-phantom" class="btn ghost">Connect Phantom</button>' +
        "</div>" +
      "</form>" +
      '<p class="fine">Wallet addresses aren\'t secrets like passwords — safe to paste anywhere. Digital art (NFTs) don\'t show in this section.</p>' +
    "</div>"
  );
}

function portfolioResultHtml(d, source, extra) {
  const banner = source === "mock"
    ? '<div class="banner">Backend server is not running, so what you see is <u>demo sample data</u>. Your real wallet will appear once the backend connects.</div>'
    : "";
  const empty = !d.holdings || !d.holdings.length
    ? '<div class="empty"><span class="big-emoji">🗒️</span>This wallet has no visible contents (or the data isn\'t available).</div>'
    : "";

  const pnl = extra && extra.pnl;
  const pnlCard = pnl && (pnl.total_realized_pnl_usd != null || pnl.total_unrealized_pnl_usd != null)
    ? '<div class="card">' +
      "<h2>Profit & loss</h2>" +
      '<p class="desc">What this wallet has made (realized) and what it is sitting on (unrealized), all-time.</p>' +
      '<div class="pnl-grid">' +
        '<div class="stat"><div class="stat-l">Realized</div><div class="stat-v pnl ' + (pnl.total_realized_pnl_usd >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_realized_pnl_usd) + "</div></div>" +
        '<div class="stat"><div class="stat-l">Unrealized</div><div class="stat-v pnl ' + (pnl.total_unrealized_pnl_usd >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_unrealized_pnl_usd) + "</div></div>" +
        '<div class="stat"><div class="stat-l">Total</div><div class="stat-v pnl ' + ((pnl.total_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_pnl_usd) + "</div></div>" +
      "</div>" +
      '<p class="fine">PnL comes from CoinGecko wallet tracking; wallets with no trades show zeros.</p>' +
      "</div>"
    : "";

  const safety = extra && extra.safety;
  const flaggedTokens = safety
    ? (safety.tokens || []).filter((t) => t.flags.length || (t.gt_score != null && t.gt_score < 40))
    : [];
  const safetyCard = safety && safety.checked
    ? '<div class="card">' +
      "<h2>Safety check</h2>" +
      '<p class="desc">Top ' + safety.checked + ' holdings scanned for red flags. ' + safety.flagged_count + " flagged.</p>" +
      (flaggedTokens.length
        ? '<div class="rows">' + flaggedTokens.map((t) =>
            '<div class="row compact">' +
            '<div class="meta"><div class="t1">' + esc(dash(t.name, "?")) + '<span class="t1-sub">' + esc(dash(t.symbol, "–")) + "</span></div>" +
            '<div class="t2">' + shortAddr(t.address) + "</div></div>" +
            '<div class="flags">' +
              t.flags.map((f) => '<span class="flag ' + (f === "honeypot" ? "f-bad" : "f-warn") + '">' + esc(f.replace("_", " ")) + "</span>").join("") +
              (t.gt_score != null && t.gt_score < 40 ? '<span class="flag f-warn">GT ' + t.gt_score + "</span>" : "") +
            "</div>" +
            "</div>")
          .join("") + "</div>"
        : '<div class="empty"><span class="big-emoji">🛡️</span>No red flags found among top holdings.</div>') +
      "</div>"
    : "";

  const rwa = extra && extra.rwa;
  const rwaNote = rwa && rwa.issuer_count
    ? '<p class="fine">RWA index: ' + rwa.issuer_count + " issuers · " + rwa.token_count + " Solana tokens.</p>"
    : "";

  return (
    banner +
    '<div class="card card-hero">' +
      "<h2>Total wallet value</h2>" +
      '<div class="big">' + fmtUsd(d.total_value_usd) + "</div>" +
      '<p class="hero-sub">' + shortAddr(d.address) + " · updated " + relTime(d.updated_at) + "</p>" +
      '<p class="fine">Value = current coin price × number of coins. Prices move constantly, so the number can change anytime.</p>' +
    "</div>" +
    pnlCard +
    safetyCard +
    (empty ||
      ('<div class="card"><h2>' + d.holdings.length + " coins in this wallet</h2>" +
       '<p class="desc">How much you have, current prices, and 24-hour changes. Tap a coin for details.</p>' +
       '<div class="rows">' + d.holdings.map((h) => holdingRow(h, extra)).join("") + "</div>" +
       '<p class="fine">' + (d.note || "") + "</p>" +
       rwaNote +
       "</div>")) +
    '<div class="card"><button type="button" id="change-wallet" class="btn ghost" style="width:100%">Change wallet</button></div>'
  );
}

async function loadPortfolioView() {
  const root = $("#portfolio-root");
  if (!state.wallet) {
    root.innerHTML = portfolioFormHtml();
    $("#wallet-input").focus();
    return;
  }
  // Same wallet as last time: keep its snapshot on screen while refreshing.
  if (!(state.wallet === pfAddr && pfData)) root.innerHTML = skeletonCards(2);
  let data;
  if (pfSrc === "live" && state.wallet === pfAddr && Date.now() - pfTs < REFRESH_MS) {
    data = pfData;
  } else {
    const live = await fetchApi("/api/portfolio?address=" + encodeURIComponent(state.wallet), 20000);
    if (!live) {
      pfSrc = null;
      updateIsland();
      root.innerHTML = viewErrorHtml(
        "Wallet data is not available right now — check that the backend server is running.",
      );
      return;
    }
    data = live;
    pfSrc = "live";
    pfAddr = state.wallet;
    pfTs = Date.now();
    pfData = data;
    updateIsland();
  }

  // Show the balance sheet immediately; enrichment loads behind it so a slow
  // first safety check never blanks the view. The safety check hits ~9
  // CoinGecko calls and can take ~20s on a cold cache.
  root.innerHTML = portfolioResultHtml(data, pfSrc, null);

  const [pnlLive, safetyLive, rwaData] = await Promise.all([
    fetchApi("/api/pnl?address=" + encodeURIComponent(state.wallet), 15000),
    fetchApi("/api/safety?address=" + encodeURIComponent(state.wallet), 25000),
    ep("rwas", "/api/rwas", 20000),
  ]);
  const pnl = pnlLive && pnlLive.tokens ? pnlLive : null;
  const safety = safetyLive && safetyLive.checked ? safetyLive : null;

  // Real logos for the top 30 holdings via the batch tokens/multi endpoint.
  const holdingAddrs = (data.holdings || [])
    .map((h) => h.token_address || h.address)
    .filter(Boolean)
    .slice(0, 30);
  const multiLive = holdingAddrs.length
    ? await fetchApi("/api/tokens/multi?addresses=" + encodeURIComponent(holdingAddrs.join(",")), 20000)
    : null;
  const imgByAddr = {};
  if (multiLive && Array.isArray(multiLive.tokens)) {
    for (const t of multiLive.tokens) {
      if (t.address && t.image) imgByAddr[t.address] = t.image;
    }
  }

  pfContext = {
    pnlByAddr: pnl ? Object.fromEntries(pnl.tokens.map((t) => [t.address, t])) : {},
    safetyByAddr: safety ? Object.fromEntries(safety.tokens.map((t) => [t.address, t])) : {},
    rwaByAddr: (rwaData && rwaData.by_address) || {},
    imgByAddr,
  };

  root.innerHTML = portfolioResultHtml(data, pfSrc, { pnl, safety, rwa: rwaData, imgByAddr });
}

let pfAddr = null;
let pfTs = 0;
let pfData = null;
let pfContext = null;   // per-token PnL / safety / RWA for the current wallet

/* ---------- ALERTS (signals) ---------- */

function sigItem(s) {
  const rank = SIG_RANK[s.strength];
  const hasStrength = rank != null;
  let dots = hasStrength
    ? Array.from({ length: 3 }, (_, i) => '<i class="' + (i < rank ? "on" : "") + '"></i>').join("")
    : "";
  const tag = s.tagText
    ? '<span class="tag">' + esc(s.tagText) + "</span>"
    : SIG_TAG[s.type] ? SIG_TAG[s.type][0] : '<span class="tag">' + esc(dash(s.type, "signal")) + "</span>";
  const sym = dash(s.symbol || s.asset, "–");
  const icon = s.image
    ? '<span class="coin photo"><img src="' + esc(s.image) + '" alt="" loading="lazy" onerror="this.parentNode.outerHTML=coinIcon(\'' + esc(sym).replace(/'/g, "\\'") + '\')"></span>'
    : coinIcon(sym);
  const asset = esc(dash(s.asset, "–"));
  const summary = s.summary ? "<p>" + esc(s.summary) + "</p>" : "";
  const subParts = [];
  if (s.volume_24h_usd != null || s.change_24h_pct != null)
    subParts.push("24h traded: " + fmtUsd(s.volume_24h_usd) + " · " + chipText(s.change_24h_pct));
  return (
    '<div class="sig">' +
      '<span class="sig-icon">' + icon + "</span>" +
      '<div class="sig-body">' +
        '<div class="sig-top">' + tag +
          '<span class="asset">' + asset + "</span>" +
          (hasStrength ? '<span class="strength">' + dots + " " + esc(s.strength) + "</span>" : "") +
        "</div>" +
        summary +
        (subParts.length ? '<p class="sig-sub">' + subParts.join(" · ") + "</p>" : "") +
      "</div>" +
    "</div>"
  );
}

/* Compact signal row: same .row layout as Most traded / New coins / Hot digital art
   (icon + name + subtitle, value on the right). Detail lengkap (summary, dots)
   tetap ada di tab Alerts lewat sigItem. */
function sigRow(s) {
  const sym = dash(s.symbol || s.asset, "\u2013");
  const icon = s.image
    ? '<span class="coin photo"><img src="' + esc(s.image) + '" alt="" loading="lazy" onerror="this.parentNode.outerHTML=coinIcon(\'' + esc(sym).replace(/'/g, "\\'") + '\')"></span>'
    : coinIcon(sym);
  const asset = esc(dash(s.asset, "\u2013"));
  const label = esc(dash(s.tagText, "signal"));
  const strength = s.strength ? " \u00b7 " + esc(s.strength) : "";
  return '<div class="row">' +
    icon +
    '<div class="meta">' +
      '<div class="t1">' + asset + '<span class="t1-sub">' + esc(sym) + "</span></div>" +
      '<div class="t2">' + label + strength + "</div>" +
    "</div>" +
    '<div class="num"><div class="t1">' + chipText(s.change_24h_pct) + "</div>" +
    '<div class="t2">Last 24 hours</div></div>' +
  "</div>";
}

/**
 * The live /api/trends signal shape (name/description/signal{label,confidence,
 * basis}) differs from the flat mock shape sigItem() renders. Normalize both
 * to the render shape so real signals show up instead of empty cards.
 */
function normalizeSignal(s) {
  if (s.strength !== undefined || s.summary !== undefined || s.asset !== undefined) return s;
  const sig = s.signal || {};
  const confidence = sig.confidence;
  return {
    id: s.coingecko_coin_id ?? null,
    asset: dash(s.name, s.symbol),
    symbol: s.symbol ?? null,
    image: s.image ?? null,
    dex: null,
    type: null,
    tagText: sig.label ?? "signal",
    strength: confidence === "high" ? "strong" : confidence === "medium" ? "medium" : "weak",
    summary: s.description || (sig.label ? "Signal: " + sig.label : ""),
    change_24h_pct: sig.basis?.change_24h_pct ?? null,
    volume_24h_usd: sig.basis?.volume_24h_usd ?? null,
  };
}

function chartSymbols(t) {
  const syms = new Set(["SOL"]);
  if (t && t.market && typeof t.market.symbol === "string") syms.add(t.market.symbol);
  return Array.from(syms);
}

async function loadAlertsView() {
  placeholderIfEmpty($("#alert-root"), 3);
  const t = await ep("trends", "/api/trends");

  if (!t || !Array.isArray(t.signals)) {
    $("#alert-root").innerHTML = viewErrorHtml(
      "Signal data is not available right now — check that the backend server is running.",
    );
    return;
  }

  const sigs = t.signals.map(normalizeSignal).sort((a, b) => (SIG_RANK[b.strength] || 0) - (SIG_RANK[a.strength] || 0));
  const syms = chartSymbols(t);
  if (!syms.includes(state.chartSymbol)) state.chartSymbol = syms[0];

  $("#alert-root").innerHTML =
    '<div class="card">' +
      "<h2>How to read signals</h2>" +
      '<p class="desc">Signals are <strong>clues from trading data</strong> — not price forecasts. Three types:</p>' +
      '<ul class="sig-types">' +
        '<li>' + SIG_TAG.momentum[0] + " more people buying and selling, for several days" + "</li>" +
        '<li>' + SIG_TAG.volume[0] + " trading spikes suddenly in one day" + "</li>" +
        '<li>' + SIG_TAG.new[0] + " brand new coin or artwork getting attention fast" + "</li>" +
      "</ul>" +
      '<p class="fine">Three green dots = strong signal. Signals can miss, so don\'t rely on this alone for decisions.</p>' +
    "</div>" +

    '<div class="card"><h2>Latest signals</h2>' +
      '<div class="rows sig-list">' + sigs.map(sigItem).join("") + "</div>" +
    "</div>" +

    '<div class="card">' +
      '<div class="chart-head"><h2>Last 24 hours chart</h2>' +
        '<select id="sym-select" class="sym" aria-label="Pick a coin">' +
        syms.map((s) => '<option value="' + s + '"' + (s === state.chartSymbol ? " selected" : "") + ">" + s + "</option>").join("") +
        "</select></div>" +
      '<p class="desc">Each bar = one hour. Green bars mean the hour closed higher than it opened; red means lower. This is history, not predictions.</p>' +
      '<div class="chart-wrap"><canvas id="ohlc-canvas"></canvas></div>' +
    "</div>";

  const sel = $("#sym-select");
  sel.addEventListener("change", () => {
    state.chartSymbol = sel.value;
    drawChart();
  });
  drawChart();
  scrollToChart();
}

/* ---------------- Auto-scroll to chart when entering Alerts tab ---------------- */

function scrollToChart() {
  const wrap = document.querySelector(".chart-wrap");
  if (!wrap) return;
  // Use scrollIntoView (reliable in all environments); behavior:'instant' avoids race with switchTab's smooth-scroll
  try { wrap.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" }); } catch (_) {}
}

/* ---------------- OHLC chart (canvas, no library) ---------------- */

function chartPoints() {
  const t = epCache["trends"] && epCache["trends"].data;
  const rows = t && Array.isArray(t.ohlc) ? t.ohlc : null;
  if (!rows || !rows.length) return { points: [], live: true };
  // Live OHLC arrives as raw [ [timestamp, open, high, low, close], ... ].
  const points = rows.map((c) => ({ t: c[0], o: c[1], h: c[2], l: c[3], c: c[4] }));
  return { points, live: true };
}

/**
 * Small OHLC canvas for the token detail sheet. Candles arrive as
 * [timestamp, open, high, low, close] arrays from /api/token/:address/chart.
 */
function drawMiniChart(canvas, candles) {
  if (!canvas || !candles || !candles.length) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300;
  const h = 130;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const padT = 8, padB = 18, padL = 4, padR = 40;
  let min = Infinity, max = -Infinity;
  for (const c of candles) { min = Math.min(min, c[3]); max = Math.max(max, c[2]); }
  const range = (max - min) || 1;
  const y = (v) => padT + (1 - (v - min) / range) * (h - padT - padB);
  const n = candles.length;
  const slot = (w - padL - padR) / n;
  const cw = Math.max(3, Math.min(9, slot * 0.55));
  const dec = max >= 100 ? 1 : max >= 1 ? 2 : max >= 0.01 ? 4 : 6;

  ctx.font = "10px -apple-system, 'SF Pro Text', sans-serif";
  ctx.textAlign = "left";
  for (let g = 0; g <= 2; g++) {
    const val = min + (range * g) / 2;
    const yy = y(val);
    ctx.strokeStyle = "rgba(28,28,46,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, yy);
    ctx.lineTo(w - padR + 6, yy);
    ctx.stroke();
    ctx.fillStyle = "#9d9dae";
    ctx.fillText("$" + numID(val, dec, dec), w - padR + 10, yy + 3);
  }

  candles.forEach((c, i) => {
    const x = padL + slot * i + slot / 2;
    const up = c[4] >= c[1];
    const color = up ? "#1eb454" : "#ff3b30";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y(c[2]));
    ctx.lineTo(x, y(c[3]));
    ctx.stroke();
    const top = y(Math.max(c[1], c[4]));
    const bot = y(Math.min(c[1], c[4]));
    ctx.fillStyle = color;
    ctx.fillRect(x - cw / 2, top, cw, Math.max(1.5, bot - top));
  });
}

function drawChart() {
  const canvas = $("#ohlc-canvas");
  if (!canvas) return;
  const { points } = chartPoints();
  if (!points || !points.length) return;

  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 360;
  const h = 190;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const padT = 12, padB = 24, padL = 4, padR = 52;
  let min = Infinity, max = -Infinity;
  for (const p of points) { min = Math.min(min, p.l); max = Math.max(max, p.h); }
  const range = (max - min) || 1;
  const y = (v) => padT + (1 - (v - min) / range) * (h - padT - padB);
  const n = points.length;
  const slot = (w - padL - padR) / n;
  const cw = Math.max(3, Math.min(9, slot * 0.55));
  const dec = max >= 100 ? 1 : max >= 1 ? 2 : 4;

  // guide lines + price labels
  ctx.font = "10px -apple-system, 'SF Pro Text', sans-serif";
  ctx.textAlign = "left";
  for (let g = 0; g <= 3; g++) {
    const val = min + (range * g) / 3;
    const yy = y(val);
    ctx.strokeStyle = "rgba(28,28,46,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, yy);
    ctx.lineTo(w - padR + 8, yy);
    ctx.stroke();
    ctx.fillStyle = "#9d9dae";
    ctx.fillText("$" + numID(val, dec, dec), w - padR + 12, yy + 3);
  }

  // OHLC bars
  points.forEach((p, i) => {
    const x = padL + slot * i + slot / 2;
    const up = p.c >= p.o;
    const color = up ? "#1eb454" : "#ff3b30";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y(p.h));
    ctx.lineTo(x, y(p.l));
    ctx.stroke();
    const top = y(Math.max(p.o, p.c));
    const bot = y(Math.min(p.o, p.c));
    ctx.fillStyle = color;
    ctx.fillRect(x - cw / 2, top, cw, Math.max(1.5, bot - top));
  });

  // Hour labels (start / middle / end)
  const hourLabel = (t) => {
    const d = new Date(t);
    return String(d.getHours()).padStart(2, "0") + "." + String(d.getMinutes()).padStart(2, "0");
  };
  ctx.fillStyle = "#9d9dae";
  ctx.textAlign = "left";
  ctx.fillText(hourLabel(points[0].t), padL, h - 6);
  ctx.textAlign = "center";
  ctx.fillText(hourLabel(points[Math.floor(n / 2)].t), padL + slot * (n / 2), h - 6);
  ctx.textAlign = "right";
  ctx.fillText("now", padL + slot * n, h - 6);
}

/* ============================================================
 * Tab navigation + events
 * ============================================================ */

const state = { tab: "home", wallet: null, chartSymbol: "SOL" };

const LOADERS = {
  home: loadHome,
  market: loadMarket,
  portfolio: loadPortfolioView,
  alert: loadAlertsView,
};

function switchTab(name) {
  state.tab = name;
  $$(".view").forEach((el) => el.classList.toggle("active", el.dataset.view === name));
  $$(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  $("#app").scrollTo({ top: 0, behavior: "smooth" });
  LOADERS[name]();
}

let toastTimer = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}

/* Events bound once on root element (survive re-render) */
function bindEvents() {
  $$(".tabbar button").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  // "See all signals", etc.
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-goto]");
    if (g) switchTab(g.dataset.goto);

    // Click coin row -> coin detail
    const gemRowEl = e.target.closest(".row[data-gem-addr]");
    if (gemRowEl && gemRowEl.dataset.gemAddr) {
      const addr = gemRowEl.dataset.gemAddr;
      openTokenDetail(addr, gemItemByAddr(addr));
      return;
    }

    // Click NFT row -> collection detail
    const nftRowEl = e.target.closest(".row[data-nft-id]");
    if (nftRowEl && nftRowEl.dataset.nftId) {
      const id = nftRowEl.dataset.nftId;
      openNftDetail(id, nftItemById(id));
    }

    // Close sheet: click backdrop / close button
    if (e.target.closest("#sheet-close") || e.target === $("#sheet-backdrop")) closeSheet();
  });

  // ESC closes detail sheet
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sheetOpen) closeSheet();
  });

  // Portfolio form (delegated: form element replaced each render)
  $("#portfolio-root").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#wallet-input");
    const addr = (input ? input.value : "").trim();
    if (!addr) { toast("Please enter your wallet address first."); return; }
    state.wallet = addr;
    loadPortfolioView();
  });

  $("#portfolio-root").addEventListener("click", (e) => {
    if (e.target.closest("#connect-phantom")) {
      // Read-only connect: we only ask Phantom for the wallet address, never
      // sign anything or request transaction permissions.
      const sol = window.solana;
      if (!sol || !sol.isPhantom) {
        toast("Phantom not found — install the extension or paste an address instead.");
        return;
      }
      sol.connect({ onlyIfTrusted: false })
        .then((res) => {
          const addr = res && res.publicKey && res.publicKey.toString();
          if (!addr) return;
          state.wallet = addr;
          loadPortfolioView();
        })
        .catch(() => toast("Connection cancelled."));
    }
    if (e.target.closest("#change-wallet")) {
      state.wallet = null;
      pfSrc = null;
      loadPortfolioView();
    }
    // "View contents" button also triggers submit
    if (e.target.matches('.field .btn[type="submit"], .field .btn:not(.ghost):not([type])')) {
      const input = $("#wallet-input");
      const addr = (input ? input.value : "").trim();
      if (addr) { state.wallet = addr; loadPortfolioView(); }
      else { toast("Please enter your wallet address first."); }
    }
  });
}

/* ============================================================
 * Detail sheet (coin & digital art)
 * Click gem/NFT row -> GET /api/token/:address or
 * GET /api/nfts/:id; endpoint not up -> sample data
 * matching the contract (null fields = hidden rows).
 * ============================================================ */

let lastDetail = null;    // { type: "token"|"nft", key, item } for retry button
let sheetOpen = false;
let sheetReturnFocus = null;

function sheetSkel(title) {
  return (
    '<div class="sheet-title">' + esc(title) + "</div>" +
    '<div class="skel-line w60"></div>' +
    '<div class="skel-line"></div>' +
    '<div class="skel-line w80"></div>'
  );
}

function sheetErrorHtml(title, key) {
  return (
    '<div class="sheet-title">' + esc(title) + "</div>" +
    '<div class="empty"><span class="big-emoji">🔎</span>' +
    "Details can't be loaded (detail endpoint not active on server)." +
    "</div>" +
    '<div style="text-align:center;margin-top:8px">' +
    '<button type="button" class="btn ghost" id="sheet-retry">Try again</button></div>'
  );
}

/* One stat tile in detail grid; null/undefined = tile not rendered */
function statTile(label, value) {
  if (value == null || value === "" || (typeof value === "number" && Number.isNaN(value))) return "";
  return '<div class="stat"><div class="stat-l">' + esc(label) + "</div>" +
    '<div class="stat-v">' + value + "</div></div>";
}

function tokenDetailHtml(d, source) {
  const name = esc(dash(d.name, "–"));
  const sym = esc(dash(d.symbol, "–"));
  const headImg = d.logo
    ? '<span class="coin photo big"><img src="' + esc(d.logo) + '" alt="" onerror="this.parentNode.outerHTML=coinIcon(\'' + sym.replace(/'/g, "\\'") + '\')"></span>'
    : coinIcon(sym, "big");
  const subLines = [
    d.dex ? "Traded on " + esc(d.dex) : "",
    d.pool_created_at ? "Listed " + relTime(d.pool_created_at) : "",
  ].filter(Boolean).join(" · ");
  const links = (d.links && (d.links.website || d.links.twitter)) || {};
  const linkBtn = (href, txt) =>
    href ? '<a class="dl-link" href="' + esc(href) + '" target="_blank" rel="noopener">' + txt + "</a>" : "";
  const ageLine = d.age_hours != null
    ? '<div class="dl-row"><span class="stat-l">Coin age</span><span class="stat-v">' +
      "Age " + numID(d.age_hours, 0, 1) + " hours</span></div>"
    : "";
  const holdersLine = d.holders != null
    ? '<div class="dl-row"><span class="stat-l">Holdings</span>' +
      '<span class="stat-v">' + numID(d.holders, 0, 0) + "</span></div>"
    : "";

  const pnlTiles = d.pnl
    ? statTile("Realized PnL", '<span class="pnl ' + ((d.pnl.realized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(d.pnl.realized_pnl_usd) + "</span>") +
      statTile("Unrealized PnL", '<span class="pnl ' + ((d.pnl.unrealized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(d.pnl.unrealized_pnl_usd) + "</span>") +
      (d.pnl.avg_buy_price != null ? statTile("Avg buy", fmtPrice(d.pnl.avg_buy_price)) : "") +
      (d.pnl.avg_sell_price != null ? statTile("Avg sell", fmtPrice(d.pnl.avg_sell_price)) : "") +
      (d.pnl.buy_count != null ? statTile("Buys", numID(d.pnl.buy_count, 0, 0)) : "")
    : "";

  const safetyRows = d.safety
    ? '<div class="dl-sec"><div class="dl-sec-h">Safety</div>' +
      (d.safety.gt_score != null ? '<div class="dl-row"><span class="stat-l">GeckoTerminal score</span><span class="stat-v">' + d.safety.gt_score + " / 100</span></div>" : "") +
      (d.safety.is_honeypot ? '<div class="dl-row"><span class="stat-l">Status</span><span class="stat-v f-bad">flagged honeypot</span></div>' : "") +
      (d.safety.mint_authority ? '<div class="dl-row"><span class="stat-l">Mint authority</span><span class="stat-v f-warn">switched on</span></div>' : "") +
      (d.safety.freeze_authority ? '<div class="dl-row"><span class="stat-l">Freeze authority</span><span class="stat-v f-warn">switched on</span></div>' : "") +
      (d.safety.developer_holding_percentage != null ? '<div class="dl-row"><span class="stat-l">Top holder share</span><span class="stat-v">' + numID(d.safety.developer_holding_percentage, 1, 1) + "%</span></div>" : "") +
      "</div>"
    : "";

  const rwaLine = d.rwa
    ? '<div class="dl-row"><span class="stat-l">Asset type</span><span class="stat-v"><span class="flag f-rwa">RWA · ' + esc(dash(d.rwa.name, d.rwa.symbol)) + "</span></span></div>"
    : "";

  return (
    '<div class="sheet-title">' + name + ' <span class="t1-sub">' + sym + "</span></div>" +
    '<div class="dl-head">' + headImg +
      '<div class="dl-name">' + (subLines ? '<div class="dl-dex">' + subLines + "</div>" : "") + "</div></div>" +
    '<div class="dl-grid">' +
      statTile("Current price", fmtPrice(d.price_usd)) +
      statTile("Total value", fmtUsd(d.fdv_usd)) +
      statTile("24h traded", fmtUsd(d.volume_24h_usd)) +
      statTile("Market cap", fmtUsd(d.market_cap_usd)) +
      pnlTiles +
      ageLine +
      holdersLine +
    "</div>" +
    rwaLine +
    safetyRows +
    (linkBtn(links.website, "Visit website") || linkBtn(links.twitter, "X (Twitter) account")
      ? '<div class="dl-links">' + linkBtn(links.website, "Visit website") + linkBtn(links.twitter, "X (Twitter) account") + "</div>"
      : "") +
    '<p class="fine">' +
      (source === "mock" ? "Detail server is not active — what you see is sample data. " : "") +
      "Address: " + shortAddr(d.address) + " · " + (d.updated_at ? "updated " + relTime(d.updated_at) : "data from CoinGecko") +
    "</p>"
  );
}

function nftDetailHtml(d, source) {
  const name = esc(dash(d.name, "–"));
  const sym = d.symbol ? ' <span class="t1-sub">' + esc(d.symbol) + "</span>" : "";
  const headImg = d.image
    ? '<span class="coin photo nft big"><img src="' + esc(d.image) + '" alt="" onerror="this.parentNode.outerHTML=coinIcon(\'' + esc(dash(d.name, "?")).replace(/'/g, "\\'") + '\', \"nft\")"></span>'
    : coinIcon(dash(d.name, "?"), "nft big");
  const nativeLine = d.floor_price_native != null ? " · in SOL: " + numID(d.floor_price_native, 2, 4) : "";
  const creatorLine = d.creator
    ? '<div class="dl-row"><span class="stat-l">Creator</span><span class="stat-v">' + esc(String(d.creator)) + "</span></div>"
    : "";
  return (
    '<div class="sheet-title">' + name + sym + "</div>" +
    '<div class="dl-head">' + headImg +
      '<div class="dl-name"><div class="dl-dex">Digital art on Solana</div></div></div>' +
    '<div class="dl-grid">' +
      statTile("Floor price", fmtUsd(d.floor_price_usd) + (nativeLine ? '<small>' + nativeLine + "</small>" : "")) +
      statTile("24h traded", fmtUsd(d.volume_24h_usd)) +
      statTile("Market cap", fmtUsd(d.market_cap_usd)) +
      statTile("Owners", numID(d.owners, 0, 0)) +
      statTile("Total works", numID(d.total_supply, 0, 0)) +
      creatorLine +
    "</div>" +
    '<p class="fine">' +
      (source === "mock" ? "Detail server is not active — what you see is sample data. " : "") +
      "Collection code: " + esc(dash(d.id, "–")) +
    "</p>"
  );
}

function openSheet() {
  if (sheetOpen) return;
  sheetOpen = true;
  sheetReturnFocus = document.activeElement;
  $("#sheet-backdrop").removeAttribute("hidden");
  $("#sheet-backdrop").classList.add("show");
  $("#sheet").removeAttribute("hidden");
  $("#sheet").classList.add("show");
  document.querySelector(".app").style.overflow = "hidden";
  requestAnimationFrame(() => {
    $("#sheet-backdrop").classList.add("show");
    $("#sheet").classList.add("show");
  });
  $("#sheet-close").focus();
}

function closeSheet() {
  if (!sheetOpen) return;
  sheetOpen = false;
  $("#sheet").classList.remove("show");
  $("#sheet-backdrop").classList.remove("show");
  document.querySelector(".app").style.overflow = "";
  setTimeout(() => {
    $("#sheet").hidden = true;
    $("#sheet-backdrop").hidden = true;
    $("#sheet-body").innerHTML = "";
  }, 380);
  if (sheetReturnFocus && sheetReturnFocus.focus) sheetReturnFocus.focus();
  sheetReturnFocus = null;
}

async function openTokenDetail(addr, item) {
  lastDetail = { type: "token", key: addr, item };
  $("#sheet-body").innerHTML = sheetSkel("Coin details");
  openSheet();
  const live = await fetchApi("/api/token/" + encodeURIComponent(addr), 20000);
  if (!document.getElementById("sheet") || !sheetOpen) return; // already closed
  if (live) {
    // Attach what the wallet view already knows about this token: PnL, safety
    // flags and RWA status, so the detail sheet can show them without more calls.
    const ctx = pfContext || {};
    const pnl = ctx.pnlByAddr && ctx.pnlByAddr[addr];
    const safe = ctx.safetyByAddr && ctx.safetyByAddr[addr];
    const rwa = ctx.rwaByAddr && ctx.rwaByAddr[addr];
    const enriched = pnl || safe || rwa ? { ...live, pnl, safety: safe, rwa } : live;
    $("#sheet-body").innerHTML = tokenDetailHtml(enriched, "live");

    // Per-token 7-day price chart (onchain OHLCV) — the same endpoint the
    // reference build loads when a holding is expanded.
    const chartLive = await fetchApi("/api/token/" + encodeURIComponent(addr) + "/chart", 15000);
    if (
      document.getElementById("sheet") && sheetOpen &&
      chartLive && Array.isArray(chartLive.candles) && chartLive.candles.length
    ) {
      const sec = document.createElement("div");
      sec.className = "dl-sec";
      sec.innerHTML =
        '<div class="dl-sec-h">Price · last 7 days</div>' +
        '<div class="chart-wrap mini"><canvas id="token-chart-canvas"></canvas></div>';
      $("#sheet-body").appendChild(sec);
      requestAnimationFrame(() => drawMiniChart($("#token-chart-canvas"), chartLive.candles));
    }
  } else {
    $("#sheet-body").innerHTML = sheetErrorHtml("Coin details", addr);
  }
  const retry = $("#sheet-retry");
  if (retry) retry.addEventListener("click", () => openTokenDetail(addr, item));
}

async function openNftDetail(id, item) {
  lastDetail = { type: "nft", key: id, item };
  $("#sheet-body").innerHTML = sheetSkel("Artwork details");
  openSheet();
  const live = await fetchApi("/api/nfts/" + encodeURIComponent(id), 20000);
  if (!document.getElementById("sheet") || !sheetOpen) return;
  if (live) {
    $("#sheet-body").innerHTML = nftDetailHtml(live, "live");
  } else {
    $("#sheet-body").innerHTML = sheetErrorHtml("Artwork details", id);
  }
  const retry = $("#sheet-retry");
  if (retry) retry.addEventListener("click", () => openNftDetail(id, item));
}

/* Find list item from epCache by key (for mock fallback) */
function gemItemByAddr(addr) {
  const list = epCache["gems"] && epCache["gems"].data && epCache["gems"].data.gems;
  if (!list) return null;
  return list.find((g) => (g.base_token_address || g.token_address) === addr) || null;
}
function nftItemById(id) {
  const list = epCache["nfts"] && epCache["nfts"].data && epCache["nfts"].data.collections;
  if (!list) return null;
  return list.find((c) => c.id === id) || null;
}

/* ---------------- start ---------------- */

function init() {
  bindEvents();
  switchTab("home");

  // "Live" = polling every minute (in sync with 60-second server cache)
  setInterval(() => {
    Object.keys(epCache).forEach((k) => { epCache[k].force = true; });
    pfTs = 0; // force portfolio refetch
    LOADERS[state.tab]();
  }, REFRESH_MS);

  // Redraw chart when screen size changes
  window.addEventListener("resize", debounce(() => {
    if (state.tab === "alert") drawChart();
  }, 150));
}

document.addEventListener("DOMContentLoaded", init);
