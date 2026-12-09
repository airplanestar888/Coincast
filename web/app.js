"use strict";

/* ============================================================
 * COINCAST — app.js (Solana Market Weather & Safe Wallet Radar)
 *
 * Data rules (see ARCHITECTURE.md):
 *  - Frontend ONLY calls proxy /api/* — NEVER calls CoinGecko directly.
 *  - No fake/sample data fallback when an endpoint fails; render honest error UI.
 *  - Computed labels (weather mood, safety flags, momentum) are labeled as
 *    CoinCast signals/computations, never price predictions or financial advice.
 * ============================================================ */

const API_BASE = "";
const REFRESH_MS = 60_000;
const SOLANA_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const RECENT_WALLETS_KEY = "coincast_recent_wallets_v1";
const WATCHLIST_KEY = "coincast_watchlist_v1";
const WATCH_ALERTS_KEY = "coincast_watch_alerts_v1";
const WALLET_PROVIDER_KEY = "coincast_wallet_provider_v1";
let connectedWallet = null;

const WALLET_PRESETS = [
  { label: "xStocks Whale", address: "4gtnFprfzM2CRtRZeh8BuscNFTKvkvF4Cfzb1uneuAJs" },
  { label: "SOL Whale", address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM" },
];

const TOKEN_PRESETS = [
  { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { label: "JUP", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { label: "TSLAx", address: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB" },
];

const ALLOC_COLORS = ["#38bdf8", "#2dd4bf", "#a855f7", "#fbbf24", "#f472b6", "#64748b"];

let inflight = 0;
function beginLoad() { inflight += 1; updateIsland(); }
function endLoad() { inflight = Math.max(0, inflight - 1); updateIsland(); }

/* ---------------- SVG Icon System ---------------- */

const SVG_PATHS = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  pool: '<circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/>',
  droplet: '<path d="M12 3s6 6.8 6 11a6 6 0 1 1-12 0c0-4.2 6-11 6-11Z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="3.5"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a3.5 3.5 0 0 1 0 6.75"/>',
  tag: '<path d="M12.6 2.6H5a2 2 0 0 0-2 2v7.6a2 2 0 0 0 .6 1.4l7.8 7.8a2 2 0 0 0 2.8 0l6.2-6.2a2 2 0 0 0 0-2.8l-7.8-7.8a2 2 0 0 0-1.4-.6Z"/><circle cx="7.5" cy="7.5" r="1.2" fill="currentColor" stroke="none"/>',
  activity: '<path d="M3 12h3.5l2.5-6 4 12 2.5-6H21"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
  arrowUp: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  arrowDown: '<path d="m7 7 10 10"/><path d="M17 8v9H8"/>',
  minus: '<path d="M5 12h14"/>',
  shieldCheck: '<path d="M12 2.5 4.5 5.8v5.5c0 5 3.2 9.2 7.5 10.5 4.3-1.3 7.5-5.5 7.5-10.5V5.8L12 2.5Z"/><path d="m9 12 2 2 4-4"/>',
  shieldAlert: '<path d="M12 2.5 4.5 5.8v5.5c0 5 3.2 9.2 7.5 10.5 4.3-1.3 7.5-5.5 7.5-10.5V5.8L12 2.5Z"/><path d="M12 8.5v4"/><circle cx="12" cy="15.5" r=".8" fill="currentColor" stroke="none"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9-9"/><path d="m17 6 3 3"/><path d="m14.5 8.5 2.5 2.5"/>',
  flame: '<path d="M12 2.5c2 3.3 5 5.6 5 10a5 5 0 1 1-10 0c0-2.2.8-4 2-5.5.2 1.8 1.5 2.8 2.5 2.8-.6-2.2-.3-4.6.5-7.3Z"/>',
  wallet: '<rect x="3" y="5.5" width="18" height="13.5" rx="3"/><path d="M3 10h18"/><circle cx="16.8" cy="14.5" r="1.1" fill="currentColor" stroke="none"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8"/><path d="M12 3a13 13 0 0 1 0 18 13 13 0 0 1 0-18Z"/>',
  xLogo: '<path d="M4 4l16 16M20 4 4 20"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  radar: '<path d="M5.5 16.5a8.5 8.5 0 0 1 12.2-10"/><path d="M8.8 17.7a4.6 4.6 0 0 1 6.7-5.4"/><circle cx="12" cy="17.5" r="1.6" fill="currentColor" stroke="none"/>',
  alertTriangle: '<path d="m10.3 3.9-7.8 13.5A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><circle cx="12" cy="16.2" r=".8" fill="currentColor" stroke="none"/>',
  sparkles: '<path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/><path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.1-15.1 1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2m-15.1 7.1 1.4-1.4m11.4-11.4 1.4-1.4"/>',
  cloudSun: '<path d="M12 2v2m-6.4.6 1.4 1.4M2 11h2m14.4-6.4L17 6"/><path d="M8 12a4 4 0 0 1 6.7-2.9"/><path d="M7.5 19h9.4a3.3 3.3 0 0 0 .4-6.5 4.5 4.5 0 0 0-8.7-1A3.4 3.4 0 0 0 7.5 19Z"/>',
  cloud: '<path d="M6.5 18h10.4a3.6 3.6 0 0 0 .5-7.2 5 5 0 0 0-9.7-1.2A3.8 3.8 0 0 0 6.5 18Z"/>',
  cloudRain: '<path d="M6.5 15h10.4a3.6 3.6 0 0 0 .5-7.2 5 5 0 0 0-9.7-1.2A3.8 3.8 0 0 0 6.5 15Z"/><path d="m8 18-1 3m5-3-1 3m5-3-1 3"/>',
  cloudLightning: '<path d="M6.5 15h10.4a3.6 3.6 0 0 0 .5-7.2 5 5 0 0 0-9.7-1.2A3.8 3.8 0 0 0 6.5 15Z"/><path d="m13 14-2.5 4h3l-1.5 3.5"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  bookmark: '<path d="M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17l-6-3.8L6 21V4Z"/>',
  bookmarkFill: '<path d="M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17l-6-3.8L6 21V4Z" fill="currentColor"/>',
  share: '<circle cx="18" cy="5" r="2.8"/><circle cx="6" cy="12" r="2.8"/><circle cx="18" cy="19" r="2.8"/><path d="m8.6 10.7 6.8-4.4M8.6 13.3l6.8 4.4"/>',
  swap: '<path d="M7 16V4m0 0L3 8m4-4 4 4"/><path d="M17 8v12m0 0 4-4m-4 4-4-4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  bellRing: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/><path d="M22 8c0-2.3-.8-4.3-2-6"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  coins: '<circle cx="9" cy="9" r="5.5"/><path d="M14.8 8.4a5.5 5.5 0 1 1-6.4 6.4"/>',
  candlestick: '<path d="M8 4v3m0 7v6"/><rect x="5.5" y="7" width="5" height="7" rx="1"/><path d="M16 5v4m0 6v5"/><rect x="13.5" y="9" width="5" height="6" rx="1"/>',
};

function svgIcon(name, size = "", title = "") {
  const path = SVG_PATHS[name] || "";
  const cls = size ? "ico " + size : "ico";
  const t = title ? ' title="' + esc(title) + '"' : "";
  return '<svg class="' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + t + ">" + path + "</svg>";
}

/* ---------------- Small Utils ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const numID = (v, min, max) =>
  Number(v).toLocaleString("en-US", {
    minimumFractionDigits: min,
    maximumFractionDigits: max == null ? min : max,
  });

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const dash = (v, fallback = "–") =>
  v == null || v === "" || Number.isNaN(v) ? fallback : v;

function fmtUsd(v) {
  if (v == null || Number.isNaN(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e12) return "$" + numID(v / 1e12, 2, 2) + "T";
  if (a >= 1e9) return "$" + numID(v / 1e9, 2, 2) + "B";
  if (a >= 1e6) return "$" + numID(v / 1e6, 2, 2) + "M";
  if (a >= 10e3) return "$" + numID(v / 1e3, 1, 1) + "K";
  if (a >= 1000) return "$" + numID(Math.round(v), 0, 0);
  return "$" + numID(v, 2, 2);
}

function fmtCompact(v) {
  if (v == null || Number.isNaN(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e12) return numID(v / 1e12, 2, 2) + "T";
  if (a >= 1e9) return numID(v / 1e9, 2, 2) + "B";
  if (a >= 1e6) return numID(v / 1e6, 2, 2) + "M";
  if (a >= 10e3) return numID(v / 1e3, 1, 1) + "K";
  return numID(Math.round(v), 0, 0);
}

function fmtSignedUsd(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return dash(v ?? null);
  return (n > 0 ? "+" : "-") + fmtUsd(Math.abs(n));
}

function fmtPrice(v) {
  if (v == null || Number.isNaN(v)) return "–";
  const a = Math.abs(v);
  const d = a >= 100 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6;
  return "$" + numID(v, d, d);
}

function fmtBalance(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return numID(v / 1e9, 2, 2) + "B";
  if (a >= 1e6) return numID(v / 1e6, 2, 2) + "M";
  if (a >= 1e3) return numID(Math.round(v), 0, 0);
  return numID(v, 0, 3);
}

/** Compact age string paired with clock SVG — never prints "age" word. */
function fmtAgeShort(hours) {
  const h = Number(hours);
  if (hours == null || !Number.isFinite(h)) return "–";
  if (h < 1) return "<1h";
  if (h < 24) return Math.round(h) + "h";
  const d = Math.floor(h / 24);
  const rem = Math.round(h % 24);
  return rem > 0 ? d + "d " + rem + "h" : d + "d";
}

function chip(v) {
  if (v == null || Number.isNaN(v)) {
    return '<span class="chip flat">' + svgIcon("minus", "sm") + " –</span>";
  }
  const n = numID(Math.abs(v), 1, 1);
  if (v > 0.05) return '<span class="chip up">' + svgIcon("arrowUp", "sm") + "+" + n + "%</span>";
  if (v < -0.05) return '<span class="chip down">' + svgIcon("arrowDown", "sm") + "-" + n + "%</span>";
  return '<span class="chip flat">' + svgIcon("minus", "sm") + "0.0%</span>";
}

function chipText(v) {
  if (v == null || Number.isNaN(v)) return "–";
  const n = numID(Math.abs(v), 1, 1);
  if (v > 0.05) return "+" + n + "%";
  if (v < -0.05) return "-" + n + "%";
  return "0.0%";
}

function relTime(iso) {
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return "";
  const s = Math.max(0, Math.round((Date.now() - d) / 1000));
  if (s < 30) return "just now";
  if (s < 3600) return Math.round(s / 60) + "m ago";
  if (s < 86400) return Math.round(s / 3600) + "h ago";
  return Math.round(s / 86400) + "d ago";
}

function shortAddr(addr) {
  if (!addr) return "";
  return addr.length > 12 ? addr.slice(0, 4) + "…" + addr.slice(-4) : addr;
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function copyText(text, okMsg = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMsg);
  } catch {
    toast("Copy failed — select manually.");
  }
}

const DEFAULT_FAVICON_HREF = "/icon.svg?v=3";
const DEFAULT_TOUCH_ICON_HREF = "/icon-512.png?v=3";

function ensureBrowserFaviconMonochrome() {
  const fav = document.getElementById("app-favicon");
  if (fav) {
    fav.setAttribute("type", "image/svg+xml");
    if (fav.getAttribute("href") !== DEFAULT_FAVICON_HREF) {
      fav.setAttribute("href", DEFAULT_FAVICON_HREF);
    }
  }
}

function setShareTouchIcon(iconUrl) {
  const touch = document.getElementById("app-touch-icon");
  if (touch) {
    touch.setAttribute("href", iconUrl || DEFAULT_TOUCH_ICON_HREF);
  }
}

async function shareUniversal({ title, text, url, copyValue, okMsg }) {
  const fallbackVal = copyValue || url;
  const msg = okMsg || "Link copied — paste anywhere to share";
  if (navigator.share && url) {
    try {
      const payload = { title: title || "CoinCast", text: text || "", url };
      if (!navigator.canShare || navigator.canShare(payload)) {
        await navigator.share(payload);
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  await copyText(fallbackVal, msg);
}

/* Coin fallback disc */
const COIN_GRADIENTS = [
  ["#0284c7", "#38bdf8"],
  ["#0d9488", "#2dd4bf"],
  ["#4f46e5", "#818cf8"],
  ["#7c3aed", "#c084fc"],
  ["#ea580c", "#fb923c"],
  ["#db2777", "#f472b6"],
];

function coinIcon(sym, cls) {
  let h = 0;
  for (const c of String(sym)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const g = COIN_GRADIENTS[h % COIN_GRADIENTS.length];
  const style = "background:linear-gradient(135deg," + g[0] + "," + g[1] + ");";
  return '<span class="coin ' + (cls || "") + '" style="' + style + '">' +
    esc(String(sym).slice(0, 2).toUpperCase()) + "</span>";
}

function avatarHtml(imgUrl, sym, extraCls = "") {
  const safeSym = esc(sym || "?").replace(/'/g, "\\'");
  if (imgUrl) {
    return '<span class="coin photo ' + extraCls + '"><img src="' + esc(imgUrl) +
      '" alt="" loading="lazy" onerror="this.parentNode.outerHTML=coinIcon(\'' + safeSym + "','" + extraCls + "')\"></span>";
  }
  return coinIcon(sym || "?", extraCls);
}

function skeletonCards(n) {
  let s = "";
  for (let i = 0; i < n; i++) s += '<div class="card is-loading span-6"></div>';
  return s;
}

function placeholderIfEmpty(root, n) {
  if (!root.querySelector(".card:not(.is-loading)")) root.innerHTML = skeletonCards(n);
}

function emptyStateHtml(iconName, tone, message) {
  return '<div class="empty">' +
    '<span class="empty-ico ' + tone + '">' + svgIcon(iconName, "lg") + "</span>" +
    "<span>" + esc(message) + "</span>" +
    "</div>";
}

function viewErrorHtml(message) {
  return '<div class="card span-12">' + emptyStateHtml("alertTriangle", "warn", message) + "</div>";
}

// Official CoinGecko Fear & Greed Index thresholds:
// 0–30 Extreme Fear | 31–45 Fear | 46–55 Neutral | 56–70 Greed | 71–100 Extreme Greed
function greedLabelFromScore(score) {
  const s = Number(score);
  if (Number.isNaN(s)) return "–";
  if (s <= 30) return "Extreme Fear";
  if (s <= 45) return "Fear";
  if (s <= 55) return "Neutral";
  if (s <= 70) return "Greed";
  return "Extreme Greed";
}

/* ---------------- Data Layer ---------------- */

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
const SPLASH_BOOT_TS = typeof performance !== "undefined" ? performance.now() : Date.now();
const SPLASH_MIN_MS = 280;
const SPLASH_STATUS_BY_EP = {
  greed: "Market Weather synced…",
  volume: "Solana volume synced…",
  gems: "Scanning fresh Solana pools…",
  nfts: "Loading NFT momentum…",
  trends: "Reading OHLC trend signals…",
  globalMarket: "Global market synced…",
};
let splashDismissed = false;

function setSplashStatus(text) {
  if (splashDismissed || !text) return;
  const el = document.getElementById("splash-status");
  if (el) el.textContent = text;
}

function dismissSplash() {
  if (splashDismissed) return;
  splashDismissed = true;
  const el = document.getElementById("app-splash");
  if (!el) return;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const wait = Math.max(0, SPLASH_MIN_MS - (now - SPLASH_BOOT_TS));
  setTimeout(() => {
    el.classList.add("is-done");
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 400);
  }, wait);
}

async function ep(name, path, timeoutMs) {
  const hit = epCache[name];
  const fresh = hit && Date.now() - hit.ts < REFRESH_MS && !hit.force;
  if (fresh) return hit.data;
  const live = await fetchApi(path, timeoutMs);
  if (live != null) {
    const isUpstreamStale = Boolean(live.meta && live.meta.stale);
    epCache[name] = {
      data: live,
      ts: isUpstreamStale && hit ? hit.ts : Date.now(),
      force: false,
      source: isUpstreamStale ? "stale" : "live",
    };
    if (!splashDismissed && SPLASH_STATUS_BY_EP[name]) {
      setSplashStatus(SPLASH_STATUS_BY_EP[name]);
    }
    updateIsland();
    return live;
  }
  if (hit && hit.data != null) {
    hit.force = false;
    hit.source = "stale";
    updateIsland();
    return hit.data;
  }
  updateIsland();
  return null;
}

/* ---------------- Status Notch ---------------- */

function updateIsland() {
  const dot = $("#live-dot");
  const label = $("#live-label");
  if (!dot || !label) return;
  if (inflight > 0) {
    const ROOTS = { home: "#home-root", market: "#market-root", portfolio: "#portfolio-root", alert: "#alert-root" };
    const root = document.querySelector(ROOTS[state.tab] || "#home-root");
    const viewHasData = !!root && !!root.querySelector(".card:not(.is-loading)");
    dot.className = "dot connecting";
    label.textContent = viewHasData ? "Syncing…" : "Initializing…";
    return;
  }
  const cacheVals = Object.values(epCache);
  const hasAnyData =
    cacheVals.some((c) => c.source === "live" || c.source === "stale") ||
    (state.wallet && (pfSrc === "live" || pfSrc === "stale"));
  if (!hasAnyData) {
    dot.className = "dot err";
    label.textContent = "Offline";
    return;
  }
  const hasStale =
    (state.tab === "portfolio" && state.wallet && pfSrc === "stale") ||
    cacheVals.some((c) => c.source === "stale");
  if (hasStale) {
    dot.className = "dot connecting";
    label.textContent = "Stale";
    return;
  }
  dot.className = "dot live";
  label.textContent = "Live";
}

/* ---------------- Shared Row Renderers ---------------- */

function rowCardHtml({ cls = "tap", attr = "", title = "", avatar, titleHtml, subHtml, numHtml, watchHtml = "" }) {
  return '<div class="row' + (cls ? " " + cls : "") + '"' + attr + (title ? ' title="' + esc(title) + '"' : "") + ">" +
    avatar +
    '<div class="row-main">' +
      '<div class="row-top">' +
        titleHtml +
        watchHtml +
      "</div>" +
      '<div class="row-sub">' +
        '<div class="row-info">' + subHtml + "</div>" +
        '<div class="num">' + numHtml + "</div>" +
      "</div>" +
    "</div>" +
  "</div>";
}

function metaLineHtml(parts, badgeHtml = "") {
  const clean = parts.filter(Boolean).map((p) => '<span class="mpart">' + p + "</span>");
  if (!clean.length && !badgeHtml) return "";
  return '<div class="meta-line">' +
    clean.join('<span class="msep">&middot;</span>') +
    (badgeHtml ? (clean.length ? '<span class="msep">&middot;</span>' : "") + badgeHtml : "") +
  "</div>";
}

const STABLE_SYMS = new Set(["USDT", "USDC", "USDS", "USD1", "DAI", "FDUSD", "PYUSD", "USDE", "EURC", "USDG"]);

function numInlineHtml(primaryStr, pctVal) {
  return '<div class="num-inline">' +
    (pctVal !== undefined && pctVal !== null ? chip(pctVal) : "") +
    (primaryStr ? '<span class="num-price">' + primaryStr + "</span>" : "") +
  "</div>";
}

function shortDex(dex) {
  if (!dex) return "Solana Pool";
  return String(dex).replace(/\s*\([^)]*\)\s*$/, "").trim() || String(dex);
}

function gemRow(g) {
  const sym = dash(g.base_symbol || g.symbol, "–");
  const nm = esc(dash(g.base_name || g.name, "–"));
  const age = g.age_hours != null ? g.age_hours : g.pool_age_hours;
  const addr = g.base_token_address || g.token_address;
  const dexName = esc(shortDex(g.dex));
  const leftParts = [
    '<span>' + dexName + "</span>",
    age != null ? '<span>' + fmtAgeShort(age) + "</span>" : "",
  ];
  const warnBadge = g.thin_liquidity
    ? '<span class="mpill warn" title="Pool liquidity is thin relative to 24h volume">' + svgIcon("droplet", "sm") + "Thin liq</span>"
    : "";

  return rowCardHtml({
    attr: ' data-gem-addr="' + esc(addr || "") + '"',
    title: "Inspect token details & safety",
    avatar: avatarHtml(g.image, sym),
    titleHtml: '<div class="t1">' + nm + '<span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml(leftParts, warnBadge),
    numHtml: numInlineHtml(fmtPrice(g.price_usd), g.change_24h_pct),
    watchHtml: rowWatchBtn(addr, g.base_symbol || g.symbol, g.base_name || g.name, g.image),
  });
}

function nftRow(c) {
  const supply = c.items != null ? c.items : c.total_supply;
  const leftParts = [
    supply != null ? '<span>' + fmtCompact(supply) + " items</span>" : "<span>Solana NFT</span>",
  ];
  const primaryUsd = c.floor_price_usd != null ? fmtUsd(c.floor_price_usd) : fmtUsd(c.market_cap_usd);

  return rowCardHtml({
    attr: ' data-nft-id="' + esc(c.id || "") + '"',
    title: "Inspect collection",
    avatar: avatarHtml(c.image, dash(c.name, "?"), "nft"),
    titleHtml: '<div class="t1">' + esc(dash(c.name, "–")) + "</div>",
    subHtml: metaLineHtml(leftParts),
    numHtml: numInlineHtml(primaryUsd, c.volume_change_24h_pct),
    watchHtml: rowWatchBtn({
      kind: "nft",
      id: c.id,
      name: c.name,
      symbol: c.symbol || c.name,
      logo: c.image,
      floor_price_usd: c.floor_price_usd,
      volume_24h_usd: c.volume_24h_usd,
      volume_change_24h_pct: c.volume_change_24h_pct,
      market_cap_usd: c.market_cap_usd,
    }),
  });
}

function volumeRow(t, maxVol) {
  const sym = dash(t.symbol, "–");
  const addr = t.token_address || "";
  const w = Math.max(4, Math.round((t.volume_24h_usd / maxVol) * 100));
  const kindLabel = STABLE_SYMS.has(String(sym).toUpperCase()) ? "Stablecoin" : "Solana Ecosystem";
  const clickAttr = addr
    ? ' data-gem-addr="' + esc(addr) + '"'
    : (t.id ? ' data-vol-coin="' + esc(t.id) + '"' : "");
  return rowCardHtml({
    cls: clickAttr ? "tap" : "",
    attr: clickAttr,
    title: "Inspect token details & safety",
    avatar: avatarHtml(t.image, sym),
    titleHtml: '<div class="t1">' + esc(dash(t.name, "–")) + '<span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml(["<span>" + kindLabel + "</span>"]) + '<div class="vbar"><i data-w="' + w + '"></i></div>',
    numHtml: numInlineHtml(fmtPrice(t.price_usd), t.change_24h_pct),
    watchHtml: addr ? rowWatchBtn(addr, t.symbol, t.name, t.image) : "",
  });
}

function safetyBadgeList(safe) {
  if (!safe) return [];
  const out = [];
  if (safe.flags && safe.flags.includes("honeypot")) {
    out.push('<span class="flag f-bad">' + svgIcon("flame", "sm") + "Honeypot</span>");
  }
  if (safe.flags && safe.flags.includes("mint_authority")) {
    out.push('<span class="flag f-warn">' + svgIcon("key", "sm") + "Mint On</span>");
  }
  if (safe.flags && safe.flags.includes("freeze_authority")) {
    out.push('<span class="flag f-warn">' + svgIcon("lock", "sm") + "Freeze On</span>");
  }
  if (safe.gt_score != null && safe.gt_score < 40) {
    out.push('<span class="flag f-warn">' + svgIcon("shieldAlert", "sm") + "GT " + Math.round(safe.gt_score) + "</span>");
  }
  return out;
}

const NATIVE_SOL_ADDR = "11111111111111111111111111111111";
const WRAPPED_SOL_ADDR = "So11111111111111111111111111111111111111112";
const SOLANA_LOGO_FALLBACK = "https://coin-images.coingecko.com/coins/images/4128/large/solana.png";

function holdingRow(h, ctx) {
  const sym = dash(h.token || h.symbol, "–");
  const addr = h.token_address || h.address || "";
  const isSolMint = addr === NATIVE_SOL_ADDR || addr === WRAPPED_SOL_ADDR || h.token_type === "native";
  const img = (ctx && ctx.imgByAddr && ctx.imgByAddr[addr]) ||
    h.image ||
    (isSolMint
      ? ((ctx && ctx.imgByAddr && (ctx.imgByAddr[WRAPPED_SOL_ADDR] || ctx.imgByAddr[NATIVE_SOL_ADDR])) || SOLANA_LOGO_FALLBACK)
      : null);
  const badges = [];
  const safe = ctx && ctx.safetyByAddr && ctx.safetyByAddr[addr];
  badges.push(...safetyBadgeList(safe));
  const rwa = ctx && ctx.rwaByAddr && ctx.rwaByAddr[addr];
  if (rwa) {
    badges.push('<span class="flag f-rwa">' + svgIcon("layers", "sm") + "RWA · " + esc(dash(rwa.issuer, rwa.symbol)) + "</span>");
  }
  const badgeLine = badges.length ? '<div class="flags">' + badges.join("") + "</div>" : "";
  const pnl = ctx && ctx.pnlByAddr && ctx.pnlByAddr[addr];
  const pnlLine = pnl && pnl.total_pnl_usd != null
    ? '<div class="t3 pnl ' + (pnl.total_pnl_usd >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_pnl_usd) + "</div>"
    : "";

  const balPart = h.balance != null
    ? '<span>' + fmtBalance(h.balance) + " " + esc(sym) + "</span>"
    : (h.token_type === "native" ? "<span>Native Solana</span>" : '<span>SPL Token</span>');

  return rowCardHtml({
    attr: ' data-gem-addr="' + esc(addr) + '"',
    title: "Inspect token details & safety",
    avatar: avatarHtml(img, sym),
    titleHtml: '<div class="t1">' + esc(dash(h.name, "–")) + '<span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml([balPart]) + badgeLine,
    numHtml: numInlineHtml(fmtUsd(h.value_usd), h.change_24h_pct) + pnlLine,
    watchHtml: rowWatchBtn(addr, h.token || h.symbol, h.name, img),
  });
}

function animateBars(root) {
  requestAnimationFrame(() => {
    $$(".vbar i[data-w]", root).forEach((el) => {
      el.style.width = el.getAttribute("data-w") + "%";
    });
  });
}

/* ---------------- HOME (Forecast & Radar) ---------------- */

const SIG_RANK = { strong: 3, medium: 2, weak: 1 };
const SIG_TAG = {
  momentum: ['<span class="tag">' + svgIcon("activity", "sm") + "Busy</span>", ""],
  volume: ['<span class="tag t-vol">' + svgIcon("flame", "sm") + "Spiking</span>", "t-vol"],
  new: ['<span class="tag t-new">' + svgIcon("sparkles", "sm") + "New</span>", "t-new"],
};

const WEATHER_STATES = {
  heatwave: {
    word: "Blazing sun",
    icon: "sun",
    range: "71–100",
    copy: "Euphoria is running hot across the market. Momentum is strong, but watch for overheated pullbacks.",
  },
  clear: {
    word: "Clear skies",
    icon: "cloudSun",
    range: "56–70",
    copy: "Risk appetite is healthy and buyers are active. Conditions can flip fast — stick to your risk plan.",
  },
  cloudy: {
    word: "Partly cloudy",
    icon: "cloud",
    range: "46–55",
    copy: "Sentiment sits in neutral territory — market participants are waiting for clearer direction.",
  },
  drizzle: {
    word: "Light rain",
    icon: "cloudRain",
    range: "31–45",
    copy: "Caution is weighing on the market. Traders are selective — verify pool liquidity before entering.",
  },
  storm: {
    word: "Stormy weather",
    icon: "cloudLightning",
    range: "0–30",
    copy: "Extreme fear is dominating the tape. Expect sharp swings and check token safety before acting.",
  },
};

function weatherKey(score, sentiment = "") {
  const norm = String(sentiment || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (norm === "extreme_greed") return "heatwave";
  if (norm === "greed") return "clear";
  if (norm === "neutral") return "cloudy";
  if (norm === "fear") return "drizzle";
  if (norm === "extreme_fear") return "storm";

  const s = Number(score);
  if (!Number.isFinite(s)) return "cloudy";
  if (s >= 71) return "heatwave";
  if (s >= 56) return "clear";
  if (s >= 46) return "cloudy";
  if (s >= 31) return "drizzle";
  return "storm";
}

function rainDropsHtml(count) {
  let seed = 20261203;
  function rnd() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let out = "";
  for (let i = 0; i < count; i += 1) {
    const near = i % 5 === 0;
    const x = (2 + rnd() * 96).toFixed(2);
    const delay = (-rnd() * 2.6).toFixed(2);
    const dur = near ? (0.42 + rnd() * 0.34).toFixed(2) : (0.62 + rnd() * 0.52).toFixed(2);
    const len = near ? (16 + rnd() * 14).toFixed(1) : (8 + rnd() * 11).toFixed(1);
    const width = near ? (1.5 + rnd() * 0.8).toFixed(2) : (0.7 + rnd() * 0.5).toFixed(2);
    const op = near ? (0.5 + rnd() * 0.32).toFixed(2) : (0.2 + rnd() * 0.26).toFixed(2);
    const drift = (-4 + rnd() * 12).toFixed(1);
    const fall = (300 + rnd() * 80).toFixed(0);
    out +=
      '<i style="--x:' + x + "%;--d:" + delay + "s;--t:" + dur + "s;--h:" + len +
      "px;--w:" + width + "px;--o:" + op + ";--dr:" + drift + "px;--f:" + fall + 'px"></i>';
  }
  return out;
}

let selectedWeatherDate = null;

function formatSentimentTitle(sentiment, fallbackScore) {
  const clean = String(sentiment || "").trim().replace(/[\s_-]+/g, " ");
  if (!clean) return greedLabelFromScore(fallbackScore);
  return clean.replace(/\b\w/g, (c) => c.toUpperCase());
}

function weatherHistoryStrip(days, activeIdx, todayUtcStr) {
  if (!Array.isArray(days) || !days.length) return "";
  const items = days.map((pt, idx) => {
    const dt = new Date(pt.date + "T00:00:00Z");
    const isToday = pt.date === todayUtcStr;
    const isSelected = idx === activeIdx;
    const weekday = Number.isNaN(dt.getTime())
      ? pt.date.slice(-2)
      : dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    const dayName = isToday ? "Today" : weekday;
    const fullDate = Number.isNaN(dt.getTime())
      ? pt.date
      : dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    const sentLabel = formatSentimentTitle(pt.sentiment, pt.value);
    const k = weatherKey(pt.value, pt.sentiment);
    const ico = (WEATHER_STATES[k] && WEATHER_STATES[k].icon) || "cloud";
    const cls = "w-day" + (isSelected ? " is-selected" : "") + (isToday ? " is-today" : "");
    return '<button type="button" class="' + cls + '" data-weather-date="' + esc(pt.date) + '" aria-pressed="' + (isSelected ? "true" : "false") + '" title="' + esc("Click to view " + fullDate + ": " + Math.round(pt.value) + "° (" + sentLabel + ")") + '">' +
      '<span class="w-day-lbl">' + esc(dayName) + "</span>" +
      svgIcon(ico, "sm") +
      '<span class="w-day-n">' + Math.round(pt.value) + "&deg;</span>" +
    "</button>";
  }).join("");
  return '<div class="weather-week" role="group" aria-label="Select a day to inspect market sentiment">' + items + "</div>";
}

function weatherSkyArtHtml(key) {
  const palettes = {
    storm:    { rim: "#e2e8f0", mid: "#64748b", belly: "#1e293b", bTop: "#94a3b8", bBot: "#334155", sunOp: 0, flash: true },
    drizzle:  { rim: "#f1f5f9", mid: "#94a3b8", belly: "#334155", bTop: "#cbd5e1", bBot: "#475569", sunOp: 0, flash: false },
    cloudy:   { rim: "#ffffff", mid: "#e2e8f0", belly: "#94a3b8", bTop: "#f8fafc", bBot: "#cbd5e1", sunOp: 0.45, flash: false },
    clear:    { rim: "#ffffff", mid: "#f0f9ff", belly: "#bae6fd", bTop: "#ffffff", bBot: "#e0f2fe", sunOp: 0.95, flash: false },
    heatwave: { rim: "#ffffff", mid: "#fef9c3", belly: "#7dd3fc", bTop: "#ffffff", bBot: "#fef08a", sunOp: 1, flash: false },
  };
  const p = palettes[key] || palettes.cloudy;
  const frontCloudPath = "M348 104c0-18.8 15.2-34 34-34 4.8 0 9.4 1 13.5 2.8C403.8 52.4 423.8 38 447.2 38c28.4 0 51.6 21.8 53.8 49.6 3.1-.7 6.3-1.1 9.6-1.1 19.6 0 35.4 15.8 35.4 35.3 0 19.5-15.8 35.2-35.4 35.2H378c-16.6 0-30-13.4-30-30 0-9.1 4-17.2 10.3-22.7-.2-.3-.3-.6-.3-.3Z";
  return (
    '<svg class="sky-art" viewBox="0 0 560 280" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">' +
      '<defs>' +
        '<radialGradient id="sky-sun-glow" cx="50%" cy="50%" r="50%">' +
          '<stop offset="0%" stop-color="#fffbeb" stop-opacity="1"/>' +
          '<stop offset="32%" stop-color="#fde047" stop-opacity="0.92"/>' +
          '<stop offset="68%" stop-color="#fbbf24" stop-opacity="0.28"/>' +
          '<stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<radialGradient id="sky-lightning" cx="50%" cy="50%" r="50%">' +
          '<stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.72"/>' +
          '<stop offset="45%" stop-color="#7dd3fc" stop-opacity="0.22"/>' +
          '<stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<linearGradient id="cloud-3d-front" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="' + p.rim + '"/>' +
          '<stop offset="54%" stop-color="' + p.mid + '"/>' +
          '<stop offset="100%" stop-color="' + p.belly + '"/>' +
        '</linearGradient>' +
        '<linearGradient id="cloud-3d-back" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="' + p.bTop + '" stop-opacity="0.72"/>' +
          '<stop offset="100%" stop-color="' + p.bBot + '" stop-opacity="0.38"/>' +
        '</linearGradient>' +
        '<clipPath id="cloud-clip-front"><path d="' + frontCloudPath + '"/></clipPath>' +
        '<filter id="cloud-soft-glow" x="-30%" y="-30%" width="160%" height="160%">' +
          '<feGaussianBlur stdDeviation="11"/>' +
        '</filter>' +
        '<filter id="cloud-vol-shadow" x="-18%" y="-18%" width="136%" height="145%">' +
          '<feDropShadow dx="0" dy="12" stdDeviation="10" flood-color="#020617" flood-opacity="0.22"/>' +
        '</filter>' +
      '</defs>' +
      '<g class="sky-isobars" fill="none" stroke="currentColor">' +
        '<circle cx="468" cy="68" r="88" stroke-opacity="0.08" stroke-width="1"/>' +
        '<circle cx="468" cy="68" r="142" stroke-opacity="0.06" stroke-width="1" stroke-dasharray="3 5"/>' +
        '<circle cx="468" cy="68" r="204" stroke-opacity="0.045" stroke-width="1"/>' +
      '</g>' +
      (p.sunOp > 0
        ? '<g style="opacity:' + p.sunOp + '">' +
            '<circle cx="468" cy="68" r="76" fill="url(#sky-sun-glow)"/>' +
            '<circle cx="468" cy="68" r="26" fill="#fef9c3"/>' +
          '</g>'
        : "") +
      (p.flash
        ? '<ellipse class="sky-flash" cx="436" cy="82" rx="95" ry="56" fill="url(#sky-lightning)"/>'
        : "") +
      '<g class="sky-cloud-back">' +
        '<path d="M252 114c0-14 11.5-25.5 25.6-25.5 3 0 5.8.5 8.5 1.5 5.4-13.2 18.4-22.5 33.6-22.5 18.8 0 34.3 14.3 36.1 32.6 2-.5 4.2-.8 6.4-.8 13.2 0 23.8 10.6 23.8 23.7 0 13.1-10.6 23.7-23.8 23.7H274c-12.2 0-22-9.8-22-22.7Z" fill="url(#cloud-3d-back)"/>' +
      '</g>' +
      '<g class="sky-cloud-front" filter="url(#cloud-vol-shadow)">' +
        '<path d="' + frontCloudPath + '" fill="url(#cloud-3d-front)"/>' +
        '<g clip-path="url(#cloud-clip-front)" filter="url(#cloud-soft-glow)">' +
          '<ellipse cx="442" cy="62" rx="44" ry="26" fill="#ffffff" fill-opacity="0.62"/>' +
          '<ellipse cx="384" cy="84" rx="28" ry="18" fill="#ffffff" fill-opacity="0.48"/>' +
          '<ellipse cx="508" cy="102" rx="26" ry="16" fill="#ffffff" fill-opacity="0.42"/>' +
          '<ellipse cx="446" cy="152" rx="85" ry="20" fill="#020617" fill-opacity="0.24"/>' +
        '</g>' +
        '<path d="M359 94c5.4-13.8 18.8-23.5 34.5-23.5 4.2 0 8.2.7 11.9 2.1 7.8-18.8 26.4-32 48.1-32 25.4 0 46.6 18.2 50.8 42.3" fill="none" stroke="#ffffff" stroke-opacity="0.48" stroke-width="1.3" stroke-linecap="round"/>' +
      '</g>' +
    "</svg>"
  );
}

function weatherBarometerHtml(score) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 50));
  return (
    '<div class="barometer" aria-hidden="true">' +
      '<div class="baro-track">' +
        '<i class="baro-thumb" style="left:' + clamped.toFixed(1) + '%"></i>' +
      "</div>" +
      '<div class="baro-scale">' +
        '<span>0 Extreme Fear</span>' +
        '<span>50 Neutral</span>' +
        '<span>100 Extreme Greed</span>' +
      "</div>" +
    "</div>"
  );
}

function weatherHeroHtml(d) {
  const days = Array.isArray(d.history) ? d.history.slice(-7) : [];
  const todayUtcStr = new Date().toISOString().slice(0, 10);
  let activeIdx = days.length ? days.length - 1 : -1;
  if (selectedWeatherDate && days.length) {
    const found = days.findIndex((p) => p.date === selectedWeatherDate);
    if (found >= 0) activeIdx = found;
    else selectedWeatherDate = null;
  }

  const activePt = activeIdx >= 0 ? days[activeIdx] : null;
  const prevPt = activeIdx > 0 ? days[activeIdx - 1] : null;
  const isViewingToday = !activePt || activePt.date === todayUtcStr || activeIdx === days.length - 1;

  const score = Number(activePt ? activePt.value : d.score);
  const hasScore = Number.isFinite(score);
  const rawSent = activePt ? activePt.sentiment : d.sentiment;
  const key = weatherKey(score, rawSent);
  const stateInfo = WEATHER_STATES[key];
  const labelText = hasScore
    ? ((!activePt && d.label != null && String(d.label).trim()) ? String(d.label).trim() : formatSentimentTitle(rawSent, score))
    : "No reading";

  const sent = String(rawSent || "").toLowerCase().replace(/\s+/g, "_");
  let sentimentCls = "sent-neutral";
  if (/extreme_fear/.test(sent)) sentimentCls = "sent-extreme-fear";
  else if (/fear/.test(sent)) sentimentCls = "sent-fear";
  else if (/extreme_greed/.test(sent)) sentimentCls = "sent-extreme-greed";
  else if (/greed/.test(sent)) sentimentCls = "sent-greed";

  let dateBadge = "Live";
  if (activePt && activePt.date) {
    const dt = new Date(activePt.date + "T00:00:00Z");
    if (!Number.isNaN(dt.getTime())) {
      const fmtD = dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
      dateBadge = isViewingToday ? "Today · " + dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : fmtD;
    }
  }

  let deltaHtml = "";
  let deltaSentence = "";
  if (hasScore && prevPt && Number.isFinite(Number(prevPt.value))) {
    const diff = Math.round(score) - Math.round(Number(prevPt.value));
    const prevDt = new Date(prevPt.date + "T00:00:00Z");
    const prevDay = Number.isNaN(prevDt.getTime())
      ? "prev day"
      : prevDt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    const sign = diff > 0 ? "+" : "";
    deltaHtml = '<span class="weather-delta">' + sign + diff + "&deg; vs " + esc(prevDay) + "</span>";
    if (!isViewingToday) {
      deltaSentence = (diff === 0
        ? "Unchanged from " + prevDay + " (" + Math.round(score) + "°). "
        : (diff > 0 ? "Up +" + diff : "Down " + diff) + " pts from " + prevDay + " (" + Math.round(Number(prevPt.value)) + "° → " + Math.round(score) + "°). ");
    }
  }

  const chipHtml = hasScore
    ? '<span class="sentiment-chip ' + sentimentCls + '">' + esc(labelText) + "</span>"
    : "";

  return (
    '<section id="weather-hero-card" class="card card-weather weather-' + key + ' span-7" aria-label="Crypto market weather">' +
      '<div class="weather-sky" aria-hidden="true">' +
        weatherSkyArtHtml(key) +
        '<span class="weather-rain">' + rainDropsHtml(44) + "</span>" +
      "</div>" +
      '<div class="weather-body">' +
        '<div class="weather-top">' +
          '<h2 class="weather-kicker">' + svgIcon(stateInfo.icon || "cloudSun", "sm") + "Market Weather · " + esc(dateBadge) + "</h2>" +
          (!isViewingToday
            ? '<button type="button" class="weather-back-btn" id="weather-reset-today">Today ↺</button>'
            : '<span class="weather-tap-hint">Tap any day</span>') +
        "</div>" +
        '<div class="weather-main">' +
          '<div class="weather-temp">' + (hasScore ? numID(score, 0, 0) + "&deg;" : "&ndash;") + "</div>" +
          '<div class="weather-head">' + chipHtml + '<span class="weather-state">' + esc(stateInfo.word) + "</span>" + deltaHtml + "</div>" +
        "</div>" +
        '<p class="weather-copy">' + esc(hasScore ? (deltaSentence + stateInfo.copy) : "Fear & Greed index is temporarily unavailable.") + "</p>" +
        (hasScore ? weatherBarometerHtml(score) : "") +
        weatherHistoryStrip(days, activeIdx, todayUtcStr) +
        '<p class="weather-source">0–30 Extreme Fear · 31–45 Fear · 46–55 Neutral · 56–70 Greed · 71–100 Extreme Greed</p>' +
      "</div>" +
    "</section>"
  );
}

const NFT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,119}$/;
const COIN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const watchMetaRegistry = Object.create(null);

function watchItemKey(item) {
  if (!item) return "";
  if (item.kind === "nft" && NFT_ID_RE.test(item.id || "")) return "nft:" + item.id;
  if (item.kind === "coin" && COIN_ID_RE.test(item.id || "")) return "coin:" + item.id.toLowerCase();
  return SOLANA_ADDR_RE.test(item.address || "") ? item.address : "";
}

function normalizeWatchItem(raw, sym, name, logo) {
  if (!raw) return null;
  if (typeof raw === "string") {
    if (raw.startsWith("coin:")) {
      const cid = raw.slice(5).toLowerCase();
      if (!COIN_ID_RE.test(cid)) return null;
      return { kind: "coin", id: cid, symbol: sym || cid.toUpperCase(), name: name || cid, logo: logo || null };
    }
    if (!SOLANA_ADDR_RE.test(raw)) return null;
    return {
      kind: "token",
      address: raw,
      symbol: sym && sym !== "–" ? sym : "?",
      name: name && name !== "–" ? name : sym || "Token",
      logo: logo || null,
    };
  }
  if (raw.kind === "nft") {
    if (!NFT_ID_RE.test(raw.id || "")) return null;
    return {
      kind: "nft",
      id: raw.id,
      name: raw.name && raw.name !== "–" ? raw.name : raw.symbol || "Collection",
      symbol: raw.symbol && raw.symbol !== "–" ? raw.symbol : "NFT",
      logo: raw.logo || raw.image || null,
      floor_price_usd: raw.floor_price_usd ?? null,
      volume_24h_usd: raw.volume_24h_usd ?? null,
      volume_change_24h_pct: raw.volume_change_24h_pct ?? null,
      market_cap_usd: raw.market_cap_usd ?? null,
    };
  }
  if (raw.kind === "coin") {
    const cid = String(raw.id || "").trim().toLowerCase();
    if (!COIN_ID_RE.test(cid)) return null;
    return {
      kind: "coin",
      id: cid,
      name: raw.name && raw.name !== "–" ? raw.name : raw.symbol || cid,
      symbol: raw.symbol && raw.symbol !== "–" ? String(raw.symbol).toUpperCase() : cid.toUpperCase(),
      logo: raw.logo || raw.image || null,
      rank: raw.rank ?? null,
      price_usd: raw.price_usd ?? null,
      change_24h_pct: raw.change_24h_pct ?? null,
      market_cap_usd: raw.market_cap_usd ?? null,
    };
  }
  const addr = raw.address || raw.token_address;
  if (!SOLANA_ADDR_RE.test(addr || "")) return null;
  const s = raw.symbol && raw.symbol !== "–" ? raw.symbol : "?";
  const n = raw.name && raw.name !== "–" ? raw.name : s || "Token";
  return { kind: "token", address: addr, symbol: s, name: n, logo: raw.logo || raw.image || null };
}

function getWatchlist() {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    const list = JSON.parse(raw || "[]");
    return Array.isArray(list)
      ? list.map((x) => normalizeWatchItem(x)).filter(Boolean).slice(0, 12)
      : [];
  } catch {
    return [];
  }
}

function isWatchlisted(keyOrAddr) {
  if (!keyOrAddr) return false;
  return getWatchlist().some((x) => watchItemKey(x) === keyOrAddr);
}

function registerWatchMeta(item) {
  const norm = normalizeWatchItem(item);
  const key = watchItemKey(norm);
  if (!key) return "";
  const prev = watchMetaRegistry[key] || {};
  watchMetaRegistry[key] = { ...prev, ...norm, logo: norm.logo || prev.logo || null };
  return key;
}

function rowWatchBtn(itemOrAddr, sym, name, logo) {
  const norm = normalizeWatchItem(itemOrAddr, sym, name, logo);
  const key = registerWatchMeta(norm);
  if (!key) return "";
  const saved = isWatchlisted(key);
  const label = saved ? "Remove from Watchlist" : "Save to Watchlist";
  return '<button type="button" class="watch-row-btn' + (saved ? " is-saved" : "") + '" data-watch-key="' + esc(key) + '" aria-pressed="' + (saved ? "true" : "false") + '" title="' + label + '" aria-label="' + label + '">' +
    svgIcon(saved ? "bookmarkFill" : "bookmark", "sm") +
  "</button>";
}

function syncWatchButtons(key, saved) {
  if (!key) return;
  const label = saved ? "Remove from Watchlist" : "Save to Watchlist";
  $$("[data-watch-key]").forEach((btn) => {
    if (btn.dataset.watchKey !== key) return;
    btn.classList.toggle("is-saved", saved);
    btn.setAttribute("aria-pressed", saved ? "true" : "false");
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.innerHTML = svgIcon(saved ? "bookmarkFill" : "bookmark", "sm");
  });
  const modalBtn = $("#watch-toggle");
  if (modalBtn && activeTokenData && watchItemKey(activeTokenData) === key) {
    modalBtn.classList.toggle("is-active", saved);
    modalBtn.innerHTML = svgIcon(saved ? "bookmarkFill" : "bookmark", "sm") + (saved ? "Saved" : "Save");
  }
}

function toggleWatchlistItem(item) {
  const norm = normalizeWatchItem(item);
  const key = watchItemKey(norm);
  if (!key) return false;
  const current = getWatchlist();
  const exists = current.some((x) => watchItemKey(x) === key);
  const next = exists
    ? current.filter((x) => watchItemKey(x) !== key)
    : [norm, ...current].slice(0, 12);
  try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return !exists;
}

function watchlistRowsHtml(items, liveByKey = {}) {
  if (!items.length) {
    return '<p class="fine" style="margin-top:8px">No saved tokens or NFTs yet — tap the bookmark icon on any coin or NFT collection to track it here.</p>';
  }
  return '<div class="rows">' + items.map((item) => {
    const key = watchItemKey(item);
    const live = liveByKey[key] || item;
    if (item.kind === "nft") {
      const nm = esc(dash(live.name || item.name, "–"));
      const img = live.image || live.logo || item.logo;
      const supply = live.items != null ? live.items : live.total_supply;
      const leftParts = [
        supply != null ? '<span>' + fmtCompact(supply) + " items</span>" : "<span>Solana NFT</span>",
      ];
      const primaryNftUsd = live.floor_price_usd != null
        ? fmtUsd(live.floor_price_usd)
        : (live.market_cap_usd != null ? fmtUsd(live.market_cap_usd) : "View");
      return rowCardHtml({
        attr: ' data-nft-id="' + esc(item.id) + '"',
        title: "Inspect collection",
        avatar: avatarHtml(img, dash(live.name || item.name, "?"), "nft"),
        titleHtml: '<div class="t1">' + nm + "</div>",
        subHtml: metaLineHtml(leftParts),
        numHtml: numInlineHtml(primaryNftUsd, live.volume_change_24h_pct),
        watchHtml: rowWatchBtn({ ...live, kind: "nft", id: item.id, logo: img }),
      });
    }
    if (item.kind === "coin") {
      const sym = dash(live.symbol || item.symbol, "–");
      const nm = esc(dash(live.name || item.name, "–"));
      const img = live.image || live.logo || item.logo;
      const rnk = live.rank ?? item.rank;
      const leftParts = [
        rnk != null ? '<span class="mval">#' + rnk + "</span>" : "",
        "<span>Global Market</span>",
      ];
      return rowCardHtml({
        attr: ' data-global-coin="' + esc(item.id) + '"',
        title: "Inspect global coin market overview & 7d chart",
        avatar: avatarHtml(img, sym),
        titleHtml: '<div class="t1">' + nm + '<span class="t1-sub">' + esc(sym) + "</span></div>",
        subHtml: metaLineHtml(leftParts),
        numHtml: numInlineHtml(live.price_usd != null ? fmtPrice(live.price_usd) : "View", live.change_24h_pct),
        watchHtml: rowWatchBtn({ ...live, kind: "coin", id: item.id, logo: img }),
      });
    }
    const sym = dash(live.symbol || item.symbol, "–");
    const nm = esc(dash(live.name || item.name, "–"));
    const img = live.image || item.logo;
    return rowCardHtml({
      attr: ' data-gem-addr="' + esc(item.address) + '"',
      title: "Inspect token details & safety",
      avatar: avatarHtml(img, sym),
      titleHtml: '<div class="t1">' + nm + '<span class="t1-sub">' + esc(sym) + "</span></div>",
      subHtml: metaLineHtml(['<span class="mono">' + shortAddr(item.address) + "</span>"]),
      numHtml: numInlineHtml(live.price_usd != null ? fmtPrice(live.price_usd) : "Scan", live.change_24h_pct),
      watchHtml: rowWatchBtn(item.address, live.symbol || item.symbol, live.name || item.name, img),
    });
  }).join("") + "</div>";
}

function solMonoSvgHtml() {
  return '<svg viewBox="0 0 24 24" fill="none">' +
    '<path d="M6.5 6h13l-2.3 2.5h-13L6.5 6Zm-2.3 4.8h13l2.3 2.5h-13l-2.3-2.5Zm2.3 4.7h13l-2.3 2.5h-13l2.3-2.5Z" fill="currentColor"/>' +
  "</svg>";
}

function solSvgHtml(gradId, stops = ["#9945FF", "#19FB9B", "#00D1FF"]) {
  return '<svg viewBox="0 0 24 24" fill="none">' +
    '<defs><linearGradient id="' + gradId + '" x1="0" y1="1" x2="1" y2="0">' +
      '<stop offset="0%" stop-color="' + stops[0] + '"/><stop offset="52%" stop-color="' + stops[1] + '"/><stop offset="100%" stop-color="' + stops[2] + '"/>' +
    "</linearGradient></defs>" +
    '<path d="M6.5 6h13l-2.3 2.5h-13L6.5 6Zm-2.3 4.8h13l2.3 2.5h-13l-2.3-2.5Zm2.3 4.7h13l-2.3 2.5h-13l2.3-2.5Z" fill="url(#' + gradId + ')"/>' +
  "</svg>";
}

function solMarkHtml(uid = "def") {
  return '<span class="sol-mark" aria-hidden="true">' + solSvgHtml("solg-" + uid) + "</span>";
}

function solWatermarkHtml(uid = "def") {
  return '<span class="card-wm card-wm-sol" aria-hidden="true">' + solSvgHtml("solwm-" + uid) + "</span>";
}

function cgMarkHtml() {
  return '<span class="cg-mark" aria-hidden="true"><img src="/coingecko-logo.png" alt=""></span>';
}

function cgWatermarkHtml() {
  return '<span class="card-wm card-wm-cg" aria-hidden="true"><img src="/coingecko-logo.png" alt=""></span>';
}

function panelMarkHtml(iconName) {
  return '<span class="panel-mark" aria-hidden="true">' + svgIcon(iconName) + "</span>";
}

const watchAlertBaseline = Object.create(null);

function getWatchAlertPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(WATCH_ALERTS_KEY) || "{}");
    return {
      enabled: Boolean(raw.enabled),
      thresholdPct: Number(raw.thresholdPct) > 0 ? Number(raw.thresholdPct) : 5,
    };
  } catch {
    return { enabled: false, thresholdPct: 5 };
  }
}

function setWatchAlertPrefs(prefs) {
  try { localStorage.setItem(WATCH_ALERTS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

function buildWatchlistShareData(items, liveByKey = {}) {
  const originUrl = location.origin;
  if (!items.length) {
    return {
      url: originUrl,
      title: "CoinCast Watchlist",
      text: "CoinCast — Solana Market Weather & Pre-Buy Token Safety Radar",
      copy: originUrl,
    };
  }
  const first = items[0];
  const singleUrl = items.length === 1
    ? (first.kind === "nft"
      ? originUrl + "/share/nft/" + encodeURIComponent(first.id)
      : first.kind === "coin"
        ? originUrl + "/share/coin/" + encodeURIComponent(first.id)
        : originUrl + "/blink/" + first.address)
    : originUrl;
  const lines = items.slice(0, 8).map((item) => {
    const key = watchItemKey(item);
    const live = liveByKey[key] || item;
    if (item.kind === "nft") {
      const floor = live.floor_price_usd != null ? "Floor " + fmtUsd(live.floor_price_usd) : "NFT";
      return "• " + (live.name || item.name) + ": " + floor;
    }
    const pr = live.price_usd != null ? fmtPrice(live.price_usd) : "";
    const chg = live.change_24h_pct != null ? " (" + chipText(live.change_24h_pct) + ")" : "";
    return "• " + (live.symbol || item.symbol) + (pr ? ": " + pr : "") + chg;
  });
  const text = "CoinCast Watchlist:\n" + lines.join("\n");
  return {
    url: singleUrl,
    title: "CoinCast Watchlist (" + items.length + ")",
    text,
    copy: text + "\n" + singleUrl,
  };
}

function evaluateWatchAlerts(items, liveByKey) {
  const prefs = getWatchAlertPrefs();
  for (const item of items) {
    if (item.kind === "nft") continue;
    const alertKey = item.kind === "coin" ? "coin:" + item.id : item.address;
    const live = liveByKey[alertKey];
    if (!live || live.price_usd == null) continue;
    const prev = watchAlertBaseline[alertKey];
    if (!prev) {
      watchAlertBaseline[alertKey] = { price: live.price_usd, liq: live.reserve_in_usd };
      continue;
    }
    if (!prefs.enabled) {
      watchAlertBaseline[alertKey] = { price: live.price_usd, liq: live.reserve_in_usd };
      continue;
    }
    const pctMove = prev.price > 0 ? ((live.price_usd - prev.price) / prev.price) * 100 : 0;
    const liqDrop = prev.liq > 0 && live.reserve_in_usd != null
      ? ((live.reserve_in_usd - prev.liq) / prev.liq) * 100
      : 0;
    let alertMsg = null;
    if (Math.abs(pctMove) >= prefs.thresholdPct) {
      alertMsg = (live.symbol || item.symbol) + " moved " + (pctMove >= 0 ? "+" : "") + pctMove.toFixed(1) + "% (" + fmtPrice(live.price_usd) + ")";
    } else if (liqDrop <= -20) {
      alertMsg = (live.symbol || item.symbol) + " pool liquidity dropped " + liqDrop.toFixed(1) + "% (" + fmtUsd(live.reserve_in_usd) + ")";
    }
    if (alertMsg) {
      watchAlertBaseline[alertKey] = { price: live.price_usd, liq: live.reserve_in_usd };
      toast("Alert: " + alertMsg);
      if ("Notification" in window && Notification.permission === "granted") {
        const notifIcon = item.kind === "coin" && item.id
          ? "/share/icon/coin/" + encodeURIComponent(item.id) + ".png"
          : (item.address ? "/share/icon/token/" + encodeURIComponent(item.address) + ".png" : "/icon-512.png");
        try { new Notification("CoinCast Watchlist Alert", { body: alertMsg, icon: notifIcon }); } catch { /* ignore */ }
      }
    }
  }
}

function watchToolsHtml(items, liveByKey = {}) {
  const prefs = getWatchAlertPrefs();
  const sh = buildWatchlistShareData(items, liveByKey);
  return '<div class="watch-tools">' +
    '<button type="button" id="watch-alert-toggle" class="btn ghost xs' + (prefs.enabled ? " is-active" : "") + '" aria-pressed="' + (prefs.enabled ? "true" : "false") + '" title="Notify on ±' + prefs.thresholdPct + '% price move or >20% liquidity drop">' +
      svgIcon(prefs.enabled ? "bellRing" : "bell", "sm") + (prefs.enabled ? "Alerts ±" + prefs.thresholdPct + "%" : "Alerts Off") +
    "</button>" +
    (items.length
      ? '<button type="button" id="watch-share-btn" class="btn ghost xs" data-share-url="' + esc(sh.url) + '" data-share-title="' + esc(sh.title) + '" data-share-text="' + esc(sh.text) + '" data-share-copy="' + esc(sh.copy) + '" data-share-msg="Watchlist &amp; link copied — paste anywhere to share" title="Share Watchlist across any app">' +
          svgIcon("share", "sm") + "Share Link" +
        "</button>"
      : "") +
  "</div>";
}

function safetyScannerCardHtml() {
  const presets = TOKEN_PRESETS.map((p) =>
    '<button type="button" class="qchip" data-gem-addr="' + esc(p.address) + '">' +
    esc(p.label) + " &nearr;</button>",
  ).join("");
  const watched = getWatchlist();
  return (
    '<section class="card card-coingecko span-12">' +
      cgWatermarkHtml() +
      '<div class="card-head"><h2>' + cgMarkHtml("search") + 'Token Scanner</h2><span class="head-badge">' + svgIcon("shieldCheck", "sm") + "Pre-Buy Safety</span></div>" +
      '<p class="desc">Paste any Solana token contract address to check mint/freeze authority, top holders, liquidity, and 7-day price history.</p>' +
      '<form id="token-scan-form" autocomplete="off">' +
        '<div class="cmdbar">' +
          '<span class="cmdbar-ico" aria-hidden="true">' + svgIcon("search", "md") + "</span>" +
          '<input type="text" id="token-scan-input" class="cmdbar-input" placeholder="Paste token mint (CA)…" spellcheck="false" autocomplete="off">' +
          '<button type="submit" class="btn cmdbar-btn">Scan</button>' +
        "</div>" +
      "</form>" +
      '<div class="preset-row"><span class="preset-label">Try:</span>' + presets + "</div>" +
      '<div class="watch-head"><span class="watch-title">' + svgIcon("bookmarkFill", "sm") + "Saved Watchlist (" + watched.length + ")</span>" + watchToolsHtml(watched) + "</div>" +
      '<div id="watchlist-box">' + watchlistRowsHtml(watched) + "</div>" +
    "</section>"
  );
}

async function refreshWatchlistBox(backgroundOnly = false) {
  const items = getWatchlist();
  const box = $("#watchlist-box");
  if (!box && !backgroundOnly) return;
  const headEl = $(".watch-head");
  if (headEl && !items.length) {
    headEl.innerHTML = '<span class="watch-title">' + svgIcon("bookmarkFill", "sm") + "Saved Watchlist (0)</span>" + watchToolsHtml([]);
  }
  if (!items.length) {
    if (box) box.innerHTML = watchlistRowsHtml([]);
    return;
  }
  if (box) box.innerHTML = watchlistRowsHtml(items);
  const addrs = items.filter((x) => x.kind === "token" || (!x.kind && x.address)).map((x) => x.address).slice(0, 30);
  const coinIds = items.filter((x) => x.kind === "coin").map((x) => x.id).slice(0, 30);
  const hasNfts = items.some((x) => x.kind === "nft");
  const [multi, coinsLive, nftsLive] = await Promise.all([
    addrs.length ? fetchApi("/api/tokens/multi?addresses=" + encodeURIComponent(addrs.join(",")), 15000) : null,
    coinIds.length ? fetchApi("/api/coins/multi?ids=" + encodeURIComponent(coinIds.join(",")), 15000) : null,
    hasNfts ? ep("nfts", "/api/nfts", 15000) : null,
  ]);
  const liveByKey = {};
  if (multi && Array.isArray(multi.tokens)) {
    for (const t of multi.tokens) {
      if (t.address) liveByKey[t.address] = t;
      if (t.address === WRAPPED_SOL_ADDR && !liveByKey[NATIVE_SOL_ADDR]) {
        liveByKey[NATIVE_SOL_ADDR] = { ...t, address: NATIVE_SOL_ADDR, name: "Solana" };
      }
    }
  }
  if (coinsLive && Array.isArray(coinsLive.coins)) {
    for (const c of coinsLive.coins) {
      if (c.id) liveByKey["coin:" + c.id.toLowerCase()] = c;
    }
  }
  if (nftsLive && Array.isArray(nftsLive.collections)) {
    for (const c of nftsLive.collections) {
      if (c.id) liveByKey["nft:" + c.id] = c;
    }
  }
  const latestItems = getWatchlist();
  evaluateWatchAlerts(latestItems, liveByKey);
  if ($(".watch-head")) {
    $(".watch-head").innerHTML = '<span class="watch-title">' + svgIcon("bookmarkFill", "sm") + "Saved Watchlist (" + latestItems.length + ")</span>" + watchToolsHtml(latestItems, liveByKey);
  }
  if ($("#watchlist-box")) {
    $("#watchlist-box").innerHTML = watchlistRowsHtml(latestItems, liveByKey);
    scheduleCardDepth();
  }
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
      "Market data is temporarily unavailable — please refresh in a moment.",
    );
    dismissSplash();
    return;
  }

  const gemsTop = (g?.gems || []).slice(0, 3);
  const nftTop = (n?.collections || [])
    .filter((c) => c.volume_change_24h_pct > 0)
    .sort((a, b) => b.volume_change_24h_pct - a.volume_change_24h_pct)
    .slice(0, 3);

  const solMarket = t && t.market;
  const quickPresets = WALLET_PRESETS.map((p) =>
    '<button type="button" class="qchip" data-open-wallet="' + esc(p.address) + '">' +
    esc(p.label) + " &nearr;</button>",
  ).join("");

  $("#home-root").innerHTML =
    (gr ? weatherHeroHtml(gr) : "") +
    '<section class="card card-hero card-solana span-5">' +
      solWatermarkHtml("home") +
      '<div class="card-head"><h2>' + solMarkHtml("home") + 'Solana Pulse</h2><span class="head-badge">' + svgIcon("clock", "sm") + "24h</span></div>" +
      '<div class="big">' + fmtUsd(v.total_volume_24h_usd) + "</div>" +
      '<p class="hero-sub"><span>' + v.tokens.length + " top coins</span><span>·</span><span>Updated " + relTime(epCache["volume"]?.ts || Date.now()) + "</span></p>" +
      '<div class="pulse-split">' +
        '<div class="pulse-box"><div class="pulse-l">' + svgIcon("activity", "sm") + 'Native (no stables)</div><div class="pulse-v">' + fmtUsd(v.native_volume_24h_usd) + "</div></div>" +
        '<div class="pulse-box"><div class="pulse-l">' + svgIcon("radar", "sm") + 'SOL Price</div><div class="pulse-v">' + (solMarket?.price_usd != null ? fmtPrice(solMarket.price_usd) : "–") + " " + (solMarket?.change_24h_pct != null ? chip(solMarket.change_24h_pct) : "") + "</div></div>" +
      "</div>" +
      '<div class="preset-row"><span class="preset-label">Wallet Radar:</span>' + quickPresets + "</div>" +
    "</section>" +

    safetyScannerCardHtml() +

    (gemsTop.length
      ? '<section class="card span-6"><div class="card-head"><h2>' + panelMarkHtml("sparkles", "emerald") + 'New Gems</h2><span class="head-badge">' + svgIcon("clock", "sm") + "&le;48h · FDV &ge;$1M</span></div>" +
        '<div class="rows">' + gemsTop.map(gemRow).join("") + "</div></section>"
      : "") +

    (nftTop.length
      ? '<section class="card span-6"><div class="card-head"><h2>' + panelMarkHtml("flame", "flame") + 'Hot NFTs</h2><span class="head-badge">Solana</span></div>' +
        '<div class="rows">' + nftTop.map(nftRow).join("") + "</div></section>"
      : "");

  refreshWatchlistBox();
  scheduleCardDepth();
  dismissSplash();
}

/* ---------------- MARKET (Solana Spotlight ↔ All Market) ---------------- */

const INITIAL_MARKET_ITEMS = 10;
const marketExpanded = {
  volume: false,
  gems: false,
  nfts: false,
  globalTop: false,
  globalGainers: false,
  globalVolume: false,
};
let lastMarketState = null;
let lastGlobalMarketState = null;
let marketLoadSeq = 0;

function marketScopeBarHtml(scope) {
  const isSol = scope !== "global";
  return (
    '<div class="market-scope-bar span-12">' +
      '<div class="scope-switch" role="tablist" aria-label="Select market scope">' +
        '<button type="button" role="tab" class="scope-btn' + (isSol ? " is-active" : "") + '" data-market-scope="solana" aria-selected="' + (isSol ? "true" : "false") + '">' +
          '<span class="scope-sol-ico" aria-hidden="true">' + solSvgHtml("scope-sol") + "</span>" +
          '<span>Solana</span>' +
          '<span class="scope-pill is-sol">Spotlight</span>' +
        "</button>" +
        '<button type="button" role="tab" class="scope-btn' + (!isSol ? " is-active" : "") + '" data-market-scope="global" aria-selected="' + (!isSol ? "true" : "false") + '">' +
          svgIcon("globe", "sm") +
          '<span>All Market</span>' +
          '<span class="scope-pill">Global</span>' +
        "</button>" +
      "</div>" +
      '<span class="scope-caption">' +
        (isSol
          ? "Solana DEX volume, fresh pools &amp; NFT momentum"
          : "Global crypto market · Solana assets highlighted") +
      "</span>" +
    "</div>"
  );
}

function marketMoreBtn(key, total) {
  if (total <= INITIAL_MARKET_ITEMS) return "";
  const expanded = !!marketExpanded[key];
  return '<button type="button" class="btn ghost sm market-more" data-market-more="' + key + '">' +
    (expanded ? "Show less" : "Show all") +
  "</button>";
}

function solInlineTagHtml() {
  return '<span class="sol-inline-tag">' + solMonoSvgHtml() + "Solana</span>";
}

function globalCoinRow(c, { mode = "mcap", maxVol = 1, idx = 0 } = {}) {
  const sym = dash(c.symbol, "–");
  const isNativeSpl = Boolean(c.is_solana_spotlight && c.solana_address && c.id !== "solana");
  const clickAttr = isNativeSpl
    ? ' data-gem-addr="' + esc(c.solana_address) + '"'
    : ' data-global-coin="' + esc(c.id || "") + '"';
  const rowTitle = isNativeSpl
    ? "Inspect Solana token safety, Swap & Blink"
    : "Inspect global market overview & 7d chart";

  const leftParts = [];
  if (c.rank != null) leftParts.push('<span class="mval">#' + c.rank + "</span>");
  if (mode === "mcap") {
    if (c.market_cap_usd != null) leftParts.push("<span>MCap " + fmtUsd(c.market_cap_usd) + "</span>");
  } else {
    if (c.volume_24h_usd != null) leftParts.push("<span>Vol " + fmtUsd(c.volume_24h_usd) + "</span>");
  }
  if (!c.is_solana_spotlight && STABLE_SYMS.has(String(sym).toUpperCase()) && mode === "volume") {
    leftParts.push("<span>Stablecoin</span>");
  }

  const badge = c.is_solana_spotlight ? solInlineTagHtml(mode + "-" + idx + "-" + esc(c.id)) : "";
  const vbar = mode === "volume"
    ? '<div class="vbar"><i data-w="' + Math.max(4, Math.round(((c.volume_24h_usd || 0) / maxVol) * 100)) + '"></i></div>'
    : "";

  const watchArg = isNativeSpl
    ? rowWatchBtn(c.solana_address, c.symbol, c.name, c.image)
    : rowWatchBtn({
        kind: "coin",
        id: c.id,
        name: c.name,
        symbol: c.symbol,
        logo: c.image,
        rank: c.rank,
        price_usd: c.price_usd,
        change_24h_pct: c.change_24h_pct,
        market_cap_usd: c.market_cap_usd,
      });

  return rowCardHtml({
    cls: "tap",
    attr: clickAttr,
    title: rowTitle,
    avatar: avatarHtml(c.image, sym),
    titleHtml: '<div class="t1">' + esc(dash(c.name, "–")) + '<span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml(leftParts, badge) + vbar,
    numHtml: numInlineHtml(fmtPrice(c.price_usd), c.change_24h_pct),
    watchHtml: watchArg,
  });
}

function renderMarketCards(v, gemsAll, nftsAll) {
  const root = $("#market-root");
  if (!root || !v) return;
  const volAll = Array.isArray(v.tokens) ? v.tokens : [];
  const maxVol = Math.max(1, ...volAll.map((t) => t.volume_24h_usd || 0));
  const volShown = marketExpanded.volume ? volAll : volAll.slice(0, INITIAL_MARKET_ITEMS);
  const gemsShown = marketExpanded.gems ? gemsAll : gemsAll.slice(0, INITIAL_MARKET_ITEMS);
  const nftsShown = marketExpanded.nfts ? nftsAll : nftsAll.slice(0, INITIAL_MARKET_ITEMS);

  root.innerHTML =
    marketScopeBarHtml("solana") +
    '<section class="card card-hero card-solana span-12">' +
      solWatermarkHtml("mkt") +
      '<div class="card-head"><h2>' + solMarkHtml("mkt") + 'Solana Volume</h2><span class="head-badge">' + svgIcon("clock", "sm") + "24h</span></div>" +
      '<div class="big">' + fmtUsd(v.total_volume_24h_usd) + "</div>" +
      '<div class="mpills" style="margin-top:6px">' +
        '<span class="mpill teal">' + svgIcon("activity", "sm") + "Native: " + fmtUsd(v.native_volume_24h_usd) + "</span>" +
        '<span class="mpill">' + svgIcon("layers", "sm") + "Stablecoins: " + fmtUsd(v.stablecoin_volume_24h_usd) + "</span>" +
        '<span class="mpill">' + svgIcon("clock", "sm") + "Refreshes 60s</span>" +
      "</div>" +
      (v.note ? '<p class="fine">' + esc(v.note) + "</p>" : "") +
    "</section>" +

    (volAll.length
      ? '<section class="card span-6">' +
        '<div class="card-head"><h2>' + panelMarkHtml("activity", "blue") + 'Most Traded</h2><span class="head-badge">' + svgIcon("clock", "sm") + "24h vol · top " + volShown.length + (volAll.length > volShown.length ? "/" + volAll.length : "") + "</span></div>" +
        '<p class="desc">Bar length reflects share of Solana ecosystem trading today.</p>' +
        '<div class="rows">' + volShown.map((t) => volumeRow(t, maxVol)).join("") + "</div>" +
        marketMoreBtn("volume", volAll.length) +
      "</section>"
      : "") +

    (gemsAll.length
      ? '<section class="card span-6">' +
        '<div class="card-head"><h2>' + panelMarkHtml("sparkles", "emerald") + 'New Gems</h2><span class="head-badge">' + svgIcon("clock", "sm") + "&le;48h · FDV &ge;$1M</span></div>" +
        '<p class="desc">Wash-traded pools filtered out. Tap any token for safety checks or bookmark to save.</p>' +
        '<div class="rows">' + gemsShown.map(gemRow).join("") + "</div>" +
        marketMoreBtn("gems", gemsAll.length) +
      "</section>"
      : "") +

    (nftsAll.length
      ? '<section class="card span-12">' +
        '<div class="card-head"><h2>' + panelMarkHtml("grid", "violet") + 'NFT Collections</h2><span class="head-badge">24h momentum</span></div>' +
        '<p class="desc">Curated CoinGecko Solana collections. Tap a collection for floor, owners &amp; supply.</p>' +
        '<div class="rows">' + nftsShown.map(nftRow).join("") + "</div>" +
        marketMoreBtn("nfts", nftsAll.length) +
      "</section>"
      : "");
  animateBars(root);
  scheduleCardDepth();
}

function renderGlobalMarketCards(gm) {
  const root = $("#market-root");
  if (!root || !gm) return;
  const ov = gm.overview || {};
  const topAll = Array.isArray(gm.top_coins) ? gm.top_coins : [];
  const gainAll = Array.isArray(gm.gainers) ? gm.gainers : [];
  const volAll = Array.isArray(gm.most_traded) ? gm.most_traded : [];
  const maxVol = Math.max(1, ...volAll.map((c) => c.volume_24h_usd || 0));

  const topShown = marketExpanded.globalTop ? topAll : topAll.slice(0, INITIAL_MARKET_ITEMS);
  const gainShown = marketExpanded.globalGainers ? gainAll : gainAll.slice(0, INITIAL_MARKET_ITEMS);
  const volShown = marketExpanded.globalVolume ? volAll : volAll.slice(0, INITIAL_MARKET_ITEMS);

  root.innerHTML =
    marketScopeBarHtml("global") +
    '<section class="card card-hero card-coingecko span-12">' +
      cgWatermarkHtml() +
      '<div class="card-head"><h2>' + cgMarkHtml("globe") + 'Global Crypto Market</h2><span class="head-badge">' + svgIcon("globe", "sm") + "All Networks · 24h</span></div>" +
      '<div class="big" style="display:flex;align-items:center;flex-wrap:wrap;gap:10px">' +
        '<span>' + fmtUsd(ov.total_market_cap_usd) + "</span>" +
        (ov.market_cap_change_24h_pct != null ? chip(ov.market_cap_change_24h_pct) : "") +
      "</div>" +
      '<div class="pulse-split" style="margin-top:8px">' +
        '<div class="pulse-box"><div class="pulse-l">' + svgIcon("activity", "sm") + '24h Global Volume</div><div class="pulse-v">' + fmtUsd(ov.total_volume_24h_usd) + "</div></div>" +
        '<div class="pulse-box"><div class="pulse-l">' + svgIcon("layers", "sm") + 'Dominance</div><div class="pulse-v">' +
          '<span>BTC ' + (ov.btc_dominance_pct != null ? numID(ov.btc_dominance_pct, 1, 1) + "%" : "–") + "</span>" +
          (ov.sol_dominance_pct != null ? '<span class="mpill sol-spot">SOL ' + numID(ov.sol_dominance_pct, 1, 1) + "%</span>" : "") +
        "</div></div>" +
      "</div>" +
      '<div class="mpills" style="margin-top:10px">' +
        (ov.eth_dominance_pct != null ? '<span class="mpill">ETH Dom: ' + numID(ov.eth_dominance_pct, 1, 1) + "%</span>" : "") +
        (ov.active_cryptocurrencies != null ? '<span class="mpill">' + numID(ov.active_cryptocurrencies, 0, 0) + " active coins</span>" : "") +
        (ov.markets != null ? '<span class="mpill">' + numID(ov.markets, 0, 0) + " exchanges</span>" : "") +
      "</div>" +
    "</section>" +

    (topAll.length
      ? '<section class="card span-6">' +
        '<div class="card-head"><h2>' + panelMarkHtml("globe", "blue") + 'Top Global Coins</h2><span class="head-badge">By MCap · top ' + topShown.length + (topAll.length > topShown.length ? "/" + topAll.length : "") + "</span></div>" +
        '<p class="desc">Largest cryptocurrencies across all networks. Solana ecosystem coins carry a Solana badge.</p>' +
        '<div class="rows">' + topShown.map((c, idx) => globalCoinRow(c, { mode: "mcap", idx })).join("") + "</div>" +
        marketMoreBtn("globalTop", topAll.length) +
      "</section>"
      : "") +

    (gainAll.length
      ? '<section class="card span-6">' +
        '<div class="card-head"><h2>' + panelMarkHtml("arrowUp", "emerald") + 'Global Gainers</h2><span class="head-badge">24h · Top 150 MCap</span></div>' +
        '<p class="desc">Strongest 24h percentage movers among liquid global market-cap leaders.</p>' +
        '<div class="rows">' + gainShown.map((c, idx) => globalCoinRow(c, { mode: "gainer", idx })).join("") + "</div>" +
        marketMoreBtn("globalGainers", gainAll.length) +
      "</section>"
      : "") +

    (volAll.length
      ? '<section class="card span-12">' +
        '<div class="card-head"><h2>' + panelMarkHtml("activity", "indigo") + 'Global Most Traded</h2><span class="head-badge">' + svgIcon("clock", "sm") + "24h vol · top " + volShown.length + (volAll.length > volShown.length ? "/" + volAll.length : "") + "</span></div>" +
        '<p class="desc">Highest 24h trading volume across global exchanges and networks.</p>' +
        '<div class="rows">' + volShown.map((c, idx) => globalCoinRow(c, { mode: "volume", maxVol, idx })).join("") + "</div>" +
        marketMoreBtn("globalVolume", volAll.length) +
      "</section>"
      : "");

  animateBars(root);
  scheduleCardDepth();
}

async function loadMarket() {
  const root = $("#market-root");
  if (!root) return;
  const targetScope = state.marketScope === "global" ? "global" : "solana";
  const seq = ++marketLoadSeq;

  if (targetScope === "global") {
    if (lastGlobalMarketState) {
      renderGlobalMarketCards(lastGlobalMarketState);
    } else {
      root.innerHTML = marketScopeBarHtml("global") + skeletonCards(4);
    }
    const gm = await ep("globalMarket", "/api/market/global", 25000);
    if (seq !== marketLoadSeq || state.marketScope !== "global") return;
    if (!gm) {
      if (!lastGlobalMarketState) {
        root.innerHTML = marketScopeBarHtml("global") + viewErrorHtml(
          "Global market data is temporarily unavailable — please refresh in a moment.",
        );
      }
      dismissSplash();
      return;
    }
    lastGlobalMarketState = gm;
    renderGlobalMarketCards(gm);
    dismissSplash();
    return;
  }

  if (lastMarketState) {
    renderMarketCards(lastMarketState.v, lastMarketState.gemsAll, lastMarketState.nftsAll);
  } else {
    root.innerHTML = marketScopeBarHtml("solana") + skeletonCards(4);
  }
  const [v, g, n] = await Promise.all([
    ep("volume", "/api/volume", 15000),
    ep("gems", "/api/gems", 25000),
    ep("nfts", "/api/nfts", 15000),
  ]);
  if (seq !== marketLoadSeq || state.marketScope !== "solana") return;

  if (!v) {
    if (!lastMarketState) {
      root.innerHTML = marketScopeBarHtml("solana") + viewErrorHtml(
        "Market data is temporarily unavailable — please refresh in a moment.",
      );
    }
    dismissSplash();
    return;
  }

  const gemsAll = [...(g?.gems || [])].sort((a, b) => b.fdv_usd - a.fdv_usd);
  const nftsAll = [...(n?.collections || [])].sort((a, b) => b.volume_change_24h_pct - a.volume_change_24h_pct);
  lastMarketState = { v, gemsAll, nftsAll };
  renderMarketCards(v, gemsAll, nftsAll);
  dismissSplash();

  // Warm global market in the background so switching to All Market is instant
  if (!lastGlobalMarketState) {
    ep("globalMarket", "/api/market/global", 25000).then((gm) => {
      if (gm) lastGlobalMarketState = gm;
    });
  }
}

/* ---------------- PORTFOLIO (Wallet Radar) ---------------- */

let pfSrc = null;
let pfAddr = null;
let pfTs = 0;
let pfData = null;
let pfContext = null;
let showDustHoldings = false;

function getRecentWallets() {
  try {
    const raw = localStorage.getItem(RECENT_WALLETS_KEY);
    const list = JSON.parse(raw || "[]");
    return Array.isArray(list) ? list.filter((x) => SOLANA_ADDR_RE.test(x)).slice(0, 3) : [];
  } catch {
    return [];
  }
}

function saveRecentWallet(addr) {
  if (!SOLANA_ADDR_RE.test(addr)) return;
  try {
    const next = [addr, ...getRecentWallets().filter((x) => x !== addr)].slice(0, 3);
    localStorage.setItem(RECENT_WALLETS_KEY, JSON.stringify(next));
  } catch { /* ignore storage restrictions */ }
}

function portfolioFormHtml() {
  const recent = getRecentWallets().filter((a) => !WALLET_PRESETS.some((p) => p.address === a));
  const connectedChip = connectedWallet && connectedWallet.address
    ? '<button type="button" class="qchip is-live" data-preset-wallet="' + esc(connectedWallet.address) + '">' +
      svgIcon("wallet", "sm") + esc(connectedWallet.name) + " (" + shortAddr(connectedWallet.address) + ")</button>"
    : "";
  const presetBtns = [
    connectedChip,
    ...WALLET_PRESETS.map((p) =>
      '<button type="button" class="qchip" data-preset-wallet="' + esc(p.address) + '">' +
      esc(p.label) + " (" + shortAddr(p.address) + ") &nearr;</button>",
    ),
    ...recent.filter((a) => !connectedWallet || a !== connectedWallet.address).map((addr) =>
      '<button type="button" class="qchip" data-preset-wallet="' + esc(addr) + '">' +
      shortAddr(addr) + " &nearr;</button>",
    ),
  ].filter(Boolean).join("");

  return (
    '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("radar", "blue") + 'Wallet Radar</h2><span class="head-badge">' + svgIcon("shieldCheck", "sm") + "Read-only</span></div>" +
      '<p class="desc">Connect a wallet or paste any Solana address to inspect balances, PnL, RWA &amp; safety.</p>' +
      '<form id="wallet-form" autocomplete="off">' +
        '<div class="cmdbar">' +
          '<span class="cmdbar-ico" aria-hidden="true">' + svgIcon("radar", "md") + "</span>" +
          '<input type="text" id="wallet-input" class="cmdbar-input" placeholder="Paste Solana wallet address…" spellcheck="false" autocomplete="off">' +
          '<button type="submit" class="btn cmdbar-btn">Inspect</button>' +
          '<button type="button" id="connect-wallet-btn" class="btn ghost cmdbar-btn">' + svgIcon("wallet", "sm") + (connectedWallet ? esc(connectedWallet.name) : "Connect") + "</button>" +
        "</div>" +
      "</form>" +
      '<div class="preset-row"><span class="preset-label">Try:</span>' + presetBtns + "</div>" +
    "</section>"
  );
}

function allocationBarHtml(holdings, totalUsd) {
  if (!holdings || !holdings.length || !(totalUsd > 0)) return "";
  const priced = holdings.filter((h) => (h.value_usd ?? 0) > 0);
  if (!priced.length) return "";
  const top = priced.slice(0, 5);
  const topSum = top.reduce((s, h) => s + (h.value_usd ?? 0), 0);
  const other = Math.max(0, totalUsd - topSum);

  const slices = top.map((h, i) => ({
    label: dash(h.symbol, "Token"),
    pct: ((h.value_usd ?? 0) / totalUsd) * 100,
    color: ALLOC_COLORS[i % ALLOC_COLORS.length],
  }));
  if (other / totalUsd >= 0.01) {
    slices.push({ label: "Other", pct: (other / totalUsd) * 100, color: ALLOC_COLORS[5] });
  }

  return (
    '<div class="alloc-bar" aria-label="Portfolio allocation">' +
      slices.map((s) => '<span class="alloc-seg" style="width:' + Math.max(2, s.pct).toFixed(1) + "%;background:" + s.color + '" title="' + esc(s.label + " " + s.pct.toFixed(1) + "%") + '"></span>').join("") +
    "</div>" +
    '<div class="alloc-legend">' +
      slices.map((s) => '<span class="alloc-item"><span class="alloc-dot" style="background:' + s.color + '"></span>' + esc(s.label) + " " + s.pct.toFixed(1) + "%</span>").join("") +
    "</div>"
  );
}

function rwaExposureCardHtml(holdings, totalUsd, rwaByAddr) {
  if (!rwaByAddr || !holdings || !holdings.length) return "";
  const matched = holdings.filter((h) => rwaByAddr[h.token_address || h.address]);
  if (!matched.length) return "";
  const rwaValue = matched.reduce((s, h) => s + (h.value_usd ?? 0), 0);
  const sharePct = totalUsd > 0 ? (rwaValue / totalUsd) * 100 : 0;
  const issuers = [...new Set(matched.map((h) => rwaByAddr[h.token_address || h.address].issuer).filter(Boolean))];
  return (
    '<section class="card span-6">' +
      '<div class="card-head"><h2>' + panelMarkHtml("layers", "teal") + 'Tokenized Assets</h2><span class="head-badge">' + svgIcon("layers", "sm") + matched.length + " RWA</span></div>" +
      '<div class="big" style="font-size:26px;font-weight:800;margin:6px 0 4px">' + fmtUsd(rwaValue) + "</div>" +
      '<div class="mpills">' +
        '<span class="mpill teal">' + sharePct.toFixed(1) + "% of wallet</span>" +
        (issuers.length ? '<span class="mpill">' + esc(issuers.slice(0, 3).join(", ")) + "</span>" : "") +
      "</div>" +
    "</section>"
  );
}

function portfolioResultHtml(d, extra) {
  const holdings = d.holdings || [];
  const mainHoldings = holdings.filter((h) => (h.value_usd ?? 0) >= 1 && (h.reserve_in_usd == null || h.reserve_in_usd >= 10_000));
  const dustHoldings = holdings.filter((h) => !((h.value_usd ?? 0) >= 1 && (h.reserve_in_usd == null || h.reserve_in_usd >= 10_000)));
  const visibleHoldings = showDustHoldings ? holdings : (mainHoldings.length ? mainHoldings : holdings);

  const pnl = extra && extra.pnl;
  const hasPnl = pnl && (pnl.total_realized_pnl_usd != null || pnl.total_unrealized_pnl_usd != null);
  const rwaCard = rwaExposureCardHtml(holdings, d.total_value_usd, extra && extra.rwaByAddr);

  const pnlCard = hasPnl
    ? '<section class="card ' + (rwaCard ? "span-6" : "span-12") + '">' +
      '<div class="card-head"><h2>' + panelMarkHtml("arrowUp", "emerald") + 'Profit &amp; Loss</h2><span class="head-badge">All-time</span></div>' +
      '<p class="desc" style="margin-bottom:8px">Locked-in profit from past trades (Closed) vs. current holdings (Open).</p>' +
      '<div class="pnl-grid">' +
        '<div class="stat"><div class="stat-l">Closed P&amp;L</div><div class="stat-v pnl ' + ((pnl.total_realized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_realized_pnl_usd) + "</div></div>" +
        '<div class="stat"><div class="stat-l">Open P&amp;L</div><div class="stat-v pnl ' + ((pnl.total_unrealized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_unrealized_pnl_usd) + "</div></div>" +
        '<div class="stat"><div class="stat-l">Total P&amp;L</div><div class="stat-v pnl ' + ((pnl.total_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_pnl_usd) + "</div></div>" +
      "</div>" +
      "</section>"
    : "";

  const safety = extra && extra.safety;
  const flaggedTokens = safety
    ? (safety.tokens || []).filter((t) => t.flags.length || (t.gt_score != null && t.gt_score < 40))
    : [];
  const safetyCard = safety && safety.checked
    ? '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml(flaggedTokens.length ? "shieldAlert" : "shieldCheck", flaggedTokens.length ? "amber" : "emerald") + 'Safety Check</h2><span class="head-badge">' + svgIcon(flaggedTokens.length ? "shieldAlert" : "shieldCheck", "sm") + safety.checked + " checked · " + safety.flagged_count + " flagged</span></div>" +
      (flaggedTokens.length
        ? '<div class="rows">' + flaggedTokens.map((t) =>
            '<div class="row compact tap" data-gem-addr="' + esc(t.address) + '">' +
              avatarHtml(t.image, dash(t.symbol, "?")) +
              '<div class="meta"><div class="t1">' + esc(dash(t.name, "?")) + '<span class="t1-sub">' + esc(dash(t.symbol, "–")) + "</span></div>" +
              '<div class="t2 mono">' + shortAddr(t.address) + "</div></div>" +
              '<div class="flags">' +
                safetyBadgeList(t).join("") +
              "</div>" +
            "</div>").join("") + "</div>"
        : emptyStateHtml("shieldCheck", "ok", "No mint/freeze/honeypot flags or low GT scores found in top holdings.")) +
      "</section>"
    : "";

  const holdingsBody = !holdings.length
    ? emptyStateHtml("wallet", "", "This wallet holds no visible fungible SPL tokens.")
    : '<div class="rows">' + visibleHoldings.map((h) => holdingRow(h, extra)).join("") + "</div>" +
      (dustHoldings.length && mainHoldings.length
        ? '<button type="button" id="toggle-dust" class="btn ghost sm dust-toggle">' +
          (showDustHoldings ? "Show less" : "Show more") +
          "</button>"
        : "");

  return (
    '<section class="card span-12">' +
      '<div class="wallet-bar">' +
        '<div class="wallet-id">' + svgIcon("wallet", "md") + '<span class="mono">' + esc(shortAddr(d.address)) + "</span></div>" +
        '<div class="wallet-actions">' +
          '<button type="button" class="btn ghost sm" data-copy-addr="' + esc(d.address) + '">' + svgIcon("copy", "sm") + "Copy</button>" +
          '<button type="button" class="btn ghost sm" data-share-url="' + esc(location.origin + "/share/wallet/" + d.address) + '" data-share-title="' + esc(shortAddr(d.address) + " · CoinCast Wallet") + '" data-share-text="' + esc("Solana Wallet " + shortAddr(d.address) + (d.total_value_usd != null ? " (" + fmtUsd(d.total_value_usd) + ")" : "") + " on CoinCast") + '" data-share-msg="Wallet link copied — paste anywhere to share">' + svgIcon("share", "sm") + "Share Link</button>" +
          '<a class="btn ghost sm" href="https://solscan.io/account/' + esc(d.address) + '" target="_blank" rel="noopener">' + svgIcon("external", "sm") + "Solscan</a>" +
          '<button type="button" id="change-wallet" class="btn ghost sm">Switch Wallet</button>' +
        "</div>" +
      "</div>" +
    "</section>" +

    '<section class="card card-hero span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("wallet", "indigo") + 'Portfolio Value</h2><span class="head-badge">' + svgIcon("clock", "sm") + (d.updated_at ? relTime(d.updated_at) : "Live") + "</span></div>" +
      '<div class="big">' + fmtUsd(d.total_value_usd) + "</div>" +
      '<p class="hero-sub"><span>' + holdings.length + " fungible SPL tokens</span><span>·</span><span>" + mainHoldings.length + " liquid (&ge;$1)</span></p>" +
      allocationBarHtml(holdings, d.total_value_usd) +
    "</section>" +

    pnlCard +
    rwaCard +
    safetyCard +

    '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("coins", "blue") + 'Holdings</h2><span class="head-badge">7d chart · safety</span></div>' +
      holdingsBody +
    "</section>"
  );
}

async function loadPortfolioView() {
  const root = $("#portfolio-root");
  if (!state.wallet) {
    root.innerHTML = portfolioFormHtml();
    dismissSplash();
    return;
  }

  saveRecentWallet(state.wallet);
  if (location.hash.slice(1) !== state.wallet) {
    history.replaceState(null, "", "#" + state.wallet);
  }

  if (state.wallet !== pfAddr) pfContext = null;
  if (!(state.wallet === pfAddr && pfData)) root.innerHTML = skeletonCards(2);
  let data;
  if (pfSrc === "live" && state.wallet === pfAddr && Date.now() - pfTs < REFRESH_MS) {
    data = pfData;
  } else {
    setSplashStatus("Inspecting Solana wallet balances…");
    const live = await fetchApi("/api/portfolio?address=" + encodeURIComponent(state.wallet), 20000);
    if (!live) {
      if (state.wallet === pfAddr && pfData) {
        data = pfData;
        pfSrc = "stale";
        updateIsland();
      } else {
        pfSrc = null;
        updateIsland();
        root.innerHTML = viewErrorHtml(
          "Wallet data could not be loaded — double-check the Solana address and try again.",
        ) + portfolioFormHtml();
        dismissSplash();
        return;
      }
    } else {
      data = live;
      pfSrc = Boolean(live.meta && live.meta.stale) ? "stale" : "live";
      pfAddr = state.wallet;
      pfTs = Date.now();
      pfData = data;
      updateIsland();
    }
  }

  root.innerHTML = portfolioResultHtml(data, pfContext);
  scheduleCardDepth();
  dismissSplash();

  const [pnlLive, safetyLive, rwaData] = await Promise.all([
    fetchApi("/api/pnl?address=" + encodeURIComponent(state.wallet), 15000),
    fetchApi("/api/safety?address=" + encodeURIComponent(state.wallet), 25000),
    ep("rwas", "/api/rwas", 20000),
  ]);
  const pnl = pnlLive && pnlLive.tokens ? pnlLive : (pfContext && state.wallet === pfAddr ? pfContext.pnl : null);
  const safety = safetyLive && safetyLive.checked ? safetyLive : (pfContext && state.wallet === pfAddr ? pfContext.safety : null);

  const holdingAddrs = [...new Set(
    (data.holdings || [])
      .map((h) => h.token_address || h.address)
      .filter(Boolean),
  )];
  const addrChunks = [];
  for (let i = 0; i < holdingAddrs.length; i += 30) {
    addrChunks.push(holdingAddrs.slice(i, i + 30));
  }
  const multiBatches = addrChunks.length
    ? await Promise.all(
        addrChunks.map((chunk) =>
          fetchApi("/api/tokens/multi?addresses=" + encodeURIComponent(chunk.join(",")), 20000),
        ),
      )
    : [];
  const imgByAddr = {
    [NATIVE_SOL_ADDR]: SOLANA_LOGO_FALLBACK,
    [WRAPPED_SOL_ADDR]: SOLANA_LOGO_FALLBACK,
  };
  for (const batch of multiBatches) {
    if (batch && Array.isArray(batch.tokens)) {
      for (const t of batch.tokens) {
        if (t.address && t.image) {
          imgByAddr[t.address] = t.image;
          if (t.address === WRAPPED_SOL_ADDR) imgByAddr[NATIVE_SOL_ADDR] = t.image;
        }
      }
    }
  }

  pfContext = {
    pnl,
    safety,
    pnlByAddr: pnl ? Object.fromEntries(pnl.tokens.map((t) => [t.address, t])) : {},
    safetyByAddr: safety ? Object.fromEntries(safety.tokens.map((t) => [t.address, t])) : {},
    rwaByAddr: (rwaData && rwaData.by_address) || {},
    imgByAddr,
  };

  if (state.tab === "portfolio" && state.wallet === data.address) {
    root.innerHTML = portfolioResultHtml(data, pfContext);
  scheduleCardDepth();
  }
  scheduleCardDepth();
}

/* ---------------- SIGNALS & OHLC CHART ---------------- */

function normalizeSignal(s) {
  if (s.strength !== undefined || s.summary !== undefined || s.asset !== undefined) return s;
  const sig = s.signal || {};
  const confidence = sig.confidence;
  return {
    id: s.coingecko_coin_id ?? null,
    token_address: s.base_token_address ?? null,
    asset: dash(s.name, s.symbol),
    symbol: s.symbol ?? null,
    image: s.image ?? null,
    pool_address: s.pool_address ?? null,
    age_hours: s.age_hours ?? null,
    tagText: sig.label ?? "signal",
    strength: confidence === "high" ? "strong" : confidence === "medium" ? "medium" : "weak",
    summary: s.description || (sig.label ? "Signal: " + sig.label : ""),
    price_usd: s.price_usd ?? null,
    change_24h_pct: sig.basis?.change_24h_pct ?? null,
    volume_24h_usd: sig.basis?.volume_24h_usd ?? null,
    ohlc: Array.isArray(s.ohlc) ? s.ohlc : [],
  };
}

function sigDir(text) {
  if (/down|sell|bear/i.test(text || "")) return { cls: " t-down", icon: "arrowDown" };
  if (/up|buy|bull/i.test(text || "")) return { cls: " t-up", icon: "arrowUp" };
  return { cls: "", icon: "activity" };
}

function sigItem(s) {
  const rank = SIG_RANK[s.strength];
  const hasStrength = rank != null;
  const dots = hasStrength
    ? Array.from({ length: 3 }, (_, i) => '<i class="' + (i < rank ? "on" : "") + '"></i>').join("")
    : "";
  const dir = sigDir(s.tagText);
  const tag = s.tagText
    ? '<span class="tag' + dir.cls + '">' + svgIcon(dir.icon, "sm") + esc(s.tagText) + "</span>"
    : SIG_TAG[s.type] ? SIG_TAG[s.type][0] : '<span class="tag">' + esc(dash(s.type, "signal")) + "</span>";
  const sym = dash(s.symbol || s.asset, "–");
  const strengthLabel = hasStrength ? String(s.strength).charAt(0).toUpperCase() + String(s.strength).slice(1) : "";
  const leftContext = metaLineHtml([
    hasStrength ? '<span class="strength">' + dots + " " + esc(strengthLabel) + "</span>" : "",
    s.age_hours != null ? '<span>' + fmtAgeShort(s.age_hours) + " pool</span>" : "",
  ]);

  return rowCardHtml({
    cls: s.token_address ? "tap sig-row" : "sig-row",
    attr: s.token_address ? ' data-gem-addr="' + esc(s.token_address) + '"' : "",
    title: s.token_address ? "Inspect token details & safety" : "",
    avatar: avatarHtml(s.image, sym),
    titleHtml: '<div class="t1">' + esc(dash(s.asset, "–")) + '<span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: '<div class="sig-tags">' + tag + "</div>" + leftContext,
    numHtml: numInlineHtml(s.price_usd != null ? fmtPrice(s.price_usd) : "", s.change_24h_pct),
    watchHtml: rowWatchBtn(s.token_address, s.symbol || s.asset, s.asset, s.image),
  });
}

function chartSymbols(t) {
  const syms = [];
  if (t?.market?.symbol && Array.isArray(t.market.ohlc) && t.market.ohlc.length) {
    syms.push(t.market.symbol);
  } else {
    syms.push("SOL");
  }
  for (const s of t?.signals || []) {
    if (s.symbol && Array.isArray(s.ohlc) && s.ohlc.length && !syms.includes(s.symbol)) {
      syms.push(s.symbol);
    }
  }
  return syms;
}

function chartPoints(symbol) {
  const t = epCache["trends"] && epCache["trends"].data;
  if (!t) return { points: [] };
  let rows = null;
  if (t.market && t.market.symbol === symbol && Array.isArray(t.market.ohlc)) {
    rows = t.market.ohlc;
  } else if (Array.isArray(t.signals)) {
    const match = t.signals.find((s) => s.symbol === symbol && Array.isArray(s.ohlc) && s.ohlc.length);
    if (match) rows = match.ohlc;
  }
  if (!rows || !rows.length) {
    rows = Array.isArray(t.market?.ohlc) ? t.market.ohlc : Array.isArray(t.ohlc) ? t.ohlc : null;
  }
  if (!rows || !rows.length) return { points: [] };
  return { points: rows.map((c) => ({ t: c[0], o: c[1], h: c[2], l: c[3], c: c[4] })) };
}

function drawCandles(canvas, candles, { height = 200, padR = 54, showTime = true } = {}) {
  if (!canvas || !candles || !candles.length) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 340;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, height);

  const padT = 10, padB = showTime ? 22 : 14, padL = 4;
  let min = Infinity, max = -Infinity;
  for (const c of candles) { min = Math.min(min, c.l); max = Math.max(max, c.h); }
  const range = (max - min) || 1;
  const y = (v) => padT + (1 - (v - min) / range) * (height - padT - padB);
  const n = candles.length;
  const slot = (w - padL - padR) / n;
  const cw = Math.max(3, Math.min(9, slot * 0.56));
  const dec = max >= 100 ? 1 : max >= 1 ? 2 : max >= 0.01 ? 4 : 6;

  ctx.font = "10px 'Geist Mono', monospace";
  ctx.textAlign = "left";
  for (let g = 0; g <= 3; g++) {
    const val = min + (range * g) / 3;
    const yy = y(val);
    ctx.strokeStyle = "rgba(186, 230, 253, 0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, yy);
    ctx.lineTo(w - padR + 6, yy);
    ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("$" + numID(val, dec, dec), w - padR + 10, yy + 3);
  }

  candles.forEach((p, i) => {
    const x = padL + slot * i + slot / 2;
    const up = p.c >= p.o;
    const color = up ? "#22c55e" : "#fb7185";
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

  if (showTime && n > 1) {
    const normMs = (ts) => (ts < 1e12 ? ts * 1000 : ts);
    const spanMs = Math.abs(normMs(candles[n - 1].t) - normMs(candles[0].t));
    const isMultiDay = spanMs > 36 * 3600_000;
    const tickLabel = (ts) => {
      const d = new Date(normMs(ts));
      if (isMultiDay) {
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
      }
      return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    };
    ctx.fillStyle = "#94a3b8";
    ctx.textAlign = "left";
    ctx.fillText(tickLabel(candles[0].t), padL, height - 5);
    ctx.textAlign = "center";
    ctx.fillText(tickLabel(candles[Math.floor(n / 2)].t), padL + slot * (n / 2), height - 5);
    ctx.textAlign = "right";
    ctx.fillText(isMultiDay ? "Today" : "now", padL + slot * n, height - 5);
  }
}

function drawChart() {
  const canvas = $("#ohlc-canvas");
  if (!canvas) return;
  const { points } = chartPoints(state.chartSymbol);
  const statsEl = $("#chart-stats");
  if (!points.length) {
    if (statsEl) statsEl.textContent = "No candle data available for this selection.";
    return;
  }
  drawCandles(canvas, points, { height: 200, padR: 56, showTime: true });
  if (statsEl) {
    const low = Math.min(...points.map((p) => p.l));
    const high = Math.max(...points.map((p) => p.h));
    const first = points[0].o;
    const last = points[points.length - 1].c;
    const pct = first ? ((last - first) / first) * 100 : null;
    statsEl.innerHTML =
      "<span>Low: " + fmtPrice(low) + "</span>" +
      "<span>High: " + fmtPrice(high) + "</span>" +
      "<span>24h move: " + chip(pct) + "</span>";
  }
}

async function loadAlertsView() {
  placeholderIfEmpty($("#alert-root"), 3);
  const t = await ep("trends", "/api/trends", 15000);

  if (!t || !Array.isArray(t.signals)) {
    $("#alert-root").innerHTML = viewErrorHtml(
      "Signal data is temporarily unavailable — please refresh in a moment.",
    );
    dismissSplash();
    return;
  }

  const sigs = t.signals.map(normalizeSignal).sort((a, b) => (SIG_RANK[b.strength] || 0) - (SIG_RANK[a.strength] || 0));
  const syms = chartSymbols(t);
  if (!syms.includes(state.chartSymbol)) state.chartSymbol = syms[0];

  $("#alert-root").innerHTML =
    '<section class="card span-7">' +
      '<div class="chart-head"><h2>' + panelMarkHtml("candlestick", "indigo") + "Price Chart</h2>" +
        '<select id="sym-select" class="sym" aria-label="Pick a coin">' +
        syms.map((s) => '<option value="' + esc(s) + '"' + (s === state.chartSymbol ? " selected" : "") + ">" + esc(s) + "</option>").join("") +
        "</select></div>" +
      '<p class="desc">30-minute OHLC bars from real market history — never price forecasts.</p>' +
      '<div class="chart-wrap"><canvas id="ohlc-canvas"></canvas></div>' +
      '<div class="chart-stats" id="chart-stats"></div>' +
    "</section>" +

    '<section class="card span-5">' +
      '<div class="card-head"><h2>' + panelMarkHtml("layers") + 'Signal Guide</h2><span class="head-badge">' + svgIcon("radar", "sm") + "56% Pool · 44% OHLC</span></div>" +
      '<p class="desc">Signals summarize observed momentum and liquidity turnover from the last 24 hours:</p>' +
      '<ul class="sig-types">' +
        "<li>" + SIG_TAG.momentum[0] + " steady multi-hour buying &amp; selling</li>" +
        "<li>" + SIG_TAG.volume[0] + " high volume turnover vs pool liquidity</li>" +
        "<li>" + SIG_TAG.new[0] + " newly created pool gaining traction</li>" +
      "</ul>" +
    "</section>" +

    '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("radar", "blue") + 'Trend Signals</h2><span class="head-badge">' + svgIcon("activity", "sm") + sigs.length + " tokens</span></div>" +
      '<div class="rows sig-list">' + sigs.map(sigItem).join("") + "</div>" +
    "</section>";

  const sel = $("#sym-select");
  sel.addEventListener("change", () => {
    state.chartSymbol = sel.value;
    drawChart();
  });
  drawChart();
  scheduleCardDepth();
  dismissSplash();
}

/* ---------------- Detail Sheet (Token & NFT) ---------------- */

let sheetOpen = false;
let sheetReturnFocus = null;

function sheetSkel(title) {
  return (
    '<div class="sheet-scroll" style="padding-bottom:20px">' +
      '<div class="sheet-title">' + esc(title) + "</div>" +
      '<div class="skel-line w60"></div><div class="skel-line"></div><div class="skel-line w80"></div>' +
    "</div>"
  );
}

function sheetErrorHtml(title) {
  return (
    '<div class="sheet-scroll" style="padding-bottom:20px">' +
      '<div class="sheet-title">' + esc(title) + "</div>" +
      emptyStateHtml("search", "warn", "Details could not be loaded for this asset.") +
      '<div style="text-align:center;margin-top:8px"><button type="button" class="btn ghost sm" id="sheet-retry">Try again</button></div>' +
    "</div>"
  );
}

function statTile(label, value, iconName = "") {
  if (value == null || value === "" || (typeof value === "number" && Number.isNaN(value))) return "";
  return '<div class="stat"><div class="stat-l">' + (iconName ? svgIcon(iconName, "sm") : "") + esc(label) + "</div>" +
    '<div class="stat-v">' + value + "</div></div>";
}

function gtScoreBadge(score) {
  if (score == null) return "–";
  const s = Math.round(score);
  const cls = s >= 70 ? "f-ok" : s >= 40 ? "f-warn" : "f-bad";
  return '<span class="flag ' + cls + '">' + s + " / 100</span>";
}

function honeypotBadgeHtml(safe) {
  if (!safe) return "Unverified";
  if (safe.is_honeypot === true) return '<span class="flag f-bad">' + svgIcon("flame", "sm") + "Blocked</span>";
  const st = String(safe.honeypot_status || "").trim().toLowerCase();
  if (safe.is_honeypot === false || st === "no" || st === "false" || st === "0") {
    return '<span class="flag f-ok">Clear</span>';
  }
  return "Unverified";
}

function authorityBadgeHtml(flagVal, iconName) {
  if (flagVal === true) return '<span class="flag f-warn">' + svgIcon(iconName, "sm") + "On</span>";
  if (flagVal === false) return '<span class="flag f-ok">Off</span>';
  return "Unverified";
}

function computeSafetyVerdict(d) {
  const safe = d.safety;
  const liq = d.reserve_in_usd != null && Number.isFinite(Number(d.reserve_in_usd)) ? Number(d.reserve_in_usd) : null;
  const vol = d.volume_24h_usd != null && Number.isFinite(Number(d.volume_24h_usd)) ? Number(d.volume_24h_usd) : null;
  const buys = d.buys_24h;
  const sells = d.sells_24h;
  const totalTrades = (buys ?? 0) + (sells ?? 0);
  const thinByRatio = liq != null && vol != null && vol > 0 && (liq / vol) < 0.01;
  const lowLiq = liq != null && liq < 10_000;

  const severe = [];
  const cautions = [];

  if (safe?.is_honeypot === true) severe.push("Token is flagged as a honeypot — selling may be restricted.");
  if (safe?.gt_score != null && safe.gt_score < 40) severe.push("Low GeckoTerminal trust score (" + Math.round(safe.gt_score) + "/100).");
  if (liq != null && liq < 5_000) severe.push("Extremely low pool liquidity (" + fmtUsd(liq) + ").");

  if (safe?.mint_authority === true) cautions.push("New coins can still be created by the issuer (normal for tokenized stocks, risky for memecoins).");
  if (safe?.freeze_authority === true) cautions.push("Issuer can freeze token transfers in wallets.");
  if (safe?.top_10_holders_pct != null && safe.top_10_holders_pct >= 60) {
    cautions.push("Concentrated supply: top 10 wallets hold " + numID(safe.top_10_holders_pct, 1, 1) + "%.");
  }
  if (buys != null && sells != null && totalTrades >= 20 && sells >= buys * 1.8) {
    cautions.push("Heavy selling in the last 24h (" + fmtCompact(sells) + " sells vs " + fmtCompact(buys) + " buys).");
  }
  if ((thinByRatio || lowLiq) && !severe.length) {
    cautions.push("Thin liquidity (" + fmtUsd(liq) + ") relative to 24h trading volume.");
  }

  if (severe.length) {
    return { cls: "v-storm", icon: "alertTriangle", title: "Storm Warning — High Risk Signals", reasons: [...severe, ...cautions] };
  }
  if (cautions.length) {
    return { cls: "v-caution", icon: "shieldAlert", title: "Proceed with Caution", reasons: cautions };
  }

  const missing = [];
  if (!safe) {
    missing.push("On-chain mint, freeze, and holder safety audit is not yet indexed for this token.");
  } else if (safe.mint_authority == null || safe.freeze_authority == null) {
    missing.push("Mint or freeze authority status could not be verified upstream.");
  }
  if (liq == null) {
    missing.push("Active DEX pool liquidity is unavailable — verify pool depth before trading.");
  }
  if (missing.length) {
    return {
      cls: "v-unknown",
      icon: "shieldAlert",
      title: "Insufficient Data — Safety Unverified",
      reasons: missing,
    };
  }

  return {
    cls: "v-clear",
    icon: "shieldCheck",
    title: "Clear Forecast — No Major Red Flags",
    reasons: ["Supply is fixed (no minting), wallets cannot be frozen, and pool liquidity is verified."],
  };
}

function buySellBarHtml(d) {
  const buys = d.buys_24h;
  const sells = d.sells_24h;
  if (buys == null || sells == null || (buys + sells) <= 0) return "";
  const total = buys + sells;
  const buyPct = Math.round((buys / total) * 100);
  const sellPct = 100 - buyPct;
  const tone = buyPct >= 60 ? "Mostly buying" : sellPct >= 60 ? "Heavy selling" : "Balanced";
  return (
    '<div class="pressure-box">' +
      '<div class="pressure-top">' +
        '<span>' + svgIcon("activity", "sm") + "24h Activity: " + tone + "</span>" +
        '<span>' + fmtCompact(buys) + " buys (" + buyPct + "%) · " + fmtCompact(sells) + " sells (" + sellPct + "%)</span>" +
      "</div>" +
      '<div class="pressure-bar" aria-label="24h buy vs sell ratio">' +
        '<span class="pressure-buy" style="width:' + Math.max(4, buyPct) + '%"></span>' +
        '<span class="pressure-sell" style="width:' + Math.max(4, sellPct) + '%"></span>' +
      "</div>" +
    "</div>"
  );
}

function safetyVerdictHtml(d) {
  const v = computeSafetyVerdict(d);
  if (!v) return "";
  return (
    '<div class="verdict ' + v.cls + '">' +
      '<div class="verdict-head">' + svgIcon(v.icon, "md") + esc(v.title) + "</div>" +
      '<ul class="verdict-list">' + v.reasons.map((r) => "<li>" + esc(r) + "</li>").join("") + "</ul>" +
    "</div>"
  );
}

let activeTokenData = null;
let activeSwapQuote = null;
let swapQuoteSeq = 0;

async function refreshInAppSwapQuote() {
  const box = $("#swap-quote-box");
  const input = $("#swap-sol-amount");
  const btn = $("#swap-exec-btn");
  if (!box || !input || !activeTokenData || !activeTokenData.address) return;

  const amt = Number(input.value);
  if (!Number.isFinite(amt) || amt <= 0) {
    activeSwapQuote = null;
    box.innerHTML = '<span>Enter a valid SOL amount (e.g. 0.1).</span>';
    if (btn) btn.disabled = true;
    return;
  }

  const seq = ++swapQuoteSeq;
  activeSwapQuote = null;
  if (btn) btn.disabled = true;
  box.innerHTML = '<span>Fetching live Jupiter route for ' + numID(amt, 0, 4) + ' SOL…</span>';

  const q = await fetchApi(
    "/api/swap/quote?outputMint=" + encodeURIComponent(activeTokenData.address) + "&amountSol=" + encodeURIComponent(amt),
    12000,
  );
  if (seq !== swapQuoteSeq || !$("#swap-quote-box")) return;

  if (!q || !q.quote_response) {
    box.innerHTML = '<span style="color:var(--red-deep)">No liquid swap route found for this amount right now.</span>';
    return;
  }

  activeSwapQuote = q;
  if (btn) btn.disabled = false;

  const sym = esc(dash(activeTokenData.symbol, "TOKEN"));
  const estUi = q.out_ui_amount != null
    ? "~" + fmtBalance(q.out_ui_amount) + " " + sym
    : "~" + fmtCompact(Number(q.out_raw)) + " raw units";
  const routeStr = Array.isArray(q.routes) && q.routes.length ? q.routes.slice(0, 3).join(" → ") : "Jupiter Best Route";
  const impact = Number(q.price_impact_pct || 0);
  const impactStr = impact < 0.01 ? "<0.01%" : numID(impact, 2, 2) + "%";
  const highImpact = impact >= 2;
  const feeTag = q.platform_fee_bps > 0 ? ' · Fee ' + (q.platform_fee_bps / 100).toFixed(2) + "%" : "";

  box.innerHTML =
    '<div class="swap-quote-main">' +
      '<span>You receive</span>' +
      '<span class="swap-quote-out">' + estUi + "</span>" +
    "</div>" +
    '<div class="swap-quote-meta">' +
      '<span>Route: ' + esc(routeStr) + "</span>" +
      '<span>·</span>' +
      '<span style="' + (highImpact ? "color:var(--red-deep);font-weight:700" : "") + '">Impact: ' + impactStr + feeTag + "</span>" +
    "</div>";
}

const debouncedSwapQuote = debounce(refreshInAppSwapQuote, 260);

/* ---------------- Solana Multi-Wallet Connect (Phantom, Solflare, Backpack, OKX) ---------------- */

const SOLANA_WALLETS = [
  {
    id: "phantom",
    name: "Phantom",
    dotColor: "#7c3aed",
    bg: "linear-gradient(135deg,#551BF9,#AB9FF2)",
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.6 8.2C18.1 4.9 15.2 2.5 11.7 2.5c-4.3 0-7.7 3.6-7.7 8 0 5.3 3.2 11 5.9 11 1.3 0 2.1-.9 2.6-1.8.4.8 1.1 1.4 2.1 1.4 1.3 0 2.2-.9 2.6-1.9.4.6 1 .9 1.7.9 1.4 0 2.6-1.7 2.6-4.2 0-3.4-1.2-6.1-2.9-7.7ZM10.2 11.5a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Zm4.1 0a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Z"/></svg>',
    getProvider: () => {
      if (window.phantom?.solana?.isPhantom) return window.phantom.solana;
      if (window.solana?.isPhantom && !window.solana?.isSolflare && !window.solana?.isBackpack) return window.solana;
      return null;
    },
    mobileUrl: () => "https://phantom.app/ul/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin),
    installUrl: "https://phantom.app/download",
  },
  {
    id: "solflare",
    name: "Solflare",
    dotColor: "#f97316",
    bg: "linear-gradient(135deg,#FC7227,#FFB800)",
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5 15.2 8l6.3 1.2-4.4 4.7.9 6.4L12 17.4 6 20.3l.9-6.4L2.5 9.2 8.8 8 12 2.5Z"/></svg>',
    getProvider: () => {
      if (window.solflare?.isSolflare) return window.solflare;
      if (window.solana?.isSolflare) return window.solana;
      return null;
    },
    mobileUrl: () => "https://solflare.com/ul/v1/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin),
    installUrl: "https://solflare.com/download",
  },
  {
    id: "backpack",
    name: "Backpack",
    dotColor: "#e11d48",
    bg: "linear-gradient(135deg,#E33E3F,#FB7185)",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="5" y="7" width="14" height="13" rx="4"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/><path d="M9 13h6"/></svg>',
    getProvider: () => window.backpack?.solana || window.xnft?.solana || (window.solana?.isBackpack ? window.solana : null),
    mobileUrl: () => "https://backpack.app/ul/v1/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin),
    installUrl: "https://backpack.app/downloads",
  },
  {
    id: "okx",
    name: "OKX Wallet",
    dotColor: "#0f172a",
    bg: "linear-gradient(135deg,#0f172a,#334155)",
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="5" height="5" rx="1"/><rect x="15" y="4" width="5" height="5" rx="1"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><rect x="4" y="15" width="5" height="5" rx="1"/><rect x="15" y="15" width="5" height="5" rx="1"/></svg>',
    getProvider: () => window.okxwallet?.solana || null,
    mobileUrl: () => "https://www.okx.com/download?deeplink=" + encodeURIComponent("okx://wallet/dapp/url?dappUrl=" + encodeURIComponent(location.href)),
    installUrl: "https://www.okx.com/web3",
  },
];

let walletModalOpen = false;
let pendingWalletCallback = null;
let pendingWalletFallbackHref = null;
const boundProviders = new WeakSet();

function isMobileDevice() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

function getWalletEntries() {
  const list = SOLANA_WALLETS.map((w) => ({ ...w, provider: w.getProvider() }));
  if (window.solana && !list.some((w) => w.provider === window.solana)) {
    list.unshift({
      id: "injected",
      name: "Browser Solana Wallet",
      dotColor: "#0284c7",
      bg: "linear-gradient(135deg,#0284c7,#14b8a6)",
      svg: svgIcon("wallet"),
      getProvider: () => window.solana,
      provider: window.solana,
      mobileUrl: () => location.href,
      installUrl: "https://solana.com/solana-wallets",
    });
  }
  return list.sort((a, b) => Number(Boolean(b.provider)) - Number(Boolean(a.provider)));
}

function updateTopbarWalletBtn() {
  const btn = $("#topbar-wallet-btn");
  if (!btn) return;
  if (connectedWallet && connectedWallet.address) {
    btn.classList.add("is-connected");
    btn.title = "Connected via " + connectedWallet.name + " (" + connectedWallet.address + ")";
    btn.innerHTML =
      '<span class="w-dot" style="background:' + esc(connectedWallet.dotColor || "#22c55e") + '"></span>' +
      '<span>' + esc(shortAddr(connectedWallet.address)) + "</span>";
  } else {
    btn.classList.remove("is-connected");
    btn.title = "Connect Phantom, Solflare, Backpack, or OKX Wallet";
    btn.innerHTML = svgIcon("wallet", "sm") + '<span id="topbar-wallet-label">Connect</span>';
  }
}

function bindProviderEvents(provider, entry) {
  if (!provider || typeof provider.on !== "function" || boundProviders.has(provider)) return;
  boundProviders.add(provider);
  provider.on("accountChanged", (newPubKey) => {
    if (connectedWallet && connectedWallet.provider === provider) {
      const addr = newPubKey ? newPubKey.toString() : "";
      if (addr && SOLANA_ADDR_RE.test(addr)) {
        connectedWallet.address = addr;
        saveRecentWallet(addr);
        updateTopbarWalletBtn();
        toast("Switched account to " + shortAddr(addr));
        if (state.tab === "portfolio") openWallet(addr);
      } else {
        disconnectSolanaWallet(true);
      }
    }
  });
  provider.on("disconnect", () => {
    if (connectedWallet && connectedWallet.provider === provider) {
      disconnectSolanaWallet(true);
    }
  });
}

async function connectWalletById(walletId, silent = false) {
  const entries = getWalletEntries();
  const entry = entries.find((w) => w.id === walletId);
  if (!entry) return null;
  const provider = entry.getProvider();

  if (!provider) {
    if (silent) return null;
    if (isMobileDevice()) {
      window.location.href = entry.mobileUrl();
      return null;
    }
    toast("Opening " + entry.name + " download page — refresh after installing.");
    window.open(entry.installUrl, "_blank", "noopener");
    return null;
  }

  try {
    let resp;
    if (silent) {
      if (entry.id === "solflare") {
        if (!provider.isConnected || !provider.publicKey) return null;
      } else {
        resp = await provider.connect({ onlyIfTrusted: true });
      }
    } else {
      resp = await provider.connect();
    }
    const pubkey = (resp && resp.publicKey ? resp.publicKey : provider.publicKey)?.toString();
    if (!pubkey || !SOLANA_ADDR_RE.test(pubkey)) {
      if (!silent) toast("Could not read public key from " + entry.name + ".");
      return null;
    }
    connectedWallet = {
      id: entry.id,
      name: entry.name,
      dotColor: entry.dotColor,
      address: pubkey,
      provider,
    };
    try { localStorage.setItem(WALLET_PROVIDER_KEY, entry.id); } catch { /* ignore */ }
    saveRecentWallet(pubkey);
    bindProviderEvents(provider, entry);
    updateTopbarWalletBtn();
    if (!silent) {
      toast(entry.name + " connected (" + shortAddr(pubkey) + ")");
      closeWalletModal();
      if (state.tab === "portfolio" && !state.wallet && !pendingWalletCallback) {
        openWallet(pubkey);
      }
      const cb = pendingWalletCallback;
      pendingWalletCallback = null;
      if (typeof cb === "function") cb(connectedWallet);
    } else if (state.tab === "portfolio" && !state.wallet) {
      $("#portfolio-root").innerHTML = portfolioFormHtml();
    }
    return connectedWallet;
  } catch {
    if (!silent) toast(entry.name + " connection cancelled.");
    return null;
  }
}

async function disconnectSolanaWallet(fromEvent = false) {
  const prev = connectedWallet;
  connectedWallet = null;
  try { localStorage.removeItem(WALLET_PROVIDER_KEY); } catch { /* ignore */ }
  if (!fromEvent && prev?.provider && typeof prev.provider.disconnect === "function") {
    try { await prev.provider.disconnect(); } catch { /* ignore */ }
  }
  updateTopbarWalletBtn();
  closeWalletModal();
  if (state.tab === "portfolio" && !state.wallet) {
    $("#portfolio-root").innerHTML = portfolioFormHtml();
  }
  toast("Wallet disconnected");
}

function renderWalletModalBody(mode = "auto") {
  const body = $("#wallet-modal-body");
  if (!body) return;

  if (connectedWallet && mode !== "pick" && mode !== "switch") {
    body.innerHTML =
      '<div class="wmodal-title">Connected Wallet</div>' +
      '<p class="wmodal-sub">Read-only portfolio radar &amp; Jupiter in-app swap signing.</p>' +
      '<div class="wconn-card">' +
        '<div class="wconn-provider">' + esc(connectedWallet.name) + " · Mainnet</div>" +
        '<div class="wconn-addr">' + esc(connectedWallet.address) + "</div>" +
      "</div>" +
      '<div class="wconn-actions">' +
        '<button type="button" class="btn" id="wmodal-open-pf">' + svgIcon("radar", "sm") + "Inspect My Portfolio &amp; Safety</button>" +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn ghost sm" style="flex:1" data-copy-addr="' + esc(connectedWallet.address) + '">' + svgIcon("copy", "sm") + "Copy Address</button>" +
          '<button type="button" class="btn ghost sm" style="flex:1" id="wmodal-switch">' + svgIcon("swap", "sm") + "Switch Wallet</button>" +
        "</div>" +
        '<button type="button" class="btn ghost sm" id="wmodal-disconnect" style="color:var(--red-deep)">Disconnect</button>' +
      "</div>";
    return;
  }

  const mobile = isMobileDevice();
  const entries = getWalletEntries();
  const rows = entries.map((w) => {
    const detected = Boolean(w.provider);
    const badgeCls = detected ? "is-detected" : (mobile ? "is-deeplink" : "");
    const badgeTxt = detected ? "Detected" : (mobile ? "Open App ↗" : "Install ↗");
    const desc = detected
      ? "Ready to connect in browser"
      : (mobile ? "Open in " + w.name + " app" : "Browser extension & mobile wallet");
    return (
      '<button type="button" class="wopt" data-connect-wallet-id="' + esc(w.id) + '">' +
        '<span class="wopt-ico" style="background:' + w.bg + '">' + w.svg + "</span>" +
        '<span class="wopt-meta">' +
          '<div class="wopt-name">' + esc(w.name) + "</div>" +
          '<div class="wopt-desc">' + esc(desc) + "</div>" +
        "</span>" +
        '<span class="wopt-badge' + (badgeCls ? " " + badgeCls : "") + '">' + badgeTxt + "</span>" +
      "</button>"
    );
  }).join("");

  const fallbackBtn = pendingWalletFallbackHref
    ? '<a class="btn ghost sm" style="margin-top:10px;width:100%;justify-content:center" href="' + esc(pendingWalletFallbackHref) + '" target="_blank" rel="noopener">' + svgIcon("external", "sm") + "Or swap directly on Jupiter (jup.ag)</a>"
    : "";

  body.innerHTML =
    '<div class="wmodal-title">Connect Solana Wallet</div>' +
    '<p class="wmodal-sub">Connect Phantom, Solflare, Backpack, or OKX for instant Wallet Radar &amp; In-App Jupiter Swaps.</p>' +
    '<div class="wopt-list">' + rows + "</div>" +
    fallbackBtn;
}

function openWalletModal({ mode = "auto", onConnected = null, fallbackHref = null } = {}) {
  pendingWalletCallback = onConnected;
  pendingWalletFallbackHref = fallbackHref;
  renderWalletModalBody(mode);
  const bd = $("#wallet-backdrop");
  const md = $("#wallet-modal");
  if (!bd || !md) return;
  walletModalOpen = true;
  bd.hidden = false;
  md.hidden = false;
  requestAnimationFrame(() => {
    bd.classList.add("show");
    md.classList.add("show");
  });
}

function closeWalletModal() {
  if (!walletModalOpen) return;
  walletModalOpen = false;
  pendingWalletFallbackHref = null;
  const bd = $("#wallet-backdrop");
  const md = $("#wallet-modal");
  if (bd) bd.classList.remove("show");
  if (md) md.classList.remove("show");
  setTimeout(() => {
    if (!walletModalOpen) {
      if (bd) bd.hidden = true;
      if (md) md.hidden = true;
    }
  }, 240);
}

function uint8ToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function executeInAppSwap() {
  if (!activeTokenData || !activeTokenData.address) return;
  const jupFallback = "https://jup.ag/swap/SOL-" + encodeURIComponent(activeTokenData.address);
  if (!activeSwapQuote || !activeSwapQuote.quote_response) {
    toast("Wait for live swap quote first.");
    return;
  }

  if (!connectedWallet || !connectedWallet.provider) {
    openWalletModal({
      mode: "pick",
      fallbackHref: jupFallback,
      onConnected: () => executeInAppSwap(),
    });
    return;
  }

  const provider = connectedWallet.provider;
  const pubkey = connectedWallet.address;
  const btn = $("#swap-exec-btn");
  const origHtml = btn ? btn.innerHTML : "";
  try {
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = "Building Jupiter transaction…";
    }
    const buildRes = await fetch("/api/swap/tx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userPublicKey: pubkey,
        quoteResponse: activeSwapQuote.quote_response,
      }),
    });
    const buildJson = await buildRes.json().catch(() => null);
    if (!buildRes.ok || !buildJson?.swap_transaction) {
      throw new Error(buildJson?.error?.message || "Could not build swap transaction.");
    }

    if (btn) btn.innerHTML = "Confirm in " + esc(connectedWallet.name) + "…";
    const rawBytes = Uint8Array.from(atob(buildJson.swap_transaction), (c) => c.charCodeAt(0));
    const vtx = window.solanaWeb3?.VersionedTransaction
      ? window.solanaWeb3.VersionedTransaction.deserialize(rawBytes)
      : null;

    let signature = null;
    if (vtx && typeof provider.signAndSendTransaction === "function") {
      try {
        const signed = await provider.signAndSendTransaction(vtx);
        signature = signed?.signature || signed;
      } catch (signErr) {
        if (/reject|cancel|denied/i.test(signErr?.message || "")) throw signErr;
      }
    }
    if (!signature && vtx && typeof provider.signTransaction === "function") {
      const signedTx = await provider.signTransaction(vtx);
      const signedB64 = uint8ToBase64(signedTx.serialize());
      if (btn) btn.innerHTML = "Broadcasting to Solana…";
      const sendRes = await fetch("/api/swap/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signedTransaction: signedB64 }),
      });
      const sendJson = await sendRes.json().catch(() => null);
      if (!sendRes.ok || !sendJson?.signature) {
        throw new Error(sendJson?.error?.message || "Solana RPC broadcast failed.");
      }
      signature = sendJson.signature;
    }
    if (!signature) {
      toast("Opening Jupiter to finalize signature…");
      window.open(jupFallback, "_blank", "noopener");
      return;
    }

    toast("Swap submitted via " + connectedWallet.name + "!");
    const box = $("#swap-quote-box");
    if (box) {
      box.innerHTML +=
        '<div style="margin-top:4px"><a href="https://solscan.io/tx/' + esc(String(signature)) + '" target="_blank" rel="noopener" style="color:var(--blue);font-weight:700">View transaction on Solscan →</a></div>';
    }
  } catch (err) {
    toast(err?.message || "Swap cancelled or failed.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

function tokenDetailHtml(d) {
  activeTokenData = d;
  setShareTouchIcon(d.address ? "/share/icon/token/" + encodeURIComponent(d.address) + ".png" : DEFAULT_TOUCH_ICON_HREF);
  const name = esc(dash(d.name, "–"));
  const sym = esc(dash(d.symbol, "–"));
  const links = d.links || {};
  const watched = isWatchlisted(d.address);
  const jupUrl = d.address !== "So11111111111111111111111111111111111111112"
    ? "https://jup.ag/swap/SOL-" + encodeURIComponent(d.address)
    : null;

  const metaPills = [
    d.age_hours != null ? '<span class="mpill" title="Pool age">' + svgIcon("clock", "sm") + fmtAgeShort(d.age_hours) + "</span>" : "",
    d.holders != null ? '<span class="mpill" title="Token holders">' + svgIcon("users", "sm") + fmtCompact(d.holders) + "</span>" : "",
    d.dex ? '<span class="mpill" title="DEX">' + svgIcon("pool", "sm") + esc(d.dex) + "</span>" : "",
    d.reserve_in_usd != null ? '<span class="mpill" title="Pool liquidity">' + svgIcon("droplet", "sm") + fmtUsd(d.reserve_in_usd) + " liq</span>" : "",
  ].filter(Boolean).join("");

  const pnlTiles = d.pnl
    ? statTile("Closed profit", '<span class="pnl ' + ((d.pnl.realized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(d.pnl.realized_pnl_usd) + "</span>") +
      statTile("Open profit", '<span class="pnl ' + ((d.pnl.unrealized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(d.pnl.unrealized_pnl_usd) + "</span>") +
      (d.pnl.avg_buy_price != null ? statTile("Avg buy", fmtPrice(d.pnl.avg_buy_price)) : "") +
      (d.pnl.buy_count != null ? statTile("Buys / Sells", numID(d.pnl.buy_count, 0, 0) + " / " + numID(d.pnl.sell_count || 0, 0, 0)) : "")
    : "";

  const safe = d.safety;
  const verdictBlock = safetyVerdictHtml(d);
  const pressureBlock = buySellBarHtml(d);
  const safetyRows = (safe || verdictBlock || pressureBlock)
    ? '<div class="dl-sec"><div class="dl-sec-h">' + svgIcon("shieldCheck", "sm") + "Safety &amp; Trade Check</div>" +
      verdictBlock +
      pressureBlock +
      (safe
        ? '<div class="dl-grid">' +
            (safe.gt_score != null ? statTile("Trust score", gtScoreBadge(safe.gt_score)) : "") +
            statTile("New minting", authorityBadgeHtml(safe.mint_authority, "key")) +
            statTile("Wallet freeze", authorityBadgeHtml(safe.freeze_authority, "lock")) +
            statTile("Honeypot check", honeypotBadgeHtml(safe)) +
            (safe.top_10_holders_pct != null ? statTile("Top 10 wallets", numID(safe.top_10_holders_pct, 1, 1) + "%") : "") +
            (safe.developer_holding_percentage != null ? statTile("Creator holds", numID(safe.developer_holding_percentage, 1, 1) + "%") : "") +
          "</div>"
        : "") +
      "</div>"
    : "";

  const rwaLine = d.rwa
    ? '<div class="dl-row" style="margin-top:8px"><span class="stat-l">' + svgIcon("layers", "sm") + 'Asset Issuer</span><span class="stat-v"><span class="flag f-rwa">RWA · ' + esc(dash(d.rwa.issuer, d.rwa.name)) + "</span></span></div>"
    : "";

  const isNativeSol = d.address === "So11111111111111111111111111111111111111112" || d.address === "11111111111111111111111111111111";
  const blinkUrl = location.origin + "/blink/" + d.address;
  const verdictObj = computeSafetyVerdict(d);
  const shareTitle = (d.name || d.symbol || "Token") + " (" + (d.symbol || "SOL") + ") · CoinCast";
  const shareSummary = (d.name || d.symbol || "Token") + " (" + (d.symbol || "?") + ") — " +
    (verdictObj ? verdictObj.title : "Safety Check") +
    (d.price_usd != null ? " · " + fmtPrice(d.price_usd) : "") +
    (d.reserve_in_usd != null ? " · Liq " + fmtUsd(d.reserve_in_usd) : "");
  const blockedSwap = Boolean(d.safety && d.safety.is_honeypot === true);
  const swapWarnMsg = verdictObj && verdictObj.cls === "v-storm"
    ? "High-risk safety flags detected below. Double-check liquidity and authorities before swapping."
    : (verdictObj && verdictObj.cls === "v-unknown"
      ? "Safety or liquidity data is incomplete for this token. Verify the contract on Solscan before swapping."
      : (verdictObj && verdictObj.cls === "v-caution"
        ? "Caution flags detected on this token. Review the safety breakdown below before swapping."
        : ""));

  const swapPanelHtml = !isNativeSol
    ? '<div id="inapp-swap-panel" class="swap-panel" hidden>' +
        '<div class="swap-head">' +
          '<span>' + svgIcon("swap", "sm") + "Instant Swap · Routed by Jupiter</span>" +
          '<span class="mpill">1% max slippage</span>' +
        "</div>" +
        (swapWarnMsg
          ? '<div class="swap-warn">' + svgIcon("alertTriangle", "sm") + "<span>" + esc(swapWarnMsg) + "</span></div>"
          : "") +
        (blockedSwap
          ? '<div class="swap-warn">' + svgIcon("flame", "sm") + "<span>Swap disabled in CoinCast because honeypot risk was flagged for this token.</span></div>"
          : '<div class="swap-input-row">' +
              '<div class="swap-field">' +
                '<input type="number" id="swap-sol-amount" value="0.1" min="0.001" max="100" step="any" inputmode="decimal" aria-label="Amount in SOL">' +
                '<span class="swap-unit">SOL</span>' +
              "</div>" +
              '<div class="swap-presets">' +
                '<button type="button" class="preset-btn is-on" data-swap-amt="0.1">0.1</button>' +
                '<button type="button" class="preset-btn" data-swap-amt="0.5">0.5</button>' +
                '<button type="button" class="preset-btn" data-swap-amt="1">1 SOL</button>' +
              "</div>" +
            "</div>" +
            '<div id="swap-quote-box" class="swap-quote"><span>Enter SOL amount to preview Jupiter route…</span></div>' +
            '<button type="button" id="swap-exec-btn" class="btn swap-submit" disabled>' + svgIcon("wallet", "sm") + "Sign &amp; Swap " + sym + "</button>") +
      "</div>"
    : "";

  const linkBtn = (href, icon, txt) =>
    href ? '<a class="dl-link" href="' + esc(href) + '" target="_blank" rel="noopener">' + svgIcon(icon, "sm") + txt + "</a>" : "";

  return (
    '<div class="sheet-scroll">' +
      '<div class="sheet-title">' + name + ' <span class="t1-sub">' + sym + "</span></div>" +
      '<div class="dl-head">' + avatarHtml(d.logo, sym, "big") +
        '<div class="dl-name"><div class="mpills">' + (metaPills || '<span class="mpill">Solana SPL</span>') + "</div></div></div>" +
      '<div class="dl-grid">' +
        statTile("Price", fmtPrice(d.price_usd)) +
        statTile("24h Change", d.change_24h_pct != null ? chip(d.change_24h_pct) : null) +
        statTile("Full value (FDV)", fmtUsd(d.fdv_usd), "layers") +
        statTile("24h Volume", fmtUsd(d.volume_24h_usd), "activity") +
        statTile("Market Cap", fmtUsd(d.market_cap_usd)) +
        pnlTiles +
      "</div>" +
      rwaLine +
      safetyRows +
      '<div id="sheet-chart-slot"></div>' +
      '<div class="dl-links">' +
        '<button type="button" class="dl-link" data-copy-addr="' + esc(d.address) + '">' + svgIcon("copy", "sm") + "Copy Mint</button>" +
        linkBtn(jupUrl, "swap", "Jupiter") +
        linkBtn(links.solscan, "external", "Solscan") +
        linkBtn(links.geckoterminal, "external", "GeckoTerminal") +
        linkBtn(links.coingecko, "external", "CoinGecko") +
        linkBtn(links.website, "globe", "Website") +
        linkBtn(links.twitter, "xLogo", "X") +
      "</div>" +
      '<p class="fine mono">Mint: ' + shortAddr(d.address) + "</p>" +
      swapPanelHtml +
    "</div>" +
    '<div class="sheet-actions">' +
      (!isNativeSol
        ? '<button type="button" id="swap-panel-toggle" class="btn sm">' + svgIcon("swap", "sm") + "Swap in App</button>"
        : "") +
      '<button type="button" id="watch-toggle" class="btn ghost sm' + (watched ? " is-active" : "") + '">' +
        svgIcon(watched ? "bookmarkFill" : "bookmark", "sm") + (watched ? "Saved" : "Save") +
      "</button>" +
      '<button type="button" id="token-share-btn" class="btn ghost sm" data-share-url="' + esc(blinkUrl) + '" data-share-title="' + esc(shareTitle) + '" data-share-text="' + esc(shareSummary) + '" data-share-msg="Token link copied — paste anywhere (WA, X, Telegram, Discord)">' +
        svgIcon("share", "sm") + "Share Link" +
      "</button>" +
    "</div>"
  );
}

function nftDetailHtml(d) {
  setShareTouchIcon(d.id ? "/share/icon/nft/" + encodeURIComponent(d.id) + ".png" : DEFAULT_TOUCH_ICON_HREF);
  activeTokenData = {
    kind: "nft",
    id: d.id,
    name: d.name,
    symbol: d.symbol || d.name,
    logo: d.image,
    floor_price_usd: d.floor_price_usd,
    volume_24h_usd: d.volume_24h_usd,
    market_cap_usd: d.market_cap_usd,
  };
  const watched = isWatchlisted("nft:" + d.id);
  const name = esc(dash(d.name, "–"));
  const sym = d.symbol ? ' <span class="t1-sub">' + esc(d.symbol) + "</span>" : "";
  const nativeLine = d.floor_price_native != null ? " · " + numID(d.floor_price_native, 2, 3) + " SOL" : "";
  const nftShareUrl = location.origin + "/share/nft/" + encodeURIComponent(d.id);
  const nftShareText = (d.name || "Solana NFT") +
    (d.floor_price_usd != null ? " · Floor " + fmtUsd(d.floor_price_usd) : "") +
    (d.volume_24h_usd != null ? " · 24h Vol " + fmtUsd(d.volume_24h_usd) : "") +
    " on CoinCast";
  return (
    '<div class="sheet-scroll">' +
      '<div class="sheet-title">' + name + sym + "</div>" +
      '<div class="dl-head">' + avatarHtml(d.image, dash(d.name, "?"), "nft big") +
        '<div class="dl-name"><div class="mpills"><span class="mpill">' + svgIcon("grid", "sm") + "Solana NFT Collection</span></div></div></div>" +
      '<div class="dl-grid">' +
        statTile("Floor Price", fmtUsd(d.floor_price_usd) + (nativeLine ? "<small>" + nativeLine + "</small>" : ""), "tag") +
        statTile("24h Volume", fmtUsd(d.volume_24h_usd), "activity") +
        statTile("Market Cap", fmtUsd(d.market_cap_usd), "layers") +
        statTile("Owners", d.owners != null ? fmtCompact(d.owners) : null, "users") +
        statTile("Total Works", d.total_supply != null ? fmtCompact(d.total_supply) : null, "grid") +
      "</div>" +
    "</div>" +
    '<div class="sheet-actions">' +
      '<button type="button" id="watch-toggle" class="btn ghost sm' + (watched ? " is-active" : "") + '">' +
        svgIcon(watched ? "bookmarkFill" : "bookmark", "sm") + (watched ? "Saved" : "Save") +
      "</button>" +
      '<button type="button" id="nft-share-btn" class="btn ghost sm" data-share-url="' + esc(nftShareUrl) + '" data-share-title="' + esc((d.name || "Solana NFT") + " · CoinCast") + '" data-share-text="' + esc(nftShareText) + '" data-share-msg="NFT link copied — paste anywhere to share">' +
        svgIcon("share", "sm") + "Share Link" +
      "</button>" +
      '<a class="btn ghost sm" href="https://www.coingecko.com/en/nft/' + esc(d.id) + '" target="_blank" rel="noopener">' + svgIcon("external", "sm") + "CoinGecko</a>" +
    "</div>"
  );
}

function openSheet() {
  if (sheetOpen) return;
  sheetOpen = true;
  sheetReturnFocus = document.activeElement;
  $("#sheet-backdrop").hidden = false;
  $("#sheet").hidden = false;
  requestAnimationFrame(() => {
    $("#sheet-backdrop").classList.add("show");
    $("#sheet").classList.add("show");
  });
  $("#sheet-close").focus();
}

function closeSheet() {
  if (!sheetOpen) return;
  sheetOpen = false;
  setShareTouchIcon(DEFAULT_TOUCH_ICON_HREF);
  $("#sheet").classList.remove("show");
  $("#sheet-backdrop").classList.remove("show");
  setTimeout(() => {
    $("#sheet").hidden = true;
    $("#sheet-backdrop").hidden = true;
    $("#sheet-body").innerHTML = "";
  }, 340);
  if (sheetReturnFocus && sheetReturnFocus.focus) sheetReturnFocus.focus();
  sheetReturnFocus = null;
}

async function openTokenDetail(addr) {
  $("#sheet-body").innerHTML = sheetSkel("Token Details");
  openSheet();
  const live = await fetchApi("/api/token/" + encodeURIComponent(addr), 20000);
  if (!sheetOpen) return;
  if (!live) {
    $("#sheet-body").innerHTML = sheetErrorHtml("Token Details");
    const retry = $("#sheet-retry");
    if (retry) retry.addEventListener("click", () => openTokenDetail(addr));
    return;
  }

  const ctx = pfContext || {};
  const pnl = ctx.pnlByAddr && ctx.pnlByAddr[addr];
  const safe = (ctx.safetyByAddr && ctx.safetyByAddr[addr]) || live.safety;
  const rwa = ctx.rwaByAddr && ctx.rwaByAddr[addr];
  $("#sheet-body").innerHTML = tokenDetailHtml({ ...live, pnl, safety: safe, rwa });

  const chartLive = await fetchApi("/api/token/" + encodeURIComponent(addr) + "/chart", 15000);
  if (sheetOpen && chartLive && Array.isArray(chartLive.candles) && chartLive.candles.length) {
    const pts = chartLive.candles
      .map((c) => ({ t: c[0] < 1e12 ? c[0] * 1000 : c[0], o: c[1], h: c[2], l: c[3], c: c[4] }))
      .sort((a, b) => a.t - b.t);
    const low = Math.min(...pts.map((p) => p.l));
    const high = Math.max(...pts.map((p) => p.h));
    const first = pts[0].o;
    const last = pts[pts.length - 1].c;
    const pct = first ? ((last - first) / first) * 100 : null;

    const sec = document.createElement("div");
    sec.className = "dl-sec";
    sec.innerHTML =
      '<div class="dl-sec-h">' + svgIcon("activity", "sm") + "Price · Last 7 Days</div>" +
      '<div class="chart-wrap mini"><canvas id="token-chart-canvas"></canvas></div>' +
      '<div class="chart-stats"><span>Low: ' + fmtPrice(low) + "</span><span>High: " + fmtPrice(high) + "</span><span>7d: " + chip(pct) + "</span></div>";
    const slot = $("#sheet-chart-slot") || $(".sheet-scroll") || $("#sheet-body");
    slot.appendChild(sec);
    requestAnimationFrame(() => drawCandles($("#token-chart-canvas"), pts, { height: 145, padR: 46, showTime: true }));
  }
}

function coinDetailHtml(d) {
  const cid = String(d.id || "").toLowerCase();
  setShareTouchIcon(cid ? "/share/icon/coin/" + encodeURIComponent(cid) + ".png" : DEFAULT_TOUCH_ICON_HREF);
  activeTokenData = {
    kind: "coin",
    id: cid,
    name: d.name,
    symbol: d.symbol || cid.toUpperCase(),
    logo: d.logo,
    rank: d.rank,
    price_usd: d.price_usd,
    change_24h_pct: d.change_24h_pct,
    market_cap_usd: d.market_cap_usd,
  };
  const watched = isWatchlisted("coin:" + cid);
  const name = esc(dash(d.name, "–"));
  const sym = esc(dash(d.symbol, "–"));
  const links = d.links || {};
  const shareUrl = location.origin + "/share/coin/" + encodeURIComponent(cid);
  const shareTitle = (d.name || sym) + " (" + sym + ") · CoinCast";
  const shareText = (d.name || sym) + " (" + sym + ")" +
    (d.rank != null ? " #" + d.rank : "") +
    (d.price_usd != null ? " · " + fmtPrice(d.price_usd) : "") +
    (d.market_cap_usd != null ? " · MCap " + fmtUsd(d.market_cap_usd) : "") +
    " on CoinCast";

  const pills = [
    d.rank != null ? '<span class="mpill">#' + d.rank + " Global</span>" : "",
    d.category ? '<span class="mpill">' + esc(d.category) + "</span>" : "",
    d.is_solana_spotlight
      ? '<span class="mpill sol-spot">' + solMonoSvgHtml() + "Solana Spotlight</span>"
      : '<span class="mpill">' + svgIcon("globe", "sm") + "Global Market</span>",
  ].filter(Boolean).join("");

  let rangeBar = "";
  if (d.low_24h_usd != null && d.high_24h_usd != null && d.high_24h_usd > d.low_24h_usd && d.price_usd != null) {
    const pos = Math.max(3, Math.min(97, ((d.price_usd - d.low_24h_usd) / (d.high_24h_usd - d.low_24h_usd)) * 100));
    rangeBar =
      '<div class="range-box">' +
        '<div class="range-top">' +
          "<span>24h Low: " + fmtPrice(d.low_24h_usd) + "</span>" +
          "<span>24h High: " + fmtPrice(d.high_24h_usd) + "</span>" +
        "</div>" +
        '<div class="range-track"><i class="range-dot" style="left:' + pos.toFixed(1) + '%"></i></div>' +
      "</div>";
  }

  const athValue = d.ath_usd != null
    ? fmtPrice(d.ath_usd) + (d.ath_change_pct != null ? "<small>(" + chipText(d.ath_change_pct) + ")</small>" : "")
    : null;
  const supplyVal = d.circulating_supply != null
    ? fmtCompact(d.circulating_supply) + " " + sym + (d.max_supply != null ? "<small>/ " + fmtCompact(d.max_supply) + "</small>" : "")
    : null;

  const canInspectSolSpl = Boolean(d.solana_address && cid !== "solana" && cid !== "wrapped-solana");
  const linkBtn = (href, icon, txt) =>
    href ? '<a class="dl-link" href="' + esc(href) + '" target="_blank" rel="noopener">' + svgIcon(icon, "sm") + txt + "</a>" : "";

  const extLinks = [
    linkBtn(links.coingecko, "external", "CoinGecko"),
    linkBtn(links.website, "globe", "Website"),
    linkBtn(links.twitter, "xLogo", "X"),
    linkBtn(links.explorer, "external", "Explorer"),
  ].filter(Boolean).join("");

  return (
    '<div class="sheet-scroll">' +
      '<div class="sheet-title">' + name + ' <span class="t1-sub">' + sym + "</span></div>" +
      '<div class="dl-head">' + avatarHtml(d.logo, sym, "big") +
        '<div class="dl-name"><div class="mpills">' + pills + "</div></div></div>" +
      rangeBar +
      '<div class="dl-grid">' +
        statTile("Price", fmtPrice(d.price_usd)) +
        statTile("24h Change", d.change_24h_pct != null ? chip(d.change_24h_pct) : null) +
        statTile("7d Change", d.change_7d_pct != null ? chip(d.change_7d_pct) : null) +
        statTile("Market Cap", fmtUsd(d.market_cap_usd), "layers") +
        statTile("24h Volume", fmtUsd(d.volume_24h_usd), "activity") +
        statTile("Full value (FDV)", fmtUsd(d.fdv_usd)) +
        statTile("All-Time High", athValue) +
        statTile("Circulating Supply", supplyVal) +
      "</div>" +
      '<div id="sheet-chart-slot"></div>' +
      (extLinks ? '<div class="dl-links">' + extLinks + "</div>" : "") +
    "</div>" +
    '<div class="sheet-actions">' +
      (canInspectSolSpl
        ? '<button type="button" class="btn sm" data-gem-addr="' + esc(d.solana_address) + '">' + svgIcon("swap", "sm") + "Solana SPL &amp; Swap</button>"
        : "") +
      '<button type="button" id="watch-toggle" class="btn ghost sm' + (watched ? " is-active" : "") + '">' +
        svgIcon(watched ? "bookmarkFill" : "bookmark", "sm") + (watched ? "Saved" : "Save") +
      "</button>" +
      '<button type="button" id="coin-share-btn" class="btn ghost sm" data-share-url="' + esc(shareUrl) + '" data-share-title="' + esc(shareTitle) + '" data-share-text="' + esc(shareText) + '" data-share-msg="Coin link copied — paste anywhere to share">' +
        svgIcon("share", "sm") + "Share Link" +
      "</button>" +
    "</div>"
  );
}

async function openCoinDetail(id) {
  const cid = String(id || "").trim().toLowerCase();
  if (!COIN_ID_RE.test(cid)) return;
  $("#sheet-body").innerHTML = sheetSkel("Market Overview");
  openSheet();
  const live = await fetchApi("/api/coin/" + encodeURIComponent(cid), 20000);
  if (!sheetOpen) return;
  if (!live) {
    $("#sheet-body").innerHTML = sheetErrorHtml("Market Overview");
    const retry = $("#sheet-retry");
    if (retry) retry.addEventListener("click", () => openCoinDetail(cid));
    return;
  }
  $("#sheet-body").innerHTML = coinDetailHtml(live);

  const chartLive = await fetchApi("/api/coin/" + encodeURIComponent(cid) + "/chart", 15000);
  if (sheetOpen && chartLive && Array.isArray(chartLive.candles) && chartLive.candles.length) {
    const pts = chartLive.candles
      .map((c) => ({ t: c[0] < 1e12 ? c[0] * 1000 : c[0], o: c[1], h: c[2], l: c[3], c: c[4] }))
      .sort((a, b) => a.t - b.t);
    const low = Math.min(...pts.map((p) => p.l));
    const high = Math.max(...pts.map((p) => p.h));
    const first = pts[0].o;
    const last = pts[pts.length - 1].c;
    const pct = first ? ((last - first) / first) * 100 : null;

    const sec = document.createElement("div");
    sec.className = "dl-sec";
    sec.innerHTML =
      '<div class="dl-sec-h">' + svgIcon("activity", "sm") + "Price · Last 7 Days (CoinGecko OHLC)</div>" +
      '<div class="chart-wrap mini"><canvas id="coin-chart-canvas"></canvas></div>' +
      '<div class="chart-stats"><span>Low: ' + fmtPrice(low) + "</span><span>High: " + fmtPrice(high) + "</span><span>7d: " + chip(pct) + "</span></div>";
    const slot = $("#sheet-chart-slot") || $(".sheet-scroll") || $("#sheet-body");
    slot.appendChild(sec);
    requestAnimationFrame(() => drawCandles($("#coin-chart-canvas"), pts, { height: 145, padR: 50, showTime: true }));
  }
}

async function openNftDetail(id) {
  $("#sheet-body").innerHTML = sheetSkel("Collection Details");
  openSheet();
  const live = await fetchApi("/api/nfts/" + encodeURIComponent(id), 20000);
  if (!sheetOpen) return;
  if (live) {
    $("#sheet-body").innerHTML = nftDetailHtml(live);
  } else {
    $("#sheet-body").innerHTML = sheetErrorHtml("Collection Details");
    const retry = $("#sheet-retry");
    if (retry) retry.addEventListener("click", () => openNftDetail(id));
  }
}

/* ---------------- Navigation & Events ---------------- */

const state = { tab: "home", wallet: null, chartSymbol: "SOL", marketScope: "solana" };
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
  toastTimer = setTimeout(() => t.classList.remove("show"), 3000);
}

function openWallet(addr) {
  const trimmed = String(addr || "").trim();
  if (!SOLANA_ADDR_RE.test(trimmed)) {
    toast("Enter a valid Solana address (32–44 base58 chars).");
    return;
  }
  state.wallet = trimmed;
  showDustHoldings = false;
  if (state.tab !== "portfolio") switchTab("portfolio");
  else loadPortfolioView();
}

function bindEvents() {
  $$(".tabbar button").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  document.addEventListener("click", (e) => {
    const weatherDayBtn = e.target.closest("[data-weather-date]");
    if (weatherDayBtn) {
      const picked = weatherDayBtn.dataset.weatherDate;
      const todayUtcStr = new Date().toISOString().slice(0, 10);
      selectedWeatherDate = (!picked || picked === todayUtcStr || picked === selectedWeatherDate) ? null : picked;
      const gr = epCache["greed"] && epCache["greed"].data;
      const card = $("#weather-hero-card");
      if (gr && card) {
        card.outerHTML = weatherHeroHtml(gr);
        scheduleCardDepth();
      }
      return;
    }

    if (e.target.closest("#weather-reset-today")) {
      selectedWeatherDate = null;
      const gr = epCache["greed"] && epCache["greed"].data;
      const card = $("#weather-hero-card");
      if (gr && card) {
        card.outerHTML = weatherHeroHtml(gr);
        scheduleCardDepth();
      }
      return;
    }

    const swapToggleBtn = e.target.closest("#swap-panel-toggle");
    if (swapToggleBtn) {
      const panel = $("#inapp-swap-panel");
      if (panel) {
        panel.hidden = !panel.hidden;
        swapToggleBtn.classList.toggle("is-active", !panel.hidden);
        if (!panel.hidden) {
          refreshInAppSwapQuote();
          requestAnimationFrame(() => {
            panel.scrollIntoView({ behavior: "smooth", block: "end" });
          });
        }
      }
      return;
    }

    const swapAmtBtn = e.target.closest("[data-swap-amt]");
    if (swapAmtBtn) {
      const input = $("#swap-sol-amount");
      if (input) {
        input.value = swapAmtBtn.dataset.swapAmt;
        $$("[data-swap-amt]").forEach((b) => b.classList.toggle("is-on", b === swapAmtBtn));
        refreshInAppSwapQuote();
      }
      return;
    }

    if (e.target.closest("#swap-exec-btn")) {
      executeInAppSwap();
      return;
    }

    const alertToggleBtn = e.target.closest("#watch-alert-toggle");
    if (alertToggleBtn) {
      const cur = getWatchAlertPrefs();
      const next = { ...cur, enabled: !cur.enabled };
      setWatchAlertPrefs(next);
      if (next.enabled && "Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
      toast(next.enabled
        ? "Watchlist Alerts ON (±" + next.thresholdPct + "% move or >20% liq drop)"
        : "Watchlist Alerts paused");
      refreshWatchlistBox();
      return;
    }

    const watchBtn = e.target.closest("#watch-toggle");
    if (watchBtn && activeTokenData) {
      const added = toggleWatchlistItem(activeTokenData);
      syncWatchButtons(watchItemKey(activeTokenData), added);
      toast(added ? "Saved to Watchlist" : "Removed from Watchlist");
      refreshWatchlistBox();
      return;
    }

    const rowWatchEl = e.target.closest("[data-watch-key]");
    if (rowWatchEl) {
      const key = rowWatchEl.dataset.watchKey;
      const meta = watchMetaRegistry[key] || normalizeWatchItem(key);
      if (meta) {
        const added = toggleWatchlistItem(meta);
        syncWatchButtons(key, added);
        toast(added ? "Saved to Watchlist" : "Removed from Watchlist");
        refreshWatchlistBox();
      }
      return;
    }

    const scopeBtn = e.target.closest("[data-market-scope]");
    if (scopeBtn) {
      const nextScope = scopeBtn.dataset.marketScope === "global" ? "global" : "solana";
      if (state.marketScope !== nextScope) {
        state.marketScope = nextScope;
        loadMarket();
      }
      return;
    }

    const moreBtn = e.target.closest("[data-market-more]");
    if (moreBtn) {
      const key = moreBtn.dataset.marketMore;
      if (key && key in marketExpanded) {
        marketExpanded[key] = !marketExpanded[key];
        if (state.marketScope === "global" && lastGlobalMarketState) {
          renderGlobalMarketCards(lastGlobalMarketState);
        } else if (lastMarketState) {
          renderMarketCards(lastMarketState.v, lastMarketState.gemsAll, lastMarketState.nftsAll);
        }
      }
      return;
    }

    const shareBtn = e.target.closest("[data-share-url]");
    if (shareBtn) {
      shareUniversal({
        url: shareBtn.dataset.shareUrl,
        title: shareBtn.dataset.shareTitle,
        text: shareBtn.dataset.shareText,
        copyValue: shareBtn.dataset.shareCopy,
        okMsg: shareBtn.dataset.shareMsg,
      });
      return;
    }

    const copyBtn = e.target.closest("[data-copy-addr]");
    if (copyBtn) {
      copyText(copyBtn.dataset.copyAddr, copyBtn.dataset.copyMsg || "Address copied");
      return;
    }

    const homeWalletBtn = e.target.closest("[data-open-wallet]");
    if (homeWalletBtn) {
      openWallet(homeWalletBtn.dataset.openWallet);
      return;
    }

    const g = e.target.closest("[data-goto]");
    if (g) {
      switchTab(g.dataset.goto);
      return;
    }

    const gemRowEl = e.target.closest("[data-gem-addr]");
    if (gemRowEl && gemRowEl.dataset.gemAddr) {
      openTokenDetail(gemRowEl.dataset.gemAddr);
      return;
    }

    const globalCoinEl = e.target.closest("[data-global-coin]");
    if (globalCoinEl && globalCoinEl.dataset.globalCoin) {
      openCoinDetail(globalCoinEl.dataset.globalCoin);
      return;
    }

    const volCoinEl = e.target.closest("[data-vol-coin]");
    if (volCoinEl && volCoinEl.dataset.volCoin) {
      openCoinDetail(volCoinEl.dataset.volCoin);
      return;
    }

    const nftRowEl = e.target.closest(".row[data-nft-id]");
    if (nftRowEl && nftRowEl.dataset.nftId) {
      openNftDetail(nftRowEl.dataset.nftId);
      return;
    }

    if (e.target.closest("#topbar-wallet-btn")) {
      openWalletModal({ mode: "auto" });
      return;
    }

    const walletOptBtn = e.target.closest("[data-connect-wallet-id]");
    if (walletOptBtn) {
      connectWalletById(walletOptBtn.dataset.connectWalletId, false);
      return;
    }

    if (e.target.closest("#wmodal-open-pf")) {
      const addr = connectedWallet && connectedWallet.address;
      closeWalletModal();
      if (addr) openWallet(addr);
      return;
    }

    if (e.target.closest("#wmodal-switch")) {
      renderWalletModalBody("switch");
      return;
    }

    if (e.target.closest("#wmodal-disconnect")) {
      disconnectSolanaWallet(false);
      return;
    }

    if (e.target.closest("#wallet-modal-close") || e.target === $("#wallet-backdrop")) {
      pendingWalletCallback = null;
      closeWalletModal();
      return;
    }

    if (e.target.closest("#sheet-close") || e.target === $("#sheet-backdrop")) closeSheet();
  });

  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "swap-sol-amount") {
      $$("[data-swap-amt]").forEach((b) => b.classList.toggle("is-on", b.dataset.swapAmt === e.target.value));
      debouncedSwapQuote();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (walletModalOpen) {
        pendingWalletCallback = null;
        closeWalletModal();
      } else if (sheetOpen) {
        closeSheet();
      }
    }
  });

  $("#home-root").addEventListener("submit", (e) => {
    if (e.target && e.target.id === "token-scan-form") {
      e.preventDefault();
      const input = $("#token-scan-input");
      const mint = (input ? input.value : "").trim();
      if (!SOLANA_ADDR_RE.test(mint)) {
        toast("Enter a valid Solana token mint address (32–44 base58 chars).");
        return;
      }
      openTokenDetail(mint);
    }
  });

  $("#portfolio-root").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#wallet-input");
    openWallet(input ? input.value : "");
  });

  $("#portfolio-root").addEventListener("click", (e) => {
    const presetBtn = e.target.closest("[data-preset-wallet]");
    if (presetBtn) {
      openWallet(presetBtn.dataset.presetWallet);
      return;
    }

    if (e.target.closest("#toggle-dust")) {
      showDustHoldings = !showDustHoldings;
      if (pfData) {
        $("#portfolio-root").innerHTML = portfolioResultHtml(pfData, pfContext);
        scheduleCardDepth();
      }
      return;
    }

    if (e.target.closest("#connect-wallet-btn")) {
      openWalletModal({
        mode: connectedWallet ? "switch" : "pick",
        onConnected: (w) => {
          if (w && w.address) openWallet(w.address);
        },
      });
      return;
    }

    if (e.target.closest("#change-wallet")) {
      state.wallet = null;
      pfSrc = null;
      history.replaceState(null, "", location.pathname);
      loadPortfolioView();
    }
  });
}

/* ---------------- 3D Scroll Card Depth Engine ---------------- */

const reducedMotionQuery = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");

function getLayoutTopInApp(el, app) {
  let top = 0;
  let cur = el;
  while (cur && cur !== app) {
    top += cur.offsetTop;
    cur = cur.offsetParent;
  }
  return top;
}

function updateCardDepth() {
  // Keep data cards calm, crisp 2D surfaces so Market Weather remains the sole atmospheric hero.
  const app = $("#app");
  if (!app) return;
  const cards = $$(".view.active .card", app);
  for (const c of cards) {
    if (c.style.transform) c.style.transform = "";
    if (c.style.opacity) c.style.opacity = "";
    if (c.style.filter) c.style.filter = "";
    c.classList.remove("is-receding");
  }
}

let depthRaf = 0;
function scheduleCardDepth() {
  if (depthRaf) return;
  depthRaf = requestAnimationFrame(() => {
    depthRaf = 0;
    updateCardDepth();
  });
}

function applyHashRoute(forceLoad = false) {
  const rawHash = location.hash.replace(/^#/, "").trim();
  if (rawHash.startsWith("token:")) {
    const mint = rawHash.slice(6).trim();
    if (SOLANA_ADDR_RE.test(mint)) {
      if (forceLoad || state.tab !== "home") switchTab("home");
      openTokenDetail(mint);
      return true;
    }
  }
  if (rawHash.startsWith("nft:")) {
    let nftId = "";
    try { nftId = decodeURIComponent(rawHash.slice(4).trim()); } catch { nftId = rawHash.slice(4).trim(); }
    if (nftId) {
      if (forceLoad || state.tab !== "home") switchTab("home");
      openNftDetail(nftId);
      return true;
    }
  }
  if (rawHash.startsWith("coin:")) {
    let coinId = "";
    try { coinId = decodeURIComponent(rawHash.slice(5).trim()).toLowerCase(); } catch { coinId = rawHash.slice(5).trim().toLowerCase(); }
    if (COIN_ID_RE.test(coinId)) {
      if (forceLoad || state.tab !== "market") {
        state.marketScope = "global";
        switchTab("market");
      }
      openCoinDetail(coinId);
      return true;
    }
  }
  if (SOLANA_ADDR_RE.test(rawHash)) {
    if (forceLoad || rawHash !== state.wallet || state.tab !== "portfolio") openWallet(rawHash);
    return true;
  }
  return false;
}

/* ---------------- Living Cosmic Starfield + WebGL2 Liquid Glass Engine ---------------- */

function createLiquidGlassRenderer(starCanvas) {
  const glCanvas = document.createElement("canvas");
  const gl = glCanvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  if (!gl) return null;

  const vsSrc = `#version 300 es
    in vec2 aPos;
    void main() {
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  // Verbatim Night-Mode GlassCard Shader (bilalgursen/liquid-glass CARD_OPTICS + DARK):
  // - Pure neutral #282828 (rgb(40,40,40)) at 62% tint over #101012 neutral charcoal (0% navy blue, 0% top white fog)
  // - Exact radial rim pinch: 6.5% viewport pull inward with (1 - |d| / (0.7 * half))^12 falloff so light folds sharply in the 6-12px inner bevel
  // - Verbatim 3-stage inner optical bevel darkening (innerBand + deepBand + Gaussian ring) + curved perimeter mirror
  // - Continuous 360-degree razor ~0.95px white rim (38-45%) + 0.15px black outer edge trim
  const fsSrc = `#version 300 es
    precision highp float;
    uniform sampler2D uBackdrop;
    uniform vec2 uViewCss;
    uniform vec2 uCardOrigin;
    uniform vec2 uHalf;
    uniform vec2 uOutPx;
    uniform float uRadius;
    uniform float uDpr;
    uniform float uStarDpr;
    uniform vec3 uTintColor;
    uniform float uTintAlpha;
    out vec4 outColor;

    float roundRect(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + r;
      return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    }

    vec2 shapeDir(vec2 p) {
      float e = 1.0;
      float d0 = roundRect(p, uHalf, uRadius);
      float dx = roundRect(p + vec2(e, 0.0), uHalf, uRadius) - d0;
      float dy = roundRect(p + vec2(0.0, e), uHalf, uRadius) - d0;
      return normalize(vec2(dx, dy) + vec2(1e-5));
    }

    float radialRatio(float d) {
      float depth = max(min(uHalf.x, uHalf.y) * 0.7, 1.0);
      return clamp(1.0 - abs(d) / depth, 0.0, 1.0);
    }

    vec2 radialBend(vec2 q, float d) {
      float k = pow(radialRatio(d), 12.0) * smoothstep(1.5, -0.5, d);
      return -q / max(length(q), 1e-4) * k * (0.068 * uViewCss);
    }

    vec3 sampleBackdrop(vec2 screenCss, float lod) {
      vec2 uv = clamp(screenCss / max(uViewCss, vec2(1.0)), vec2(0.001), vec2(0.999));
      return textureLod(uBackdrop, uv, lod).rgb;
    }

    vec3 frostedRadial(vec2 q, float dq, float sigma) {
      float lod = max(log2(sigma * 0.8 * uStarDpr) - 0.5, 0.0);
      vec2 centerScreen = uCardOrigin + uHalf;
      vec3 sum = vec3(0.0);
      float total = 0.0;
      for (int i = 0; i < 24; i++) {
        float f = float(i) + 0.5;
        float r = sqrt(f / 24.0) * 2.5 * sigma;
        float a = f * 2.39996323;
        vec2 t = q + r * vec2(cos(a), sin(a));
        float dt = roundRect(t, uHalf, uRadius);
        float w = exp(-0.5 * r * r / (sigma * sigma)) * step(dt, 0.0);
        sum += sampleBackdrop(centerScreen + t + radialBend(t, dt), lod) * w;
        total += w;
      }
      return total > 1e-4
        ? sum / total
        : sampleBackdrop(centerScreen + q + radialBend(q, dq), lod);
    }

    float dim(float k) { return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2); }

    void main() {
      vec2 cardCss = vec2(gl_FragCoord.x, uOutPx.y - gl_FragCoord.y) / uDpr;
      vec2 local = cardCss - uHalf;
      float dist = roundRect(local, uHalf, uRadius);
      float aa = max(fwidth(dist), 0.55 / uDpr);
      float mask = 1.0 - smoothstep(-aa, aa, dist);
      if (mask <= 0.001) {
        outColor = vec4(0.0);
        return;
      }

      // Frosted radial lens + 1.65x vibrancy so green & purple starlight glows richly through the transparent glass
      vec3 glass = frostedRadial(local, dist, 3.4);
      float luma = dot(glass, vec3(0.2126, 0.7152, 0.0722));
      glass = max(mix(vec3(luma), glass, 1.65), 0.0);

      // Verbatim top reflection darkening BEFORE pure neutral #282828 62% tint (zero white fog!)
      float ny = local.y / max(uHalf.y, 1.0);
      float nx = local.x / max(uHalf.x, 1.0);
      float top = (1.0 - smoothstep(-0.05, 0.75, ny)) * (1.0 - nx * 0.12) * 0.08 + 0.03;
      glass *= pow(clamp(1.0 - vec3(1.0, 1.0, 0.78) * top, 0.0, 1.0), vec3(1.0 / 2.2));
      glass = mix(glass, uTintColor, uTintAlpha);

      // Verbatim 3-stage inner bevel shading (creates the convex lens ring right inside the 1px rim)
      vec2 dir = shapeDir(local);
      float bevel = 26.0;
      float inner = 0.065;
      float up = clamp(-dir.y, 0.0, 1.0);
      float right = clamp(dir.x, 0.0, 1.0);
      float left = clamp(-dir.x, 0.0, 1.0);
      float down = clamp(dir.y, 0.0, 1.0);
      float innerBand = smoothstep(bevel * -0.19, bevel * -0.024, dist);
      glass *= dim(1.0 - innerBand * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2);
      float deepBand = smoothstep(bevel * -0.73, bevel * -0.13, dist);
      glass *= dim(1.0 - deepBand * left * inner * 1.8);
      float hx = (dist + bevel * 0.45) / (bevel * 0.26);
      float ring = exp(-hx * hx);
      glass *= dim(1.0 - ring * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5);

      // Curved Bevel Mirror: reflects vivid shapes outside/under the rim onto the 10px bevel & 1px rim
      vec2 centerScreen = uCardOrigin + uHalf;
      float into = clamp(-dist / 14.0, 0.0, 1.0);
      vec3 seen = (
        sampleBackdrop(centerScreen + local + dir * mix(18.0, 4.0, into), 1.4) * 0.5 +
        sampleBackdrop(centerScreen + local + dir * mix(34.0, 8.0, into), 2.0) * 0.5
      );
      vec3 surfaceCol = vec3(16.0 / 255.0);
      vec3 differs = max(seen - surfaceCol * 1.35, vec3(0.0));
      float dLuma = dot(differs, vec3(0.2126, 0.7152, 0.0722));
      vec3 vividDiff = max(mix(vec3(dLuma), differs, 1.65), 0.0);
      float mirrorBand = pow(1.0 - into, 2.4) * smoothstep(0.0, 1.8, -dist);
      glass += vividDiff * mirrorBand * 0.72;

      // Continuous 360-degree razor ~0.95px rim line (white 45% + reflected hue, intact on ALL 4 sides!)
      float rimMask = smoothstep(-0.95 - aa, -0.95 + aa, dist);
      vec3 rimCol = clamp(vec3(1.0) + vividDiff * 1.8, 0.0, 1.0);
      float rimAlpha = clamp(0.45 + dLuma * 0.45, 0.0, 0.84);
      glass = mix(glass, rimCol, rimMask * rimAlpha);

      // Faint 0.15px black outer edge trim (17% alpha)
      float outMask = smoothstep(-0.15 - aa, -0.15 + aa, dist);
      glass = mix(glass, vec3(0.0), outMask * 0.17);

      vec3 c = clamp(glass, 0.0, 1.0);
      outColor = vec4(c * mask, mask);
    }
  `;

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const uLoc = {
    backdrop: gl.getUniformLocation(prog, "uBackdrop"),
    viewCss: gl.getUniformLocation(prog, "uViewCss"),
    cardOrigin: gl.getUniformLocation(prog, "uCardOrigin"),
    half: gl.getUniformLocation(prog, "uHalf"),
    outPx: gl.getUniformLocation(prog, "uOutPx"),
    radius: gl.getUniformLocation(prog, "uRadius"),
    dpr: gl.getUniformLocation(prog, "uDpr"),
    starDpr: gl.getUniformLocation(prog, "uStarDpr"),
    tintColor: gl.getUniformLocation(prog, "uTintColor"),
    tintAlpha: gl.getUniformLocation(prog, "uTintAlpha"),
  };
  gl.uniform1i(uLoc.backdrop, 0);

  let glW = 0;
  let glH = 0;
  let contextLost = false;
  let hasUploadedBackdrop = false;
  let pendingUpload = false;
  glCanvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    contextLost = true;
  });

  function ensureSurfaceCanvas(host) {
    let c = host.firstElementChild;
    if (!c || !c.classList || !c.classList.contains("lg-canvas")) {
      c = document.createElement("canvas");
      c.className = "lg-canvas";
      c.setAttribute("aria-hidden", "true");
      host.insertBefore(c, host.firstChild);
    }
    return c;
  }

  function tintForCard() {
    // Transparent smoked neutral charcoal #262626 at 54% so green & purple stars shine softly through every glass panel
    return [38 / 255, 38 / 255, 38 / 255, 0.54];
  }

  return {
    render(viewW, viewH, starDpr, uploadBackdrop) {
      if (contextLost || !starCanvas.width || !starCanvas.height) return;
      if (uploadBackdrop) pendingUpload = true;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (pendingUpload || !hasUploadedBackdrop) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, starCanvas);
        gl.generateMipmap(gl.TEXTURE_2D);
        hasUploadedBackdrop = true;
        pendingUpload = false;
      }

      const hosts = document.querySelectorAll(".view.active .card:not(.is-loading), .view.active .market-scope-bar, .tabbar");
      if (!hosts.length) return;

      const baseDpr = Math.min(window.devicePixelRatio || 1, 1.65);
      gl.uniform2f(uLoc.viewCss, viewW, viewH);
      gl.uniform1f(uLoc.starDpr, starDpr);

      for (let i = 0; i < hosts.length; i++) {
        const host = hosts[i];
        const rect = host.getBoundingClientRect();
        if (rect.width < 8 || rect.height < 8 || rect.bottom < -24 || rect.top > viewH + 24) continue;

        const maxDim = Math.max(rect.width * baseDpr, rect.height * baseDpr);
        const effDpr = maxDim > 3072 ? baseDpr * (3072 / maxDim) : baseDpr;
        const outW = Math.max(2, Math.round(rect.width * effDpr));
        const outH = Math.max(2, Math.round(rect.height * effDpr));
        if (outW > glW || outH > glH) {
          glW = Math.max(glW, outW);
          glH = Math.max(glH, outH);
          glCanvas.width = glW;
          glCanvas.height = glH;
        }

        const radius = host.classList.contains("tabbar")
          ? rect.height * 0.5
          : (host.classList.contains("market-scope-bar") ? 22 : 28);
        const clampedR = Math.min(radius, rect.width * 0.5, rect.height * 0.5);
        const [tr, tg, tb, ta] = tintForCard(host);

        gl.viewport(0, 0, outW, outH);
        gl.scissor(0, 0, outW, outH);
        gl.enable(gl.SCISSOR_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.uniform1f(uLoc.dpr, effDpr);
        gl.uniform2f(uLoc.cardOrigin, rect.left, rect.top);
        gl.uniform2f(uLoc.half, rect.width * 0.5, rect.height * 0.5);
        gl.uniform2f(uLoc.outPx, outW, outH);
        gl.uniform1f(uLoc.radius, clampedR);
        gl.uniform3f(uLoc.tintColor, tr, tg, tb);
        gl.uniform1f(uLoc.tintAlpha, ta);

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        const surf = ensureSurfaceCanvas(host);
        if (surf.width !== outW || surf.height !== outH) {
          surf.width = outW;
          surf.height = outH;
        }
        const c2d = surf.getContext("2d");
        if (c2d) {
          c2d.clearRect(0, 0, outW, outH);
          c2d.drawImage(glCanvas, 0, glH - outH, outW, outH, 0, 0, outW, outH);
          if (host.dataset.lgReady !== "1") host.dataset.lgReady = "1";
        }
      }
    },
  };
}

function initStarfield() {
  const canvas = document.getElementById("starfield");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const liquidGlass = createLiquidGlassRenderer(canvas);

  // Night sky palette: Emerald/Mint Green & Amethyst/Solana Purple stars (+ subtle silver-white pinpoints)
  const STAR_PALETTE = [
    { rgb: [25, 251, 155], core: [209, 250, 229], colored: true },  // Solana Mint Green
    { rgb: [168, 85, 247], core: [243, 232, 255], colored: true },  // Vivid Amethyst Purple
    { rgb: [74, 222, 128], core: [220, 252, 231], colored: true },  // Leaf / Gecko Emerald Green
    { rgb: [153, 69, 255], core: [237, 233, 254], colored: true },  // Solana Royal Purple
    { rgb: [52, 211, 153], core: [209, 250, 229], colored: true },  // Soft Jade Green
    { rgb: [192, 132, 252], core: [250, 245, 255], colored: true }, // Soft Violet-Lavender
    { rgb: [241, 245, 249], core: [255, 255, 255], colored: false } // Crisp Night Silver Pinpoint
  ];

  let w = 0;
  let h = 0;
  let dpr = 1;
  let stars = [];
  let rafId = 0;
  let lastTs = performance.now();
  let scrollY = 0;
  let scrollRaf = 0;

  function buildStars() {
    const count = Math.min(138, Math.max(76, Math.round((w * h) / 10200)));
    stars = Array.from({ length: count }, (_, i) => {
      const pal = STAR_PALETTE[i % STAR_PALETTE.length];
      const tier = i % 7 === 0 ? 2 : (i % 3 === 0 ? 1 : 0);
      const r = pal.colored
        ? (tier === 2 ? 1.85 + Math.random() * 0.85 : tier === 1 ? 1.25 + Math.random() * 0.55 : 0.82 + Math.random() * 0.42)
        : (0.55 + Math.random() * 0.50);
      // Ultra-gentle, weightless cosmic drift (~4.5x slower & smoother than before)
      const speed = 0.011 + tier * 0.012 + Math.random() * 0.009;
      const driftAngle = -Math.PI * (0.62 + (Math.random() - 0.5) * 0.18);
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        r,
        tier,
        rgb: pal.rgb,
        core: pal.core,
        colored: pal.colored,
        vx: Math.cos(driftAngle) * speed,
        vy: Math.sin(driftAngle) * speed,
        baseAlpha: pal.colored
          ? (tier === 2 ? 0.92 : tier === 1 ? 0.76 : 0.56)
          : 0.44,
        amp: tier === 2 ? 0.14 : 0.18,
        freq: 0.00042 + Math.random() * 0.00055,
        phase: Math.random() * Math.PI * 2,
      };
    });
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth || 390;
    h = window.innerHeight || 844;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildStars();
  }

  function paintNightSkyBackdrop() {
    // Deep calm night sky (#0c0d10) — zero harsh capsule shapes, letting green & purple stars shine cleanly
    ctx.fillStyle = "#0c0d10";
    ctx.fillRect(0, 0, w, h);
  }

  function renderFrame(now) {
    const dt = Math.min(50, Math.max(0, now - lastTs));
    lastTs = now;
    const reduced = Boolean(reducedMotionQuery && reducedMotionQuery.matches);

    paintNightSkyBackdrop();

    const wrapPad = 18;
    const spanH = h + wrapPad * 2;
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (!reduced) {
        s.x += s.vx * (dt * 0.22);
        s.y += s.vy * (dt * 0.22);
        if (s.x < -wrapPad) s.x = w + wrapPad;
        if (s.x > w + wrapPad) s.x = -wrapPad;
        if (s.y < -wrapPad) s.y = h + wrapPad;
        if (s.y > h + wrapPad) s.y = -wrapPad;
      }

      const py = ((s.y - scrollY * (0.018 + s.tier * 0.022)) % spanH + spanH) % spanH - wrapPad;
      const twinkle = reduced ? 0 : Math.sin(now * s.freq + s.phase) * s.amp;
      const alpha = Math.max(0.18, Math.min(1, s.baseAlpha + twinkle));
      const [cr, cg, cb] = s.rgb;

      // Soft colored aura so green & purple hues read unmistakably and refract warmly through Liquid Glass
      if (s.colored && s.tier >= 1) {
        const haloR = s.r * (s.tier === 2 ? 7.2 : 5.0);
        const glow = ctx.createRadialGradient(s.x, py, 0, s.x, py, haloR);
        glow.addColorStop(0, "rgba(" + cr + "," + cg + "," + cb + "," + (alpha * (s.tier === 2 ? 0.46 : 0.32)).toFixed(3) + ")");
        glow.addColorStop(0.45, "rgba(" + cr + "," + cg + "," + cb + "," + (alpha * 0.14).toFixed(3) + ")");
        glow.addColorStop(1, "rgba(" + cr + "," + cg + "," + cb + ",0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(s.x, py, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rich saturated green / purple star body
      ctx.fillStyle = "rgba(" + cr + "," + cg + "," + cb + "," + alpha.toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(s.x, py, s.r, 0, Math.PI * 2);
      ctx.fill();

      // Tiny luminous pastel core on larger stars for crisp jewel sparkle
      if (s.tier === 2) {
        const [kr, kg, kb] = s.core;
        ctx.fillStyle = "rgba(" + kr + "," + kg + "," + kb + "," + (alpha * 0.88).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(s.x, py, s.r * 0.46, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (liquidGlass) liquidGlass.render(w, h, dpr, true);
    if (!reduced) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function scheduleGlassSync() {
    if (!liquidGlass || scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (reducedMotionQuery && reducedMotionQuery.matches) {
        renderFrame(performance.now());
      } else {
        liquidGlass.render(w, h, dpr, false);
      }
    });
  }

  function burstGlassSync() {
    scheduleGlassSync();
  }

  function startLoop() {
    if (rafId || document.hidden) return;
    lastTs = performance.now();
    if (reducedMotionQuery && reducedMotionQuery.matches) {
      renderFrame(lastTs);
    } else {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  resize();
  startLoop();

  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.addEventListener("scroll", () => {
      scrollY = appEl.scrollTop;
      scheduleGlassSync();
    }, { passive: true });
  }
  const viewsEl = document.querySelector(".views");
  if (viewsEl) {
    viewsEl.addEventListener("animationend", () => scheduleGlassSync(), { passive: true });
    viewsEl.addEventListener("transitionend", () => scheduleGlassSync(), { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => scheduleGlassSync());
      ro.observe(viewsEl);
    }
    if (typeof MutationObserver !== "undefined") {
      const mo = new MutationObserver((records) => {
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          if (rec.type === "attributes") {
            const tgt = rec.target;
            if (tgt && tgt.classList && tgt.classList.contains("view")) {
              burstGlassSync();
              return;
            }
            continue;
          }
          const added = rec.addedNodes;
          for (let j = 0; j < added.length; j++) {
            const n = added[j];
            if (n.nodeType === 1 && !(n.classList && n.classList.contains("lg-canvas"))) {
              burstGlassSync();
              return;
            }
          }
        }
      });
      mo.observe(viewsEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    }
  }
  window.addEventListener("resize", debounce(() => {
    resize();
    if (reducedMotionQuery && reducedMotionQuery.matches) renderFrame(performance.now());
    else scheduleGlassSync();
  }, 160));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });
}

function init() {
  ensureBrowserFaviconMonochrome();
  initStarfield();
  setTimeout(dismissSplash, 5000);
  bindEvents();
  updateTopbarWalletBtn();
  if (!applyHashRoute(true)) {
    switchTab("home");
  }

  // Eagerly restore trusted Solana wallet session (Phantom, Solflare, Backpack, OKX) without popup
  setTimeout(() => {
    let savedId = null;
    try { savedId = localStorage.getItem(WALLET_PROVIDER_KEY); } catch { /* ignore */ }
    if (savedId) connectWalletById(savedId, true);
  }, 260);

  setInterval(() => {
    Object.keys(epCache).forEach((k) => { epCache[k].force = true; });
    pfTs = 0;
    LOADERS[state.tab]();
    if (state.tab !== "home" && getWatchAlertPrefs().enabled) {
      refreshWatchlistBox(true);
    }
  }, REFRESH_MS);

  const app = $("#app");
  if (app) app.addEventListener("scroll", scheduleCardDepth, { passive: true });

  window.addEventListener("hashchange", () => applyHashRoute(false));

  window.addEventListener("resize", debounce(() => {
    if (state.tab === "alert") drawChart();
    scheduleCardDepth();
  }, 150));
}

document.addEventListener("DOMContentLoaded", init);
