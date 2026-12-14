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
  const n = Number(v);
  if (!Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a > 0 && a < 0.01) return (n < 0 ? "-<$0.01" : "<$0.01");
  if (a >= 1e12) return "$" + numID(n / 1e12, 2, 2) + "T";
  if (a >= 1e9) return "$" + numID(n / 1e9, 2, 2) + "B";
  if (a >= 1e6) return "$" + numID(n / 1e6, 2, 2) + "M";
  if (a >= 10e3) return "$" + numID(n / 1e3, 1, 1) + "K";
  if (a >= 1000) return "$" + numID(Math.round(n), 0, 0);
  return "$" + numID(n, 2, 2);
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

function priceDecimals(absVal) {
  if (!(absVal > 0)) return 2;
  if (absVal >= 100) return 2;
  if (absVal >= 1) return 2;
  if (absVal >= 0.01) return 4;
  const leadZeros = Math.max(2, Math.floor(-Math.log10(absVal)));
  return Math.min(10, leadZeros + 3);
}

function fmtPrice(v) {
  if (v == null || Number.isNaN(v)) return "–";
  const n = Number(v);
  if (!Number.isFinite(n)) return "–";
  const d = priceDecimals(Math.abs(n));
  return "$" + numID(n, d, d);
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

const DEFAULT_FAVICON_HREF = "/icon.svg?v=4";
const DEFAULT_TOUCH_ICON_HREF = "/icon-512.png?v=4";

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

function coinStyleFor(sym) {
  let h = 0;
  for (const c of String(sym)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const g = COIN_GRADIENTS[h % COIN_GRADIENTS.length];
  return "background:linear-gradient(135deg," + g[0] + "," + g[1] + ");";
}

function coinIcon(sym, cls) {
  return '<span class="coin ' + (cls || "") + '" style="' + coinStyleFor(sym) + '">' +
    esc(String(sym).replace(/^\$/, "").slice(0, 2).toUpperCase() || "?") + "</span>";
}

function avatarHtml(imgUrl, sym, extraCls = "") {
  const initials = esc(String(sym || "?").replace(/^\$/, "").slice(0, 2).toUpperCase() || "?");
  if (imgUrl) {
    return '<span class="coin photo ' + extraCls + '" style="' + coinStyleFor(sym || "?") + '">' +
      '<span class="coin-fb" aria-hidden="true">' + initials + "</span>" +
      '<img src="' + esc(imgUrl) + '" alt="" decoding="async" referrerpolicy="no-referrer" onload="this.parentNode.classList.add(\'is-loaded\')" onerror="this.remove()">' +
    "</span>";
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

async function fetchApiResult(path, timeoutMs = 4000, { silent = false } = {}) {
  if (!silent) beginLoad();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(API_BASE + path, { signal: ctrl.signal });
    clearTimeout(timer);
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const retryHeader = Number(res.headers.get("retry-after"));
      const retryBody = Number(body?.error?.retry_after_seconds);
      return {
        ok: false,
        status: res.status,
        data: null,
        errorCode: body?.error?.code || (res.status === 429 ? "RATE_LIMITED" : "HTTP_ERROR"),
        errorMessage: body?.error?.message || body?.message || ("HTTP " + res.status),
        retryAfterSeconds: Number.isFinite(retryBody) && retryBody > 0
          ? retryBody
          : (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : (res.status === 429 ? 10 : 0)),
      };
    }
    return { ok: true, status: res.status, data: body, errorCode: null, errorMessage: null, retryAfterSeconds: 0 };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      errorCode: err?.name === "AbortError" ? "TIMEOUT" : "NETWORK_ERROR",
      errorMessage: err?.name === "AbortError" ? "Request timed out — please try again." : "Network request failed — check your connection.",
      retryAfterSeconds: 0,
    };
  } finally {
    if (!silent) endLoad();
  }
}

async function fetchApi(path, timeoutMs = 4000, opts = {}) {
  const res = await fetchApiResult(path, timeoutMs, opts);
  return res.ok ? res.data : null;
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

function currentLiveState() {
  if (inflight > 0) {
    const ROOTS = { home: "#home-root", market: "#market-root", portfolio: "#portfolio-root", alert: "#alert-root" };
    const root = document.querySelector(ROOTS[state.tab] || "#home-root");
    const viewHasData = !!root && !!root.querySelector(".card:not(.is-loading)");
    return { cls: "dot connecting", text: viewHasData ? "Syncing…" : "Initializing…" };
  }
  const cacheVals = Object.values(epCache);
  const hasAnyData =
    cacheVals.some((c) => c.source === "live" || c.source === "stale") ||
    (state.wallet && (pfSrc === "live" || pfSrc === "stale"));
  if (!hasAnyData) return { cls: "dot err", text: "Offline" };
  const hasStale =
    (state.tab === "portfolio" && state.wallet && pfSrc === "stale") ||
    cacheVals.some((c) => c.source === "stale");
  if (hasStale) return { cls: "dot connecting", text: "Stale" };
  return { cls: "dot live", text: "Live" };
}

function deskLiveBadgeHtml() {
  const st = currentLiveState();
  return '<span class="head-badge desk-inline-live" role="status" aria-live="polite"><span class="' + st.cls + '" data-live-dot></span><span data-live-label>' + esc(st.text) + "</span></span>";
}

function updateIsland() {
  const st = currentLiveState();
  const dot = $("#live-dot");
  const label = $("#live-label");
  if (dot) dot.className = st.cls;
  if (label) label.textContent = st.text;
  document.querySelectorAll("[data-live-dot]").forEach((el) => { el.className = st.cls; });
  document.querySelectorAll("[data-live-label]").forEach((el) => { el.textContent = st.text; });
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
    g.fdv_usd != null ? "<span>FDV " + fmtUsd(g.fdv_usd) + "</span>" : "",
    addr ? '<span class="mono">' + esc(shortAddr(addr)) + "</span>" : "",
  ];
  const warnBadge = g.thin_liquidity
    ? '<span class="mpill warn" title="Pool liquidity is thin relative to 24h volume">' + svgIcon("droplet", "sm") + "Thin liq</span>"
    : "";

  return rowCardHtml({
    attr: ' data-gem-addr="' + esc(addr || "") + '"',
    title: "Inspect token details & safety",
    avatar: avatarHtml(g.image, sym),
    titleHtml: '<div class="t1">' + nm + ' <span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml(leftParts, warnBadge),
    numHtml: numInlineHtml(fmtPrice(g.price_usd), g.change_24h_pct),
    watchHtml: rowWatchBtn(addr, g.base_symbol || g.symbol, g.base_name || g.name, g.image),
  });
}

function nftRow(c) {
  const supply = c.items != null ? c.items : c.total_supply;
  const leftParts = [
    c.floor_price_sol != null ? "<span>Floor " + numID(c.floor_price_sol, 2, 2) + " SOL</span>" : "",
    c.volume_24h_usd != null ? "<span>24h Vol " + fmtUsd(c.volume_24h_usd) + "</span>" : "",
    supply != null ? "<span>" + fmtCompact(supply) + " items</span>" : "",
  ].filter(Boolean);
  if (!leftParts.length) leftParts.push("<span>Solana NFT</span>");
  const primaryUsd = c.floor_price_usd != null ? fmtUsd(c.floor_price_usd) : fmtUsd(c.market_cap_usd);
  const floorPct = c.floor_change_24h_pct != null ? c.floor_change_24h_pct : null;

  return rowCardHtml({
    attr: ' data-nft-id="' + esc(c.id || "") + '"',
    title: "Inspect collection",
    avatar: avatarHtml(c.image, dash(c.name, "?"), "nft"),
    titleHtml: '<div class="t1">' + esc(dash(c.name, "–")) + "</div>",
    subHtml: metaLineHtml(leftParts),
    numHtml: numInlineHtml(primaryUsd, floorPct),
    watchHtml: rowWatchBtn({
      kind: "nft",
      id: c.id,
      name: c.name,
      symbol: c.symbol || c.name,
      logo: c.image,
      floor_price_usd: c.floor_price_usd,
      volume_24h_usd: c.volume_24h_usd,
      volume_change_24h_pct: floorPct,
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
    titleHtml: '<div class="t1">' + esc(dash(t.name, "–")) + ' <span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml(["<span>" + kindLabel + "</span>"]) + '<div class="vbar"><i data-w="' + w + '"></i></div>',
    numHtml: numInlineHtml(fmtPrice(t.price_usd), t.change_24h_pct),
    watchHtml: addr ? rowWatchBtn(addr, t.symbol, t.name, t.image) : "",
  });
}

function safetyBadgeList(safe, rwa = null) {
  if (!safe) return [];
  const out = [];
  const isRegulated = Boolean(safe.is_regulated_issuer || rwa);
  if (safe.flags && safe.flags.includes("honeypot")) {
    out.push('<span class="flag f-bad">' + svgIcon("flame", "sm") + "Honeypot</span>");
  }
  if (!isRegulated && safe.flags && safe.flags.includes("mint_authority")) {
    out.push('<span class="flag f-warn" title="Issuer can mint additional supply">' + svgIcon("key", "sm") + "Unrenounced Mint</span>");
  }
  if (!isRegulated && safe.flags && safe.flags.includes("freeze_authority")) {
    out.push('<span class="flag f-warn" title="Issuer can freeze token accounts">' + svgIcon("lock", "sm") + "Unrenounced Freeze</span>");
  }
  if (isRegulated && (safe.mint_authority === true || safe.freeze_authority === true)) {
    out.push('<span class="flag f-rwa" title="Regulated stablecoins &amp; tokenized assets retain issuer mint/freeze compliance by design">' + svgIcon("shieldCheck", "sm") + "Issuer Managed</span>");
  }
  const trustScore = safe.trust_score ?? safe.gt_score;
  if (trustScore != null && trustScore < 40) {
    out.push('<span class="flag f-warn">' + svgIcon("shieldAlert", "sm") + "Trust " + Math.round(trustScore) + "</span>");
  }
  return out;
}

const NATIVE_SOL_ADDR = "11111111111111111111111111111111";
const WRAPPED_SOL_ADDR = "So11111111111111111111111111111111111111112";
const SOLANA_LOGO_FALLBACK = "https://coin-images.coingecko.com/coins/images/4128/large/solana.png";

function holdingRow(h, ctx) {
  const sym = dash(h.token || h.symbol, "–");
  const addr = h.token_address || h.address || "";
  const isSolMint = (addr === NATIVE_SOL_ADDR || addr === WRAPPED_SOL_ADDR || h.token_type === "native") && !h.is_spoof_symbol;
  const img = h.is_spoof_symbol
    ? null
    : ((ctx && ctx.imgByAddr && ctx.imgByAddr[addr]) ||
      h.image ||
      (isSolMint
        ? ((ctx && ctx.imgByAddr && (ctx.imgByAddr[WRAPPED_SOL_ADDR] || ctx.imgByAddr[NATIVE_SOL_ADDR])) || SOLANA_LOGO_FALLBACK)
        : null));
  const badges = [];
  const rwa = !h.is_spoof_symbol && ctx && ctx.rwaByAddr && ctx.rwaByAddr[addr];
  const safe = ctx && ctx.safetyByAddr && ctx.safetyByAddr[addr];
  if (h.is_spoof_symbol) {
    badges.push('<span class="flag f-bad" title="Contract address does not match official ' + esc(sym) + ' mint and has negligible liquidity">' + svgIcon("alertTriangle", "sm") + "Unverified Spoof Mint · No Liquidity</span>");
  } else {
    badges.push(...safetyBadgeList(safe, rwa));
    if (rwa) {
      badges.push('<span class="flag f-rwa">' + svgIcon("layers", "sm") + "RWA · " + esc(dash(rwa.issuer, rwa.symbol)) + "</span>");
    }
    if (h.value_usd == null) {
      badges.push('<span class="flag f-warn" title="No liquid DEX price quote available for this mint">' + svgIcon("droplet", "sm") + "Unpriced · Illiquid Pool</span>");
    } else if (h.value_usd > 0 && h.value_usd < 0.01) {
      badges.push('<span class="flag f-rwa">Dust (&lt;$0.01)</span>');
    }
  }
  const badgeLine = badges.length ? '<div class="flags">' + badges.join("") + "</div>" : "";
  const pnl = !h.is_spoof_symbol && ctx && ctx.pnlByAddr && ctx.pnlByAddr[addr];
  const pnlLine = pnl && pnl.total_pnl_usd != null
    ? '<div class="t3 pnl ' + (pnl.total_pnl_usd >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_pnl_usd) + "</div>"
    : "";

  const metaParts = [];
  if (h.is_spoof_symbol) {
    metaParts.push("<span>Claimed " + (h.balance != null ? fmtBalance(h.balance) : "tokens") + "</span>");
  } else if (h.balance != null) {
    metaParts.push("<span>" + fmtBalance(h.balance) + " " + esc(sym) + "</span>");
  } else {
    metaParts.push(h.token_type === "native" ? "<span>Native Solana</span>" : "<span>SPL Token</span>");
  }
  if (addr && addr !== NATIVE_SOL_ADDR && (h.is_spoof_symbol || h.is_unpriced_or_illiquid || h.value_usd == null)) {
    metaParts.push('<span class="mono">' + esc(shortAddr(addr)) + "</span>");
  }

  const primaryValStr = h.is_spoof_symbol
    ? "$0.00"
    : (h.value_usd == null ? "Unpriced" : fmtUsd(h.value_usd));

  const avatarEl = h.is_spoof_symbol
    ? '<span class="coin is-spoof-ico" aria-hidden="true">' + svgIcon("alertTriangle", "md") + "</span>"
    : avatarHtml(img, sym);

  const rowTitleHtml = h.is_spoof_symbol
    ? '<div class="t1" style="color:var(--red-deep)">Fake &ldquo;' + esc(sym) + '&rdquo; Clone <span class="t1-sub">Spoof Mint</span></div>'
    : '<div class="t1">' + esc(dash(h.name, "–")) + ' <span class="t1-sub">' + esc(sym) + "</span></div>";

  return rowCardHtml({
    cls: h.is_spoof_symbol ? "tap is-spoof" : "tap",
    attr: ' data-gem-addr="' + esc(addr) + '"',
    title: h.is_spoof_symbol ? "Inspect spoofed contract safety warning" : "Inspect token details & safety",
    avatar: avatarEl,
    titleHtml: rowTitleHtml,
    subHtml: metaLineHtml(metaParts) + badgeLine,
    numHtml: numInlineHtml(primaryValStr, h.is_spoof_symbol ? null : h.change_24h_pct) + pnlLine,
    watchHtml: h.is_spoof_symbol ? "" : rowWatchBtn(addr, h.token || h.symbol, h.name, img),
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
    storm:    { rim: "#e4e4e7", mid: "#71717a", belly: "#18181b", bTop: "#a1a1aa", bBot: "#27272a", sunOp: 0, flash: true },
    drizzle:  { rim: "#f4f4f5", mid: "#a1a1aa", belly: "#27272a", bTop: "#d4d4d8", bBot: "#3f3f46", sunOp: 0, flash: false },
    cloudy:   { rim: "#ffffff", mid: "#d4d4d8", belly: "#52525b", bTop: "#f4f4f5", bBot: "#71717a", sunOp: 0.45, flash: false },
    clear:    { rim: "#ffffff", mid: "#ffedd5", belly: "#fdba74", bTop: "#ffffff", bBot: "#ff5500", sunOp: 0.95, flash: false },
    heatwave: { rim: "#ffffff", mid: "#fed7aa", belly: "#fb923c", bTop: "#ffffff", bBot: "#ff5500", sunOp: 1, flash: false },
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

  const resetOrHintHtml = !isViewingToday
    ? '<button type="button" class="weather-back-btn" data-weather-reset="1">Today ↺</button>'
    : '<span class="weather-tap-hint">Tap any day</span>';

  return (
    '<section id="weather-hero-card" class="card card-weather weather-' + key + ' span-7" aria-label="Crypto market weather">' +
      '<div class="weather-sky" aria-hidden="true">' +
        '<svg class="weather-radar-rings" viewBox="0 0 360 360" fill="none">' +
          '<circle cx="180" cy="180" r="56" stroke="currentColor" stroke-width="1"/>' +
          '<circle cx="180" cy="180" r="102" stroke="currentColor" stroke-width="1" stroke-dasharray="4 6"/>' +
          '<circle cx="180" cy="180" r="148" stroke="currentColor" stroke-width="1"/>' +
        '</svg>' +
        weatherSkyArtHtml(key) +
        '<span class="weather-rain">' + rainDropsHtml(44) + "</span>" +
      "</div>" +
      '<div class="weather-body">' +
        '<div class="weather-split">' +
          '<div class="weather-pane weather-pane-main">' +
            '<div class="weather-top">' +
              '<h2 class="weather-kicker">' + svgIcon(stateInfo.icon || "cloudSun", "sm") + "01 // Weather · " + esc(dateBadge) + "</h2>" +
              '<span class="weather-top-act">' + resetOrHintHtml + "</span>" +
            "</div>" +
            '<div class="weather-main">' +
              '<div class="weather-temp">' + (hasScore ? numID(score, 0, 0) + "&deg;" : "&ndash;") + "</div>" +
              '<div class="weather-head">' + chipHtml + '<span class="weather-state">' + esc(stateInfo.word) + "</span>" + deltaHtml + "</div>" +
            "</div>" +
            '<p class="weather-copy">' + esc(hasScore ? (deltaSentence + stateInfo.copy) : "Fear & Greed index is temporarily unavailable.") + "</p>" +
          "</div>" +
          '<div class="weather-pane weather-pane-side">' +
            '<div class="weather-side-head">' +
              '<span class="weather-side-title">' + svgIcon("activity", "sm") + "7-Day Overview</span>" +
              resetOrHintHtml +
            "</div>" +
            (hasScore ? weatherBarometerHtml(score) : "") +
            weatherHistoryStrip(days, activeIdx, todayUtcStr) +
            '<p class="weather-source">0–30 Extreme Fear · 31–45 Fear · 46–55 Neutral · 56–70 Greed · 71–100 Extreme Greed</p>' +
          "</div>" +
        "</div>" +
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
  return {
    kind: "token",
    address: addr,
    symbol: s,
    name: n,
    logo: raw.logo || raw.image || null,
    price_usd: raw.price_usd ?? null,
    change_24h_pct: raw.change_24h_pct ?? null,
  };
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
    const quickAdds = [
      { key: "coin:solana", label: "+ Save SOL", item: { kind: "coin", id: "solana", symbol: "SOL", name: "Solana", logo: SOLANA_LOGO_FALLBACK } },
      { key: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", label: "+ Save BONK", item: { kind: "token", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", name: "Bonk" } },
      { key: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", label: "+ Save JUP", item: { kind: "token", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", name: "Jupiter" } },
    ];
    for (const qa of quickAdds) registerWatchMeta(qa.item);
    return (
      '<div class="watch-empty-box">' +
        '<p class="fine" style="margin:6px 0 8px">Your watchlist is empty — tap any bookmark icon or quick-add a token below:</p>' +
        '<div class="preset-row" style="margin-top:0">' +
          quickAdds.map((qa) =>
            '<button type="button" class="qchip" data-quick-watch="' + esc(qa.key) + '">' + esc(qa.label) + "</button>",
          ).join("") +
        "</div>" +
      "</div>"
    );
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
        titleHtml: '<div class="t1">' + nm + ' <span class="t1-sub">' + esc(sym) + "</span></div>",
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
      titleHtml: '<div class="t1">' + nm + ' <span class="t1-sub">' + esc(sym) + "</span></div>",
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
let watchAlertDrawerOpen = false;

function getWatchAlertPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(WATCH_ALERTS_KEY) || "{}");
    const targets = raw.targets && typeof raw.targets === "object" ? raw.targets : {};
    return {
      enabled: Boolean(raw.enabled),
      thresholdPct: Number(raw.thresholdPct) > 0 ? Number(raw.thresholdPct) : 5,
      targets,
    };
  } catch {
    return { enabled: false, thresholdPct: 5, targets: {} };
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
  let targetsChanged = false;
  for (const item of items) {
    if (item.kind === "nft") continue;
    const alertKey = item.kind === "coin" ? "coin:" + item.id : item.address;
    const live = liveByKey[alertKey];
    if (!live || live.price_usd == null) continue;
    const prev = watchAlertBaseline[alertKey];
    const targetObj = prefs.targets && prefs.targets[alertKey];
    let alertMsg = null;

    if (prefs.enabled && targetObj && Number.isFinite(Number(targetObj.price)) && !targetObj.triggered) {
      const tp = Number(targetObj.price);
      const dir = targetObj.dir || "above";
      const hitAbove = dir === "above" && live.price_usd >= tp;
      const hitBelow = dir === "below" && live.price_usd <= tp;
      if (hitAbove || hitBelow) {
        alertMsg = (live.symbol || item.symbol) + " reached target " + fmtPrice(tp) + " (now " + fmtPrice(live.price_usd) + ")";
        prefs.targets[alertKey] = { ...targetObj, triggered: true };
        targetsChanged = true;
      }
    }

    if (!prev) {
      watchAlertBaseline[alertKey] = { price: live.price_usd, liq: live.reserve_in_usd };
    } else if (!prefs.enabled) {
      watchAlertBaseline[alertKey] = { price: live.price_usd, liq: live.reserve_in_usd };
    } else if (!alertMsg) {
      const pctMove = prev.price > 0 ? ((live.price_usd - prev.price) / prev.price) * 100 : 0;
      const liqDrop = prev.liq > 0 && live.reserve_in_usd != null
        ? ((live.reserve_in_usd - prev.liq) / prev.liq) * 100
        : 0;
      if (Math.abs(pctMove) >= prefs.thresholdPct) {
        alertMsg = (live.symbol || item.symbol) + " moved " + (pctMove >= 0 ? "+" : "") + pctMove.toFixed(1) + "% (" + fmtPrice(live.price_usd) + ")";
      } else if (liqDrop <= -20) {
        alertMsg = (live.symbol || item.symbol) + " pool liquidity dropped " + liqDrop.toFixed(1) + "% (" + fmtUsd(live.reserve_in_usd) + ")";
      }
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
  if (targetsChanged) setWatchAlertPrefs(prefs);
}

function watchAlertDrawerHtml(items, liveByKey = {}) {
  const prefs = getWatchAlertPrefs();
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  const channelNote = perm === "granted"
    ? "In-Tab Alerts: Toast + Browser Notification every 60s while this tab stays open (no email or closed-tab push)."
    : perm === "denied"
      ? "In-Tab Alerts: Toast only every 60s while tab is open (browser notifications blocked in site settings)."
      : perm === "default"
        ? "In-Tab Alerts: Toast every 60s while tab is open — optionally enable browser tab notifications (no email/offline push)."
        : "In-Tab Alerts: Toast every 60s while this tab stays open (no email or closed-tab push).";
  const thresholds = [2, 5, 10, 15];
  const priceableItems = items.filter((x) => x.kind !== "nft");
  const targetCount = Object.values(prefs.targets || {}).filter((t) => t && !t.triggered && Number(t.price) > 0).length;

  const targetRows = priceableItems.length
    ? '<div class="alert-target-form">' +
        '<select id="alert-target-asset" class="sym alert-select" aria-label="Select watchlist token">' +
          priceableItems.map((it) => {
            const k = it.kind === "coin" ? "coin:" + it.id : it.address;
            const live = liveByKey[k] || it;
            const sym = String(live.symbol || it.symbol || "TOKEN").toUpperCase();
            const curPr = live.price_usd != null ? " (" + fmtPrice(live.price_usd) + ")" : "";
            return '<option value="' + esc(k) + '">' + esc(sym + curPr) + "</option>";
          }).join("") +
        "</select>" +
        '<input type="number" id="alert-target-price" class="alert-price-input" step="any" min="0" placeholder="Target USD price…" aria-label="Target price in USD">' +
        '<button type="button" id="alert-target-save" class="btn xs">Set Target</button>' +
      "</div>" +
      (targetCount
        ? '<div class="mpills" style="margin-top:7px">' +
            Object.entries(prefs.targets || {}).map(([k, t]) => {
              if (!t || t.triggered || !(Number(t.price) > 0)) return "";
              const found = priceableItems.find((it) => (it.kind === "coin" ? "coin:" + it.id : it.address) === k);
              const sym = String(found?.symbol || shortAddr(k)).toUpperCase();
              return '<button type="button" class="mpill" data-clear-target="' + esc(k) + '" title="Remove target">' +
                esc(sym) + " " + (t.dir === "below" ? "&le;" : "&ge;") + " " + esc(fmtPrice(Number(t.price))) + " &times;</button>";
            }).join("") +
          "</div>"
        : "")
    : '<p class="fine" style="margin:6px 0 0">Save a token or coin to your Watchlist to configure custom USD price targets.</p>';

  return (
    '<div id="watch-alert-drawer" class="alert-drawer"' + (watchAlertDrawerOpen ? "" : " hidden") + ">" +
      '<div class="alert-drawer-top">' +
        '<div class="alert-channel">' + svgIcon(prefs.enabled ? "bellRing" : "bell", "sm") + "<span>" + esc(channelNote) + "</span></div>" +
        '<div class="alert-drawer-btns">' +
          '<button type="button" id="watch-alert-test" class="btn ghost xs">Test Alert</button>' +
          '<button type="button" id="watch-alert-power" class="btn xs' + (prefs.enabled ? " is-active" : " ghost") + '">' +
            (prefs.enabled ? "Alerts ON" : "Turn Alerts ON") +
          "</button>" +
        "</div>" +
      "</div>" +
      '<div class="alert-thresh-row">' +
        '<span class="preset-label">Volatility trigger:</span>' +
        thresholds.map((pct) =>
          '<button type="button" class="preset-btn' + (prefs.thresholdPct === pct ? " is-on" : "") + '" data-alert-thresh="' + pct + '">&plusmn;' + pct + "% move</button>",
        ).join("") +
        '<span class="mpill">&gt;20% liq drop</span>' +
      "</div>" +
      targetRows +
    "</div>"
  );
}

function watchToolsHtml(items, liveByKey = {}) {
  const prefs = getWatchAlertPrefs();
  const sh = buildWatchlistShareData(items, liveByKey);
  const activeTargets = Object.values(prefs.targets || {}).filter((t) => t && !t.triggered && Number(t.price) > 0).length;
  const label = prefs.enabled
    ? "Alerts ±" + prefs.thresholdPct + "%" + (activeTargets ? " · " + activeTargets + " target" : "")
    : "Alerts Off · Setup";
  return '<div class="watch-tools">' +
    '<button type="button" id="watch-alert-toggle" class="btn ghost xs' + (prefs.enabled ? " is-active" : "") + '" aria-expanded="' + (watchAlertDrawerOpen ? "true" : "false") + '" title="Configure browser push &amp; target price alerts">' +
      svgIcon(prefs.enabled ? "bellRing" : "bell", "sm") + esc(label) +
    "</button>" +
    (items.length
      ? '<button type="button" id="watch-share-btn" class="btn ghost xs" data-share-url="' + esc(sh.url) + '" data-share-title="' + esc(sh.title) + '" data-share-text="' + esc(sh.text) + '" data-share-copy="' + esc(sh.copy) + '" data-share-msg="Watchlist &amp; link copied — paste anywhere to share" title="Share Watchlist across any app">' +
          svgIcon("share", "sm") + "Share Link" +
        "</button>"
      : "") +
  "</div>";
}

function safetyScannerCardHtml() {
  const presets = [
    { label: "SOL", href: "#coin:solana", attr: ' data-global-coin="solana"' },
    ...TOKEN_PRESETS.map((p) => ({
      label: p.label,
      href: "#token:" + p.address,
      attr: ' data-gem-addr="' + esc(p.address) + '"',
    })),
  ].map((p) =>
    '<a href="' + esc(p.href) + '" class="qchip"' + p.attr + ">" + esc(p.label) + "</a>",
  ).join("");
  const watched = getWatchlist();
  return (
    '<section id="token-scan-card" class="card card-coingecko span-12">' +
      '<div class="card-head"><h2>' + cgMarkHtml("search") + 'Token Scanner &amp; Search</h2><span class="head-badge">' + svgIcon("shieldCheck", "sm") + "Pre-Buy Safety</span></div>" +
      '<p class="desc">Search any coin symbol (SOL, BONK, BTC) or paste a Solana contract / wallet address to inspect safety, liquidity &amp; 7-day chart.</p>' +
      '<form id="token-scan-form" autocomplete="off" role="search">' +
        '<div class="cmdbar">' +
          '<span class="cmdbar-ico" aria-hidden="true">' + svgIcon("search", "md") + "</span>" +
          '<input type="text" id="token-scan-input" class="cmdbar-input" placeholder="Search coin, mint, or wallet…" spellcheck="false" autocomplete="off" aria-autocomplete="list" aria-controls="scan-suggest-box">' +
          '<button type="submit" class="btn cmdbar-btn">Scan</button>' +
        "</div>" +
        '<div class="search-suggest is-inline" id="scan-suggest-box" role="listbox" hidden></div>' +
      "</form>" +
      '<div id="scan-results-box" class="scan-results-box" hidden></div>' +
      '<div class="preset-row"><span class="preset-label">Try:</span>' + presets + "</div>" +
      '<div class="watch-head"><span class="watch-title">' + svgIcon("bookmarkFill", "sm") + "Saved Watchlist (" + watched.length + ")</span>" + watchToolsHtml(watched) + "</div>" +
      '<div id="watch-alert-slot">' + watchAlertDrawerHtml(watched) + "</div>" +
      '<div id="watchlist-box">' + watchlistRowsHtml(watched) + "</div>" +
    "</section>"
  );
}

let lastWatchLiveByKey = {};

async function refreshWatchlistBox(backgroundOnly = false) {
  const items = getWatchlist();
  const box = $("#watchlist-box");
  const sideBox = $("#sidebar-watchlist");
  if (!box && !sideBox && !backgroundOnly) return;
  const headEl = $(".watch-head");
  const alertSlot = $("#watch-alert-slot");
  if (headEl && !items.length) {
    headEl.innerHTML = '<span class="watch-title">' + svgIcon("bookmarkFill", "sm") + "Saved Watchlist (0)</span>" + watchToolsHtml([]);
  }
  if (alertSlot && !items.length) {
    alertSlot.innerHTML = watchAlertDrawerHtml([]);
  }
  if (!items.length) {
    if (box) box.innerHTML = watchlistRowsHtml([]);
    renderSidebarWatchlist();
    return;
  }
  if (box) box.innerHTML = watchlistRowsHtml(items, lastWatchLiveByKey);
  renderSidebarWatchlist();
  const addrs = items.filter((x) => x.kind === "token" || (!x.kind && x.address)).map((x) => x.address).slice(0, 30);
  const coinIds = items.filter((x) => x.kind === "coin").map((x) => x.id).slice(0, 30);
  const hasNfts = items.some((x) => x.kind === "nft");
  const [multi, coinsLive, nftsLive] = await Promise.all([
    addrs.length ? fetchApi("/api/tokens/multi?addresses=" + encodeURIComponent(addrs.join(",")), 15000, { silent: true }) : null,
    coinIds.length ? fetchApi("/api/coins/multi?ids=" + encodeURIComponent(coinIds.join(",")), 15000, { silent: true }) : null,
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
  lastWatchLiveByKey = liveByKey;
  // Reconcile SOL 24h % between header (trends.market) and watchlist/market so no micro-drift appears
  const solWatchLive = liveByKey["coin:solana"] || liveByKey[WRAPPED_SOL_ADDR];
  const solTrends = epCache["trends"]?.data?.market;
  if (solTrends && solTrends.price_usd != null && solTrends.change_24h_pct != null) {
    if (liveByKey["coin:solana"]) {
      liveByKey["coin:solana"].price_usd = solTrends.price_usd;
      liveByKey["coin:solana"].change_24h_pct = solTrends.change_24h_pct;
    }
    if (liveByKey[WRAPPED_SOL_ADDR]) {
      liveByKey[WRAPPED_SOL_ADDR].price_usd = solTrends.price_usd;
      liveByKey[WRAPPED_SOL_ADDR].change_24h_pct = solTrends.change_24h_pct;
    }
  } else if (solWatchLive && solTrends && solWatchLive.price_usd != null && solWatchLive.change_24h_pct != null) {
    solTrends.price_usd = solWatchLive.price_usd;
    solTrends.change_24h_pct = solWatchLive.change_24h_pct;
  }
  const latestItems = getWatchlist();
  evaluateWatchAlerts(latestItems, liveByKey);
  if ($(".watch-head")) {
    $(".watch-head").innerHTML = '<span class="watch-title">' + svgIcon("bookmarkFill", "sm") + "Saved Watchlist (" + latestItems.length + ")</span>" + watchToolsHtml(latestItems, liveByKey);
  }
  if ($("#watch-alert-slot")) {
    $("#watch-alert-slot").innerHTML = watchAlertDrawerHtml(latestItems, liveByKey);
  }
  if ($("#watchlist-box")) {
    $("#watchlist-box").innerHTML = watchlistRowsHtml(latestItems, liveByKey);
    scheduleCardDepth();
  }
  renderSidebarWatchlist();
}

let spotlightSlides = [];
let spotlightIdx = 0;
let spotlightTimer = null;
let spotlightHoverPaused = false;

function buildSpotlightSlides(gems, nfts, vol) {
  const slides = [];
  const used = new Set();
  const safeNfts = (nfts || []).filter((c) => c && c.id && c.image);
  const safeGems = (gems || []).filter((g) => g && (g.base_token_address || g.token_address));
  const safeVol = (vol?.tokens || []).filter((t) => t && t.token_address && t.image && !STABLE_SYMS.has(String(t.symbol || "").toUpperCase()));

  const maxLen = Math.max(safeNfts.length, safeGems.length);
  for (let i = 0; i < maxLen && slides.length < 6; i++) {
    const c = safeNfts[i];
    if (c && !used.has("nft:" + c.id)) {
      used.add("nft:" + c.id);
      const supply = c.items != null ? c.items : c.total_supply;
      const floorPct = c.floor_change_24h_pct != null ? c.floor_change_24h_pct : null;
      slides.push({
        kind: "nft",
        id: c.id,
        eyebrow: "SOLANA NFT",
        title: dash(c.name, "Collection"),
        symbol: c.symbol || "NFT",
        image: c.image,
        primaryVal: c.floor_price_sol != null ? numID(c.floor_price_sol, 2, 2) + " SOL" : fmtUsd(c.floor_price_usd),
        secondaryVal: c.floor_price_usd != null ? fmtUsd(c.floor_price_usd) : "",
        pct: floorPct,
        meta: [
          c.volume_24h_usd != null ? "24h Vol " + fmtUsd(c.volume_24h_usd) : "",
          supply != null ? fmtCompact(supply) + " items" : "",
        ].filter(Boolean).join(" · ") || "Solana NFT Collection",
        attr: 'data-nft-id="' + esc(c.id) + '"',
        watchObj: {
          kind: "nft",
          id: c.id,
          name: c.name,
          symbol: c.symbol || c.name,
          logo: c.image,
          floor_price_usd: c.floor_price_usd,
          volume_24h_usd: c.volume_24h_usd,
          volume_change_24h_pct: floorPct,
          market_cap_usd: c.market_cap_usd,
        },
      });
    }
    const g = safeGems[i];
    if (g && slides.length < 6) {
      const addr = g.base_token_address || g.token_address;
      if (addr && !used.has(addr)) {
        used.add(addr);
        const age = g.age_hours != null ? g.age_hours : g.pool_age_hours;
        const sym = dash(g.base_symbol || g.symbol, "TOKEN");
        const nm = dash(g.base_name || g.name, sym);
        slides.push({
          kind: "token",
          address: addr,
          eyebrow: age != null ? "NEW GEM · " + fmtAgeShort(age) : "NEW GEM",
          title: nm,
          symbol: sym,
          image: g.image || null,
          primaryVal: fmtPrice(g.price_usd),
          secondaryVal: g.fdv_usd != null ? "FDV " + fmtUsd(g.fdv_usd) : "",
          pct: g.change_24h_pct,
          meta: [shortDex(g.dex), shortAddr(addr)].filter(Boolean).join(" · "),
          attr: 'data-gem-addr="' + esc(addr) + '"',
          watchObj: { address: addr, symbol: sym, name: nm, logo: g.image || null },
        });
      }
    }
  }

  for (const t of safeVol) {
    if (slides.length >= 6) break;
    if (used.has(t.token_address)) continue;
    used.add(t.token_address);
    const sym = dash(t.symbol, "TOKEN");
    const nm = dash(t.name, sym);
    slides.push({
      kind: "token",
      address: t.token_address,
      eyebrow: "MOST TRADED",
      title: nm,
      symbol: sym,
      image: t.image,
      primaryVal: fmtPrice(t.price_usd),
      secondaryVal: t.volume_24h_usd != null ? "24h Vol " + fmtUsd(t.volume_24h_usd) : "",
      pct: t.change_24h_pct,
      meta: "Solana Ecosystem · " + shortAddr(t.token_address),
      attr: 'data-gem-addr="' + esc(t.token_address) + '"',
      watchObj: { address: t.token_address, symbol: sym, name: nm, logo: t.image },
    });
  }
  return slides;
}

function spotlightSlideInnerHtml(s, idx, total) {
  if (!s) return "";
  const gradStyle = coinStyleFor(s.symbol || s.title);
  const bgImg = s.image
    ? '<img class="spot-art-glow" src="' + esc(s.image) + '" alt="" loading="eager" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">'
    : "";
  const monoText = esc((String(s.symbol || s.title || "?").replace(/[^A-Za-z0-9]/g, "") || "?").slice(0, 2).toUpperCase());
  const portrait =
    '<div class="spot-portrait' + (s.kind === "nft" ? " is-nft" : "") + '" style="' + gradStyle + '">' +
      '<span class="spot-portrait-fb">' + monoText + "</span>" +
      (s.image ? '<img src="' + esc(s.image) + '" alt="' + esc(s.title) + '" loading="eager" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">' : "") +
    "</div>";

  return (
    bgImg +
    '<div class="spot-content">' +
      '<div class="spot-badge-row">' +
        '<span class="spot-cat-pill">' + esc(s.eyebrow) + "</span>" +
        '<span class="spot-count">' + String(idx + 1).padStart(2, "0") + " / " + String(total).padStart(2, "0") + "</span>" +
      "</div>" +
      '<div class="spot-hero-body">' +
        portrait +
        '<div class="spot-info">' +
          '<div class="spot-title">' + esc(s.title) + "</div>" +
          '<div class="spot-sym">' + esc(s.symbol) + (s.secondaryVal ? " · " + esc(s.secondaryVal) : "") + "</div>" +
          '<div class="spot-price-row">' +
            '<span class="spot-price">' + esc(s.primaryVal) + "</span>" +
            (s.pct != null ? chip(s.pct) : "") +
          "</div>" +
          '<div class="spot-meta">' + esc(s.meta) + "</div>" +
        "</div>" +
      "</div>" +
      '<div class="spot-foot">' +
        '<div class="spot-dots" role="tablist" aria-label="Spotlight slides">' +
          Array.from({ length: total }, (_, i) => {
            const sl = spotlightSlides[i];
            const lbl = sl ? String(sl.symbol || sl.title || "").slice(0, 10) : String(i + 1);
            return '<button type="button" class="spot-dot' + (i === idx ? " is-on" : "") + '" data-spot-dot="' + i + '" aria-label="Slide ' + (i + 1) + '">' + esc(lbl) + "</button>";
          }).join("") +
        "</div>" +
        '<div class="spot-actions">' +
          rowWatchBtn(s.watchObj) +
          '<button type="button" class="btn sm is-white-pill" ' + s.attr + ">Inspect &rarr;</button>" +
        "</div>" +
      "</div>" +
    "</div>"
  );
}

function spotlightCardHtml(slides) {
  if (!slides || !slides.length) return "";
  if (spotlightIdx >= slides.length) spotlightIdx = 0;
  const cur = slides[spotlightIdx];
  return (
    '<section id="spotlight-card" class="card card-spotlight span-5" aria-label="Radar Spotlight Slideshow">' +
      '<div class="card-head spot-card-head">' +
        '<h2>' + panelMarkHtml("radar") + "Radar Spotlight</h2>" +
        '<div class="spot-nav-btns">' +
          '<button type="button" class="spot-arrow" data-spot-prev="1" aria-label="Previous spotlight">' + svgIcon("chevron", "sm") + "</button>" +
          '<button type="button" class="spot-arrow is-next" data-spot-next="1" aria-label="Next spotlight">' + svgIcon("chevron", "sm") + "</button>" +
        "</div>" +
      "</div>" +
      '<div id="spot-stage" class="spot-stage">' + spotlightSlideInnerHtml(cur, spotlightIdx, slides.length) + "</div>" +
    "</section>"
  );
}

function renderSpotlightSlide(newIdx) {
  if (!spotlightSlides.length) return;
  spotlightIdx = ((newIdx % spotlightSlides.length) + spotlightSlides.length) % spotlightSlides.length;
  const stage = $("#spot-stage");
  if (!stage) return;
  stage.classList.add("is-swapping");
  stage.innerHTML = spotlightSlideInnerHtml(spotlightSlides[spotlightIdx], spotlightIdx, spotlightSlides.length);
  requestAnimationFrame(() => stage.classList.remove("is-swapping"));
}

function startSpotlightTimer() {
  if (spotlightTimer) clearInterval(spotlightTimer);
  spotlightTimer = setInterval(() => {
    if (state.tab !== "home" || spotlightHoverPaused || document.hidden || spotlightSlides.length < 2) return;
    renderSpotlightSlide(spotlightIdx + 1);
  }, 5600);
}

function gemPosterCard(g) {
  const sym = dash(g.base_symbol || g.symbol, "–");
  const nm = esc(dash(g.base_name || g.name, "–"));
  const age = g.age_hours != null ? g.age_hours : g.pool_age_hours;
  const addr = g.base_token_address || g.token_address || "";
  const dexName = esc(shortDex(g.dex));
  const gradStyle = coinStyleFor(sym);
  const mono = esc((String(sym).replace(/[^A-Za-z0-9]/g, "") || "?").slice(0, 2).toUpperCase());
  const echoImg = g.image
    ? '<img class="poster-echo" src="' + esc(g.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">'
    : "";
  const pfp =
    '<div class="poster-pfp" style="' + gradStyle + '">' +
      '<span class="poster-pfp-fb">' + mono + "</span>" +
      (g.image ? '<img src="' + esc(g.image) + '" alt="' + esc(sym) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">' : "") +
    "</div>";

  return (
    '<div class="poster-card tap" data-gem-addr="' + esc(addr) + '" title="Inspect token details &amp; safety">' +
      echoImg +
      '<div class="poster-top">' +
        pfp +
        '<div class="poster-top-right">' +
          (g.change_24h_pct != null ? chip(g.change_24h_pct) : "") +
          rowWatchBtn(addr, g.base_symbol || g.symbol, g.base_name || g.name, g.image) +
        "</div>" +
      "</div>" +
      '<div class="poster-body">' +
        '<div class="t1 poster-title">' + nm + ' <span class="t1-sub">' + esc(sym) + "</span></div>" +
        '<div class="poster-price">' + esc(fmtPrice(g.price_usd)) + "</div>" +
        '<div class="poster-meta">' +
          "<span>" + dexName + "</span>" +
          (age != null ? "<span>· " + fmtAgeShort(age) + "</span>" : "") +
          (g.fdv_usd != null ? "<span>· FDV " + fmtUsd(g.fdv_usd) + "</span>" : "") +
          (g.thin_liquidity ? ' <span class="mpill warn">Thin liq</span>' : "") +
        "</div>" +
      "</div>" +
    "</div>"
  );
}

function nftPosterCard(c) {
  const supply = c.items != null ? c.items : c.total_supply;
  const floorPct = c.floor_change_24h_pct != null ? c.floor_change_24h_pct : null;
  const primaryUsd = c.floor_price_usd != null ? fmtUsd(c.floor_price_usd) : fmtUsd(c.market_cap_usd);
  const floorLabel = c.floor_price_sol != null ? numID(c.floor_price_sol, 2, 2) + " SOL" : primaryUsd;
  const gradStyle = coinStyleFor(c.name || c.symbol || "N");
  const mono = esc((String(c.name || "NFT").replace(/[^A-Za-z0-9]/g, "") || "NF").slice(0, 2).toUpperCase());

  return (
    '<div class="nft-poster tap" data-nft-id="' + esc(c.id || "") + '" title="Inspect collection">' +
      '<div class="nft-poster-art" style="' + gradStyle + '">' +
        '<span class="nft-poster-fb">' + mono + "</span>" +
        (c.image ? '<img src="' + esc(c.image) + '" alt="' + esc(c.name || "NFT") + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">' : "") +
        '<div class="nft-poster-overlay">' +
          (floorPct != null ? chip(floorPct) : "<span></span>") +
          rowWatchBtn({
            kind: "nft",
            id: c.id,
            name: c.name,
            symbol: c.symbol || c.name,
            logo: c.image,
            floor_price_usd: c.floor_price_usd,
            volume_24h_usd: c.volume_24h_usd,
            volume_change_24h_pct: floorPct,
            market_cap_usd: c.market_cap_usd,
          }) +
        "</div>" +
      "</div>" +
      '<div class="nft-poster-foot">' +
        '<div class="t1 nft-poster-title">' + esc(dash(c.name, "–")) + "</div>" +
        '<div class="nft-poster-nums">' +
          '<b>' + esc(floorLabel) + "</b>" +
          (c.floor_price_sol != null && primaryUsd !== "–" ? "<span>" + esc(primaryUsd) + "</span>" : "") +
        "</div>" +
        '<div class="poster-meta">' +
          (c.volume_24h_usd != null ? "<span>24h Vol " + fmtUsd(c.volume_24h_usd) + "</span>" : "") +
          (supply != null ? "<span>· " + fmtCompact(supply) + "</span>" : "") +
        "</div>" +
      "</div>" +
    "</div>"
  );
}

function mqTokenTile(t, isGlobal = false) {
  const sym = dash(t.base_symbol || t.symbol, "?");
  const nm = dash(t.base_name || t.name, sym);
  const addr = t.base_token_address || t.token_address;
  const attr = isGlobal
    ? (t.id ? ' data-global-coin="' + esc(t.id) + '"' : "")
    : (addr ? ' data-gem-addr="' + esc(addr) + '"' : (t.id ? ' data-vol-coin="' + esc(t.id) + '"' : ""));
  const mono = esc((String(sym).replace(/[^A-Za-z0-9]/g, "") || "?").slice(0, 2).toUpperCase());
  const gradStyle = coinStyleFor(sym);
  const pct = t.change_24h_pct;
  const pctStr = pct == null ? "" : (pct >= 0 ? "+" : "") + numID(pct, 1, 1) + "%";
  const pctCls = pct == null ? "is-flat" : (pct >= 0 ? "is-up" : "is-down");
  return (
    '<button type="button" class="mq-tile mq-tile-pfp"' + attr + ' title="' + esc(nm) + '">' +
      '<span class="mq-thumb-box' + (t.image ? "" : " no-img") + '">' +
        '<span class="mq-fb" style="' + gradStyle + '">' + mono + "</span>" +
        (t.image ? '<img class="mq-bg-glow" src="' + esc(t.image) + '" alt="" aria-hidden="true" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : "") +
        (t.image ? '<img class="mq-pfp-main" src="' + esc(t.image) + '" alt="' + esc(sym) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add(\'no-img\');this.remove()">' : "") +
      "</span>" +
      '<span class="mq-tile-meta">' +
        '<span class="mq-tile-row"><b>' + esc(sym.toUpperCase()) + '</b><span class="mq-pct ' + pctCls + '">' + esc(pctStr) + "</span></span>" +
        '<span class="mq-tile-sub">' + esc(fmtPrice(t.price_usd)) + "</span>" +
      "</span>" +
    "</button>"
  );
}

function mqNftTile(c, isGlobal = false) {
  const nm = dash(c.name, "Collection");
  const attr = c.id ? ' data-nft-id="' + esc(c.id) + '"' : "";
  const mono = esc((String(nm).replace(/[^A-Za-z0-9]/g, "") || "NF").slice(0, 2).toUpperCase());
  const gradStyle = coinStyleFor(nm);
  const pct = c.floor_change_24h_pct;
  const pctStr = pct == null ? "" : (pct >= 0 ? "+" : "") + numID(pct, 1, 1) + "%";
  const pctCls = pct == null ? "is-flat" : (pct >= 0 ? "is-up" : "is-down");
  const floorStr = !isGlobal && c.floor_price_sol != null
    ? numID(c.floor_price_sol, 2, 2) + " SOL"
    : (c.floor_price_usd != null ? fmtUsd(c.floor_price_usd) : (c.volume_24h_usd != null ? fmtUsd(c.volume_24h_usd) : "–"));
  return (
    '<button type="button" class="mq-tile mq-tile-nft"' + attr + ' title="' + esc(nm) + '">' +
      '<span class="mq-nft-cover" style="' + gradStyle + '">' +
        '<span class="mq-fb">' + mono + "</span>" +
        (c.image ? '<img src="' + esc(c.image) + '" alt="' + esc(nm) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">' : "") +
        (pctStr ? '<span class="mq-float-pct ' + pctCls + '">' + esc(pctStr) + "</span>" : "") +
      "</span>" +
      '<span class="mq-tile-meta">' +
        '<span class="mq-tile-name">' + esc(nm) + "</span>" +
        '<span class="mq-tile-sub">Floor ' + esc(floorStr) + "</span>" +
      "</span>" +
    "</button>"
  );
}

function fillMarqueeList(items, minCount = 16) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return [];
  const out = [];
  while (out.length < minCount) out.push(...list);
  return out;
}

function marqueeStripHtml(label, dir, itemsHtml) {
  if (!itemsHtml) return "";
  return (
    '<div class="mq-row">' +
      '<div class="mq-row-head">' +
        '<span class="mq-label">' + esc(label) + "</span>" +
      "</div>" +
      '<div class="mq-viewport" data-mq-dir="' + esc(dir) + '">' +
        '<div class="mq-track mq-' + dir + '">' +
          '<div class="mq-set">' + itemsHtml + "</div>" +
          '<div class="mq-set" aria-hidden="true">' + itemsHtml + "</div>" +
        "</div>" +
      "</div>" +
    "</div>"
  );
}

const mqActiveViewports = new Set();
let mqRafId = 0;
let mqLastTs = 0;

function tickMarquees(ts) {
  if (!mqLastTs) mqLastTs = ts;
  const dt = Math.min(0.064, Math.max(0.001, (ts - mqLastTs) / 1000));
  mqLastTs = ts;
  const reduceMotion = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const now = performance.now();

  for (const vp of mqActiveViewports) {
    if (!vp.isConnected) {
      mqActiveViewports.delete(vp);
      continue;
    }
    const track = vp.firstElementChild;
    if (!track) continue;
    const half = Math.floor(track.scrollWidth / 2);
    if (half <= vp.clientWidth || !vp.clientWidth) continue;

    if (!vp._mqInited) {
      vp._mqInited = true;
      vp.scrollLeft = Math.floor(half * 0.5);
      vp._mqPos = vp.scrollLeft;
    }

    if (!vp._mqDrag && !vp._mqHover && !reduceMotion && now >= (vp._mqPauseUntil || 0)) {
      const speed = vp.dataset.mqDir === "right" ? -28 : 28;
      const prev = vp._mqPos != null ? vp._mqPos : vp.scrollLeft;
      let next = prev + speed * dt;
      if (next <= 2) next += half;
      else if (next >= half + 2) next -= half;
      vp._mqPos = next;
      vp.scrollLeft = next;
    }
  }

  if (mqActiveViewports.size > 0) {
    mqRafId = requestAnimationFrame(tickMarquees);
  } else {
    mqRafId = 0;
    mqLastTs = 0;
  }
}

function initMarqueeScroll(root) {
  if (!root) return;
  root.querySelectorAll(".mq-viewport").forEach((vp) => {
    if (vp._mqBound) {
      mqActiveViewports.add(vp);
      return;
    }
    vp._mqBound = true;
    const track = vp.firstElementChild;
    const halfNow = track ? Math.floor(track.scrollWidth / 2) : 0;
    if (halfNow > vp.clientWidth && vp.clientWidth > 0) {
      vp._mqInited = true;
      vp.scrollLeft = Math.floor(halfNow * 0.5);
      vp._mqPos = vp.scrollLeft;
    }

    const pauseBriefly = (ms = 1400) => {
      vp._mqPauseUntil = performance.now() + ms;
    };

    const wrapIfNeeded = () => {
      if (vp._mqDrag) return;
      const t = vp.firstElementChild;
      const half = t ? Math.floor(t.scrollWidth / 2) : 0;
      if (half <= vp.clientWidth || !vp.clientWidth) return;
      if (vp.scrollLeft <= 2) {
        vp.scrollLeft += half;
        vp._mqPos = vp.scrollLeft;
      } else if (vp.scrollLeft >= half + 2 && vp.scrollWidth - vp.clientWidth > half + 4) {
        vp.scrollLeft -= half;
        vp._mqPos = vp.scrollLeft;
      }
    };

    vp.addEventListener("touchstart", () => pauseBriefly(2200), { passive: true });
    vp.addEventListener("touchend", () => { pauseBriefly(1400); setTimeout(wrapIfNeeded, 180); }, { passive: true });
    vp.addEventListener("wheel", () => { pauseBriefly(1400); wrapIfNeeded(); }, { passive: true });
    vp.addEventListener("mouseenter", () => { vp._mqHover = true; });
    vp.addEventListener("mouseleave", () => { vp._mqHover = false; });
    vp.addEventListener("scroll", () => {
      if (vp._mqDrag) {
        vp._mqPos = vp.scrollLeft;
        return;
      }
      if (vp._mqPos != null && Math.abs(vp.scrollLeft - Math.round(vp._mqPos)) > 2.5) {
        pauseBriefly(1400);
        wrapIfNeeded();
        vp._mqPos = vp.scrollLeft;
      }
    }, { passive: true });

    let downX = 0;
    let startLeft = 0;
    let pointerActive = false;
    vp.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") return;
      pointerActive = true;
      downX = e.clientX;
      startLeft = vp.scrollLeft;
      vp._mqDragged = false;
    });
    vp.addEventListener("pointermove", (e) => {
      if (!pointerActive || e.pointerType === "touch") return;
      const dx = e.clientX - downX;
      if (!vp._mqDrag && Math.abs(dx) > 6) {
        vp._mqDrag = true;
        vp._mqDragged = true;
        vp.classList.add("is-dragging");
        try { vp.setPointerCapture(e.pointerId); } catch {}
      }
      if (vp._mqDrag) {
        const t = vp.firstElementChild;
        const half = t ? Math.floor(t.scrollWidth / 2) : 0;
        let target = startLeft - dx;
        if (half > vp.clientWidth) {
          if (target <= 2) { startLeft += half; target += half; }
          else if (target >= half + 2) { startLeft -= half; target -= half; }
        }
        vp.scrollLeft = target;
        vp._mqPos = vp.scrollLeft;
        pauseBriefly(1400);
      }
    });
    const endDrag = (e) => {
      if (!pointerActive) return;
      pointerActive = false;
      if (vp._mqDrag) {
        vp._mqDrag = false;
        vp.classList.remove("is-dragging");
        pauseBriefly(1200);
        try { if (e && e.pointerId != null) vp.releasePointerCapture(e.pointerId); } catch {}
        setTimeout(() => { vp._mqDragged = false; }, 90);
      }
    };
    vp.addEventListener("pointerup", endDrag);
    vp.addEventListener("pointercancel", endDrag);
    vp.addEventListener("click", (e) => {
      if (vp._mqDragged) {
        vp._mqDragged = false;
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    mqActiveViewports.add(vp);
  });

  if (mqActiveViewports.size > 0 && !mqRafId) {
    mqRafId = requestAnimationFrame(tickMarquees);
  }
}

function marqueeShowcaseWrapHtml(id, ariaLabel, rows) {
  const html = rows.filter(Boolean).join("");
  if (!html) return "";
  return '<section id="' + esc(id) + '" class="marquee-showcase span-12" aria-label="' + esc(ariaLabel) + '">' + html + "</section>";
}

function sortNftsByChange(collections, limit = 14) {
  return [...(collections || []).filter((c) => c && c.image)]
    .sort((a, b) => (b.floor_change_24h_pct ?? -Infinity) - (a.floor_change_24h_pct ?? -Infinity))
    .slice(0, limit);
}

function solanaMarqueeShowcaseHtml(g, n, v) {
  const rawGems = (g?.gems || []).filter(Boolean);
  const gemSrc = rawGems.length ? rawGems : (v?.tokens || []).filter((t) => t && t.image).slice(0, 14);
  const gemTiles = fillMarqueeList(gemSrc, 16);
  const solNftGems = fillMarqueeList(sortNftsByChange(n?.collections, 14), 16);
  return marqueeShowcaseWrapHtml("marquee-showcase", "Live Solana Visual Feed", [
    gemTiles.length ? marqueeStripHtml("Solana Gems →", "right", gemTiles.map((t) => mqTokenTile(t, false)).join("")) : "",
    solNftGems.length ? marqueeStripHtml("Trending Solana NFTs ←", "left", solNftGems.map((c) => mqNftTile(c, false)).join("")) : "",
  ]);
}

function nftPairMarqueeHtml(id, ariaLabel, collections, isGlobal = false) {
  const allNfts = (collections || []).filter((c) => c && c.image);
  const topNfts = fillMarqueeList(
    [...allNfts].sort((a, b) => (b.market_cap_usd ?? b.volume_24h_usd ?? 0) - (a.market_cap_usd ?? a.volume_24h_usd ?? 0)).slice(0, 14),
    16,
  );
  const trendingNfts = fillMarqueeList(sortNftsByChange(allNfts, 14), 16);
  return marqueeShowcaseWrapHtml(id, ariaLabel, [
    topNfts.length ? marqueeStripHtml("Top NFT →", "right", topNfts.map((c) => mqNftTile(c, isGlobal)).join("")) : "",
    trendingNfts.length ? marqueeStripHtml("Trending NFT ←", "left", trendingNfts.map((c) => mqNftTile(c, isGlobal)).join("")) : "",
  ]);
}

function globalMarqueeShowcaseHtml(ng) {
  return nftPairMarqueeHtml("global-marquee-showcase", "Live Global NFT Visual Feed", ng?.collections, true);
}

function solanaMarketMarqueeHtml(nftsAll) {
  return nftPairMarqueeHtml("solana-marquee-showcase", "Live Solana NFT Visual Feed", nftsAll, false);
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

  const solMarket = t && t.market;
  const quickPresets = WALLET_PRESETS.map((p) =>
    '<a href="#' + esc(p.address) + '" class="qchip" data-open-wallet="' + esc(p.address) + '">' +
    esc(p.label) + "</a>",
  ).join("");
  const totalVol = Number(v.total_volume_24h_usd || 0);
  const nativeVol = Number(v.native_volume_24h_usd || 0);
  const nativeSharePct = totalVol > 0 ? Math.min(100, Math.max(4, Math.round((nativeVol / totalVol) * 100))) : 0;

  $("#home-root").innerHTML =
    (gr ? weatherHeroHtml(gr) : "") +
    '<section id="solana-pulse-card" class="card card-hero card-solana span-5">' +
      solWatermarkHtml("home") +
      '<div class="card-head"><h2>' + solMarkHtml("home") + '02 // Solana Pulse</h2><span class="head-badge-group">' + deskLiveBadgeHtml() + '<span class="head-badge">' + svgIcon("clock", "sm") + "24h</span></span></div>" +
      '<div class="big">' + fmtUsd(v.total_volume_24h_usd) + "</div>" +
      '<p class="hero-sub"><span>' + v.tokens.length + " top coins</span><span>·</span><span>Updated " + relTime(epCache["volume"]?.ts || Date.now()) + "</span></p>" +
      '<div class="pulse-ratio-wrap">' +
        '<div class="pulse-ratio-meta"><span>Native share (non-stables)</span><b>' + nativeSharePct + "%</b></div>" +
        '<div class="pulse-ratio-bar"><i style="width:' + nativeSharePct + '%"></i></div>' +
      "</div>" +
      '<div class="pulse-split">' +
        '<div class="pulse-box"><div class="pulse-l">' + svgIcon("activity", "sm") + 'Native (no stables)</div><div class="pulse-v">' + fmtUsd(v.native_volume_24h_usd) + "</div></div>" +
        '<div class="pulse-box"><div class="pulse-l">' + svgIcon("radar", "sm") + 'SOL Price</div><div class="pulse-v">' + (solMarket?.price_usd != null ? fmtPrice(solMarket.price_usd) : "–") + " " + (solMarket?.change_24h_pct != null ? chip(solMarket.change_24h_pct) : "") + "</div></div>" +
      "</div>" +
      '<div class="preset-row"><span class="preset-label">Wallet Radar:</span>' + quickPresets + "</div>" +
    "</section>" +

    solanaMarqueeShowcaseHtml(g, n, v) +

    safetyScannerCardHtml();

  refreshWatchlistBox();
  scheduleCardDepth();
  initMarqueeScroll($("#home-root"));
  dismissSplash();

  if (!lastGlobalMarketState) {
    ep("globalMarket", "/api/market/global", 25000).then((gm) => {
      if (gm) lastGlobalMarketState = gm;
    });
  }
}

/* ---------------- MARKET (Solana Spotlight ↔ All Market) ---------------- */

const INITIAL_MARKET_ITEMS = 10;
const marketExpanded = {
  solanaTop: false,
  solanaGainers: false,
  volume: false,
  gems: false,
  nfts: false,
  globalTop: false,
  globalGainers: false,
  globalVolume: false,
};
let lastMarketState = null;
let lastGlobalMarketState = null;
let lastGlobalNftsState = null;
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

function balanceTrioLists(top, gain, vol) {
  const nonEmpty = [top.length, gain.length, vol.length].filter((n) => n > 0);
  if (nonEmpty.length < 2) return [top, gain, vol];
  const cap = Math.min(...nonEmpty);
  return [top.slice(0, cap), gain.slice(0, cap), vol.slice(0, cap)];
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
    titleHtml: '<div class="t1">' + esc(dash(c.name, "–")) + ' <span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml(leftParts, badge) + vbar,
    numHtml: numInlineHtml(fmtPrice(c.price_usd), c.change_24h_pct),
    watchHtml: watchArg,
  });
}

function solanaCoinRow(t, { mode = "mcap", maxVol = 1, idx = 0 } = {}) {
  const sym = dash(t.symbol, "–");
  const addr = t.token_address || "";
  const clickAttr = addr
    ? ' data-gem-addr="' + esc(addr) + '"'
    : (t.id ? ' data-vol-coin="' + esc(t.id) + '"' : "");
  const leftParts = ['<span class="mval">#' + (idx + 1) + "</span>"];
  if (mode === "mcap") {
    if (t.market_cap_usd != null) leftParts.push("<span>MCap " + fmtUsd(t.market_cap_usd) + "</span>");
  } else {
    if (t.volume_24h_usd != null) leftParts.push("<span>Vol " + fmtUsd(t.volume_24h_usd) + "</span>");
  }
  if (STABLE_SYMS.has(String(sym).toUpperCase()) && mode === "volume") {
    leftParts.push("<span>Stablecoin</span>");
  }
  const vbar = mode === "volume"
    ? '<div class="vbar"><i data-w="' + Math.max(4, Math.round(((t.volume_24h_usd || 0) / maxVol) * 100)) + '"></i></div>'
    : "";
  return rowCardHtml({
    cls: clickAttr ? "tap" : "",
    attr: clickAttr,
    title: "Inspect token details & safety",
    avatar: avatarHtml(t.image, sym),
    titleHtml: '<div class="t1">' + esc(dash(t.name, "–")) + ' <span class="t1-sub">' + esc(sym) + "</span></div>",
    subHtml: metaLineHtml(leftParts) + vbar,
    numHtml: numInlineHtml(fmtPrice(t.price_usd), t.change_24h_pct),
    watchHtml: addr ? rowWatchBtn(addr, t.symbol, t.name, t.image) : "",
  });
}

function renderMarketCards(v, nftsAll) {
  const root = $("#market-root");
  if (!root || !v) return;
  const allTokens = Array.isArray(v.tokens) ? v.tokens : [];
  const rawTop = [...allTokens]
    .filter((t) => (t.market_cap_usd ?? 0) > 0)
    .sort((a, b) => (b.market_cap_usd ?? 0) - (a.market_cap_usd ?? 0))
    .slice(0, 50);
  const rawGain = [...allTokens]
    .filter((t) => !STABLE_SYMS.has(String(t.symbol || "").toUpperCase()) && t.change_24h_pct != null && ((t.market_cap_usd ?? 0) >= 1e6 || (t.volume_24h_usd ?? 0) >= 250e3))
    .sort((a, b) => (b.change_24h_pct ?? -Infinity) - (a.change_24h_pct ?? -Infinity))
    .slice(0, 50);
  const rawVol = [...allTokens]
    .filter((t) => (t.volume_24h_usd ?? 0) > 0)
    .sort((a, b) => (b.volume_24h_usd ?? 0) - (a.volume_24h_usd ?? 0))
    .slice(0, 50);
  const [topAll, gainAll, volAll] = balanceTrioLists(rawTop, rawGain, rawVol);
  const maxVol = Math.max(1, ...volAll.map((t) => t.volume_24h_usd || 0));

  const topShown = marketExpanded.solanaTop ? topAll : topAll.slice(0, INITIAL_MARKET_ITEMS);
  const gainShown = marketExpanded.solanaGainers ? gainAll : gainAll.slice(0, INITIAL_MARKET_ITEMS);
  const volShown = marketExpanded.volume ? volAll : volAll.slice(0, INITIAL_MARKET_ITEMS);

  const colCount = [topAll.length, gainAll.length, volAll.length].filter(Boolean).length;
  const trioSpan = colCount === 3 ? "span-4" : colCount === 2 ? "span-6" : "span-12";

  root.innerHTML =
    marketScopeBarHtml("solana") +
    '<section class="card card-hero card-solana span-12">' +
      solWatermarkHtml("mkt") +
      '<div class="card-head"><h2>' + solMarkHtml("mkt") + 'Solana Volume</h2><span class="head-badge-group">' + deskLiveBadgeHtml() + '<span class="head-badge">' + svgIcon("clock", "sm") + "24h</span></span></div>" +
      '<div class="big">' + fmtUsd(v.total_volume_24h_usd) + "</div>" +
      '<div class="mpills" style="margin-top:6px">' +
        '<span class="mpill teal">' + svgIcon("activity", "sm") + "Native: " + fmtUsd(v.native_volume_24h_usd) + "</span>" +
        '<span class="mpill">' + svgIcon("layers", "sm") + "Stablecoins: " + fmtUsd(v.stablecoin_volume_24h_usd) + "</span>" +
        '<span class="mpill">' + svgIcon("clock", "sm") + "Refreshes 60s</span>" +
      "</div>" +
      (v.note ? '<p class="fine">' + esc(v.note) + "</p>" : "") +
    "</section>" +
    solanaMarketMarqueeHtml(nftsAll) +

    (topAll.length
      ? '<section class="card global-trio-card sol-trio-card ' + trioSpan + '">' +
        '<div class="card-head"><h2>' + panelMarkHtml("globe", "blue") + 'Top Solana Coins</h2><span class="head-badge">MCap · ' + topShown.length + (topAll.length > topShown.length ? "/" + topAll.length : "") + "</span></div>" +
        '<p class="desc">Largest Solana ecosystem tokens ranked by market capitalization.</p>' +
        '<div class="rows">' + topShown.map((t, idx) => solanaCoinRow(t, { mode: "mcap", idx })).join("") + "</div>" +
        marketMoreBtn("solanaTop", topAll.length) +
      "</section>"
      : "") +

    (gainAll.length
      ? '<section class="card global-trio-card sol-trio-card ' + trioSpan + '">' +
        '<div class="card-head"><h2>' + panelMarkHtml("arrowUp", "emerald") + 'Solana Gainers</h2><span class="head-badge">24h · ' + gainShown.length + (gainAll.length > gainShown.length ? "/" + gainAll.length : "") + "</span></div>" +
        '<p class="desc">Strongest 24h percentage movers among liquid Solana tokens.</p>' +
        '<div class="rows">' + gainShown.map((t, idx) => solanaCoinRow(t, { mode: "gainer", idx })).join("") + "</div>" +
        marketMoreBtn("solanaGainers", gainAll.length) +
      "</section>"
      : "") +

    (volAll.length
      ? '<section class="card global-trio-card sol-trio-card ' + trioSpan + '">' +
        '<div class="card-head"><h2>' + panelMarkHtml("activity", "indigo") + 'Solana Most Traded</h2><span class="head-badge">' + svgIcon("clock", "sm") + "24h · " + volShown.length + (volAll.length > volShown.length ? "/" + volAll.length : "") + "</span></div>" +
        '<p class="desc">Highest 24h trading volume across Solana DEX &amp; CEX pairs.</p>' +
        '<div class="rows">' + volShown.map((t, idx) => solanaCoinRow(t, { mode: "volume", maxVol, idx })).join("") + "</div>" +
        marketMoreBtn("volume", volAll.length) +
      "</section>"
      : "");
  animateBars(root);
  syncDesktopNav();
  renderSidebarWatchlist();
  scheduleCardDepth();
  initMarqueeScroll(root);
}

function renderGlobalMarketCards(gm, ng) {
  const root = $("#market-root");
  if (!root || !gm) return;
  const ov = gm.overview || {};
  const rawTop = Array.isArray(gm.top_coins) ? gm.top_coins : [];
  const rawGain = Array.isArray(gm.gainers) ? gm.gainers : [];
  const rawVol = Array.isArray(gm.most_traded) ? gm.most_traded : [];
  const [topAll, gainAll, volAll] = balanceTrioLists(rawTop, rawGain, rawVol);
  const maxVol = Math.max(1, ...volAll.map((c) => c.volume_24h_usd || 0));

  const topShown = marketExpanded.globalTop ? topAll : topAll.slice(0, INITIAL_MARKET_ITEMS);
  const gainShown = marketExpanded.globalGainers ? gainAll : gainAll.slice(0, INITIAL_MARKET_ITEMS);
  const volShown = marketExpanded.globalVolume ? volAll : volAll.slice(0, INITIAL_MARKET_ITEMS);

  const colCount = [topAll.length, gainAll.length, volAll.length].filter(Boolean).length;
  const trioSpan = colCount === 3 ? "span-4" : colCount === 2 ? "span-6" : "span-12";

  root.innerHTML =
    marketScopeBarHtml("global") +
    '<section class="card card-hero card-coingecko span-12">' +
      cgWatermarkHtml() +
      '<div class="card-head"><h2>' + cgMarkHtml("globe") + 'Global Crypto Market</h2><span class="head-badge-group">' + deskLiveBadgeHtml() + '<span class="head-badge">' + svgIcon("globe", "sm") + "All Networks · 24h</span></span></div>" +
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
    globalMarqueeShowcaseHtml(ng || lastGlobalNftsState) +

    (topAll.length
      ? '<section class="card global-trio-card ' + trioSpan + '">' +
        '<div class="card-head"><h2>' + panelMarkHtml("globe", "blue") + 'Top Global Coins</h2><span class="head-badge">MCap · ' + topShown.length + (topAll.length > topShown.length ? "/" + topAll.length : "") + "</span></div>" +
        '<p class="desc">Largest cryptocurrencies across all networks. Solana assets highlighted.</p>' +
        '<div class="rows">' + topShown.map((c, idx) => globalCoinRow(c, { mode: "mcap", idx })).join("") + "</div>" +
        marketMoreBtn("globalTop", topAll.length) +
      "</section>"
      : "") +

    (gainAll.length
      ? '<section class="card global-trio-card ' + trioSpan + '">' +
        '<div class="card-head"><h2>' + panelMarkHtml("arrowUp", "emerald") + 'Global Gainers</h2><span class="head-badge">24h · ' + gainShown.length + (gainAll.length > gainShown.length ? "/" + gainAll.length : "") + "</span></div>" +
        '<p class="desc">Strongest 24h movers among liquid global market-cap leaders.</p>' +
        '<div class="rows">' + gainShown.map((c, idx) => globalCoinRow(c, { mode: "gainer", idx })).join("") + "</div>" +
        marketMoreBtn("globalGainers", gainAll.length) +
      "</section>"
      : "") +

    (volAll.length
      ? '<section class="card global-trio-card ' + trioSpan + '">' +
        '<div class="card-head"><h2>' + panelMarkHtml("activity", "indigo") + 'Global Most Traded</h2><span class="head-badge">' + svgIcon("clock", "sm") + "24h · " + volShown.length + (volAll.length > volShown.length ? "/" + volAll.length : "") + "</span></div>" +
        '<p class="desc">Highest 24h trading volume across global exchanges &amp; networks.</p>' +
        '<div class="rows">' + volShown.map((c, idx) => globalCoinRow(c, { mode: "volume", maxVol, idx })).join("") + "</div>" +
        marketMoreBtn("globalVolume", volAll.length) +
      "</section>"
      : "");

  animateBars(root);
  syncDesktopNav();
  renderSidebarWatchlist();
  scheduleCardDepth();
  initMarqueeScroll(root);
}

async function loadMarket() {
  const root = $("#market-root");
  if (!root) return;
  const targetScope = state.marketScope === "global" ? "global" : "solana";
  const seq = ++marketLoadSeq;

  if (targetScope === "global") {
    if (lastGlobalMarketState) {
      renderGlobalMarketCards(lastGlobalMarketState, lastGlobalNftsState);
    } else {
      root.innerHTML = marketScopeBarHtml("global") + skeletonCards(4);
    }
    const [gm, ng] = await Promise.all([
      ep("globalMarket", "/api/market/global", 25000),
      ep("nftsGlobal", "/api/nfts/global", 25000),
    ]);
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
    if (ng) lastGlobalNftsState = ng;
    renderGlobalMarketCards(gm, ng || lastGlobalNftsState);
    dismissSplash();
    return;
  }

  if (lastMarketState) {
    renderMarketCards(lastMarketState.v, lastMarketState.nftsAll);
  } else {
    root.innerHTML = marketScopeBarHtml("solana") + skeletonCards(4);
  }
  const [v, n] = await Promise.all([
    ep("volume", "/api/volume", 15000),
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

  const nftsAll = [...(n?.collections || [])];
  lastMarketState = { v, nftsAll };
  renderMarketCards(v, nftsAll);
  dismissSplash();

  // Warm global market & NFTs in the background so switching to All Market is instant
  if (!lastGlobalMarketState) {
    ep("globalMarket", "/api/market/global", 25000).then((gm) => {
      if (gm) lastGlobalMarketState = gm;
    });
  }
  if (!lastGlobalNftsState) {
    ep("nftsGlobal", "/api/nfts/global", 25000).then((ng) => {
      if (ng) lastGlobalNftsState = ng;
    });
  }
}

/* ---------------- PORTFOLIO (Wallet Radar) ---------------- */

let pfSrc = null;
let pfAddr = null;
let pfTs = 0;
let pfData = null;
let pfContext = null;
let pfLoadSeq = 0;
let showDustHoldings = false;

function extractSolanaAddress(raw) {
  const cleaned = String(raw || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!cleaned) return "";
  if (SOLANA_ADDR_RE.test(cleaned)) return cleaned;
  const urlMatch = cleaned.match(/(?:account|address|wallet|token|tokens|blink)\/([1-9A-HJ-NP-Za-km-z]{32,44})/i);
  if (urlMatch && SOLANA_ADDR_RE.test(urlMatch[1])) return urlMatch[1];
  const tokenMatch = cleaned.match(/(?:^|[^1-9A-HJ-NP-Za-km-z])([1-9A-HJ-NP-Za-km-z]{32,44})(?:$|[^1-9A-HJ-NP-Za-km-z])/);
  if (tokenMatch && SOLANA_ADDR_RE.test(tokenMatch[1])) return tokenMatch[1];
  return "";
}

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

function portfolioPresetsHtml() {
  const recent = getRecentWallets().filter((a) => !WALLET_PRESETS.some((p) => p.address === a));
  const connectedChip = connectedWallet && connectedWallet.address
    ? '<a href="#' + esc(connectedWallet.address) + '" class="qchip is-live" data-preset-wallet="' + esc(connectedWallet.address) + '">' +
      svgIcon("wallet", "sm") + esc(connectedWallet.name) + " (" + shortAddr(connectedWallet.address) + ")</a>"
    : "";
  return [
    connectedChip,
    ...WALLET_PRESETS.map((p) =>
      '<a href="#' + esc(p.address) + '" class="qchip" data-preset-wallet="' + esc(p.address) + '">' +
      esc(p.label) + " (" + shortAddr(p.address) + ")</a>",
    ),
    ...recent.filter((a) => !connectedWallet || a !== connectedWallet.address).map((addr) =>
      '<a href="#' + esc(addr) + '" class="qchip" data-preset-wallet="' + esc(addr) + '">' +
      shortAddr(addr) + "</a>",
    ),
  ].filter(Boolean).join("");
}

function portfolioFormHtml(initialValue = "", errorMsg = "") {
  const presetBtns = portfolioPresetsHtml();
  return (
    '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("radar", "blue") + 'Wallet Radar</h2><span class="head-badge-group">' + deskLiveBadgeHtml() + '<span class="head-badge">' + svgIcon("shieldCheck", "sm") + "Read-only</span></span></div>" +
      '<p class="desc">Connect a wallet or paste any Solana address to inspect balances, PnL, RWA &amp; safety.</p>' +
      '<form id="wallet-form" autocomplete="off">' +
        '<div class="cmdbar">' +
          '<span class="cmdbar-ico" aria-hidden="true">' + svgIcon("radar", "md") + "</span>" +
          '<input type="text" id="wallet-input" class="cmdbar-input" value="' + esc(initialValue) + '" placeholder="Paste Solana wallet address…" spellcheck="false" autocomplete="off">' +
          '<button type="submit" id="wallet-inspect-btn" class="btn cmdbar-btn">Inspect</button>' +
          '<button type="button" id="connect-wallet-btn" class="btn ghost cmdbar-btn">' + svgIcon("wallet", "sm") + (connectedWallet ? esc(connectedWallet.name) : "Connect") + "</button>" +
        "</div>" +
        '<p id="wallet-form-err" class="fine" style="color:var(--red-deep);margin:7px 2px 0;' + (errorMsg ? "" : "display:none") + '">' + esc(errorMsg) + "</p>" +
      "</form>" +
      '<div class="preset-row" id="wallet-preset-row"><span class="preset-label">Try:</span>' + presetBtns + "</div>" +
    "</section>"
  );
}

function syncPortfolioFormChrome() {
  const presetRow = $("#wallet-preset-row");
  if (presetRow) {
    presetRow.innerHTML = '<span class="preset-label">Try:</span>' + portfolioPresetsHtml();
  }
  const connBtn = $("#connect-wallet-btn");
  if (connBtn) {
    connBtn.innerHTML = svgIcon("wallet", "sm") + (connectedWallet ? esc(connectedWallet.name) : "Connect");
  }
}

function allocationBarHtml(holdings, totalUsd) {
  if (!holdings || !holdings.length) return "";
  const priced = holdings.filter((h) => (h.value_usd ?? 0) > 0);
  if (!priced.length) return "";
  const pricedSum = priced.reduce((s, h) => s + (h.value_usd ?? 0), 0);
  const denom = Math.max(Number(totalUsd) || 0, pricedSum);
  if (!(denom > 0)) return "";
  const top = priced.slice(0, 5);
  const rest = priced.slice(5);
  const other = Math.max(0, denom - top.reduce((s, h) => s + (h.value_usd ?? 0), 0));

  const formatShare = (pct) => (pct > 0 && pct < 0.1 ? "<0.1%" : pct.toFixed(1) + "%");
  const slices = top.map((h, i) => {
    const val = h.value_usd ?? 0;
    const pct = (val / denom) * 100;
    return {
      label: dash(h.symbol, "Token"),
      legendLabel: dash(h.symbol, "Token"),
      pct,
      pctText: formatShare(pct),
      color: ALLOC_COLORS[i % ALLOC_COLORS.length],
    };
  });
  if (rest.length > 0 && other > 0) {
    const pct = (other / denom) * 100;
    const otherLabel = "Other (" + rest.length + " · " + fmtUsd(other) + ")";
    slices.push({
      label: "Other",
      legendLabel: otherLabel,
      pct,
      pctText: formatShare(pct),
      color: ALLOC_COLORS[5],
    });
  }

  return (
    '<div class="alloc-bar" aria-label="Portfolio allocation">' +
      slices.map((s) => '<span class="alloc-seg" style="width:' + Math.max(1.5, s.pct).toFixed(2) + "%;background:" + s.color + '" title="' + esc(s.legendLabel + " " + s.pctText) + '"></span>').join("") +
    "</div>" +
    '<div class="alloc-legend">' +
      slices.map((s) => '<span class="alloc-item"><span class="alloc-dot" style="background:' + s.color + '"></span>' + esc(s.legendLabel) + " " + esc(s.pctText) + "</span>").join("") +
    "</div>"
  );
}

function portfolioEmptyGuideHtml() {
  return (
    '<section class="card span-7">' +
      '<div class="card-head"><h2>' + panelMarkHtml("shieldCheck", "emerald") + 'What Wallet Radar Checks</h2><span class="head-badge">SPL + Native SOL</span></div>' +
      '<p class="desc">Inspect any Solana wallet read-only — no signing required unless you execute an explicit swap.</p>' +
      '<div class="dl-grid" style="margin-top:12px">' +
        statTile("Portfolio & Share", "Full SPL + SOL", "wallet") +
        statTile("Realized & Open PnL", "All-time trades", "arrowUp") +
        statTile("Token Safety Check", "Mint · Freeze · Trust", "shieldCheck") +
        statTile("RWA Exposure", "Tokenized issuers", "layers") +
      "</div>" +
    "</section>" +
    '<section class="card span-5">' +
      '<div class="card-head"><h2>' + panelMarkHtml("coins", "blue") + 'Quick Demo Wallets</h2><span class="head-badge">1-Tap Load</span></div>' +
      '<p class="desc">Pick a preset whale wallet to test PnL, tokenized stocks (RWA), and safety flags immediately.</p>' +
      '<div class="rows" style="margin-top:8px">' +
        WALLET_PRESETS.map((p) =>
          '<div role="button" tabindex="0" class="row compact tap" data-preset-wallet="' + esc(p.address) + '">' +
            '<span class="coin" style="' + coinStyleFor(p.label) + '">' + esc(p.label.slice(0, 2).toUpperCase()) + "</span>" +
            '<div class="row-main"><div class="row-top"><div class="t1">' + esc(p.label) + '</div></div><div class="t2 mono">' + esc(shortAddr(p.address)) + "</div></div>" +
          "</div>",
        ).join("") +
      "</div>" +
    "</section>"
  );
}

function rwaExposureCardHtml(holdings, totalUsd, rwaByAddr, spanCls = "span-5") {
  if (!rwaByAddr || !holdings || !holdings.length) return "";
  const matched = holdings.filter((h) => rwaByAddr[h.token_address || h.address]);
  if (!matched.length) return "";
  const rwaValue = matched.reduce((s, h) => s + (h.value_usd ?? 0), 0);
  const sharePct = totalUsd > 0 ? (rwaValue / totalUsd) * 100 : 0;
  const issuers = [...new Set(matched.map((h) => rwaByAddr[h.token_address || h.address].issuer).filter(Boolean))];
  return (
    '<section class="card ' + spanCls + '">' +
      '<div class="card-head"><h2>' + panelMarkHtml("layers", "teal") + 'Tokenized Assets</h2><span class="head-badge">' + svgIcon("layers", "sm") + matched.length + " RWA</span></div>" +
      '<div class="big" style="font-size:26px;font-weight:800;margin:6px 0 4px">' + fmtUsd(rwaValue) + "</div>" +
      '<div class="mpills">' +
        '<span class="mpill teal">' + sharePct.toFixed(1) + "% of wallet</span>" +
        (issuers.length ? '<span class="mpill">' + esc(issuers.slice(0, 3).join(", ")) + "</span>" : "") +
      "</div>" +
    "</section>"
  );
}

function isLiquidMainHolding(h) {
  return !h.is_spoof_symbol &&
    !h.is_unpriced_or_illiquid &&
    (h.value_usd ?? 0) >= 1 &&
    (h.reserve_in_usd == null || h.reserve_in_usd >= 10_000);
}

function portfolioLoadingHtml(addr) {
  return (
    '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("radar", "blue") + 'Inspecting Solana Wallet…</h2><span class="head-badge-group">' + deskLiveBadgeHtml() + '<span class="head-badge">' + svgIcon("clock", "sm") + "Loading</span></span></div>" +
      '<p class="desc">Fetching on-chain SPL balances, PnL &amp; safety checks for <span class="mono">' + esc(shortAddr(addr)) + "</span>…</p>" +
      '<div class="skel-line w60"></div><div class="skel-line w80"></div>' +
    "</section>" +
    skeletonCards(2)
  );
}

function portfolioResultHtml(d, extra) {
  const holdings = d.holdings || [];
  const mainHoldings = holdings.filter(isLiquidMainHolding);
  const dustHoldings = holdings.filter((h) => !isLiquidMainHolding(h));
  const visibleHoldings = showDustHoldings ? holdings : (mainHoldings.length ? mainHoldings : holdings);

  const pnl = extra && extra.pnl;
  const hasPnl = pnl && (pnl.total_realized_pnl_usd != null || pnl.total_unrealized_pnl_usd != null);
  const safety = extra && extra.safety;
  const hasSafety = Boolean(safety && safety.checked);
  const rwaByAddr = (extra && extra.rwaByAddr) || {};
  const rwaCard = rwaExposureCardHtml(holdings, d.total_value_usd, rwaByAddr, hasSafety ? "span-5" : "span-12");

  const pnlCard = hasPnl
    ? '<section class="card span-5">' +
      '<div class="card-head"><h2>' + panelMarkHtml("arrowUp", "emerald") + 'Profit &amp; Loss</h2><span class="head-badge">All-time</span></div>' +
      '<p class="desc" style="margin-bottom:8px">Locked-in profit from past trades (Closed) vs. current holdings (Open).</p>' +
      '<div class="pnl-grid">' +
        '<div class="stat"><div class="stat-l">Closed P&amp;L</div><div class="stat-v pnl ' + ((pnl.total_realized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_realized_pnl_usd) + "</div></div>" +
        '<div class="stat"><div class="stat-l">Open P&amp;L</div><div class="stat-v pnl ' + ((pnl.total_unrealized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_unrealized_pnl_usd) + "</div></div>" +
        '<div class="stat"><div class="stat-l">Total P&amp;L</div><div class="stat-v pnl ' + ((pnl.total_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(pnl.total_pnl_usd) + "</div></div>" +
      "</div>" +
      "</section>"
    : "";

  const flaggedTokens = safety
    ? (safety.tokens || []).filter((t) => {
        const isReg = Boolean(t.is_regulated_issuer || rwaByAddr[t.address]);
        const activeFlags = isReg ? (t.flags || []).filter((f) => f === "honeypot") : (t.flags || []);
        const ts = t.trust_score ?? t.gt_score;
        return activeFlags.length > 0 || (ts != null && ts < 40);
      })
    : [];
  const hasRegulatedChecked = safety
    ? (safety.tokens || []).some((t) => Boolean(t.is_regulated_issuer || rwaByAddr[t.address]))
    : false;
  const cleanSafetyMsg = hasRegulatedChecked
    ? "No rug-pull, honeypot, or low-trust flags in top holdings. Issuer mint/freeze controls on regulated stablecoins & RWAs are normal compliance."
    : "No unrenounced mint/freeze flags, honeypots, or low trust scores found in top holdings.";
  const safetyCard = hasSafety
    ? '<section class="card ' + (rwaCard ? "span-7" : "span-12") + '">' +
      '<div class="card-head"><h2>' + panelMarkHtml(flaggedTokens.length ? "shieldAlert" : "shieldCheck", flaggedTokens.length ? "amber" : "emerald") + 'Safety Check</h2><span class="head-badge">' + svgIcon(flaggedTokens.length ? "shieldAlert" : "shieldCheck", "sm") + safety.checked + " checked · " + flaggedTokens.length + " flagged</span></div>" +
      (flaggedTokens.length
        ? '<div class="rows">' + flaggedTokens.map((t) =>
            '<div class="row compact tap safety-row" data-gem-addr="' + esc(t.address) + '">' +
              avatarHtml(t.image, dash(t.symbol, "?")) +
              '<div class="safety-row-main">' +
                '<div class="meta"><div class="t1">' + esc(dash(t.name, "?")) + ' <span class="t1-sub">' + esc(dash(t.symbol, "–")) + "</span></div>" +
                '<div class="t2 mono">' + shortAddr(t.address) + "</div></div>" +
                '<div class="flags">' +
                  safetyBadgeList(t, rwaByAddr[t.address]).join("") +
                "</div>" +
              "</div>" +
            "</div>").join("") + "</div>"
        : emptyStateHtml("shieldCheck", "ok", cleanSafetyMsg)) +
      "</section>"
    : "";

  const spoofCount = dustHoldings.filter((h) => h.is_spoof_symbol).length;
  const dustOnlyCount = dustHoldings.length - spoofCount;
  const toggleDustLabel = spoofCount && dustOnlyCount
    ? dustOnlyCount + " dust &amp; " + spoofCount + " spoof clones"
    : spoofCount
      ? spoofCount + " blocked spoof clones"
      : dustHoldings.length + " dust &amp; unverified tokens";

  const holdingsBody = !holdings.length
    ? emptyStateHtml("wallet", "", "This wallet holds no visible fungible SPL tokens.")
    : '<div class="rows">' + visibleHoldings.map((h) => holdingRow(h, extra)).join("") + "</div>" +
      (dustHoldings.length && mainHoldings.length
        ? '<button type="button" id="toggle-dust" class="btn ghost sm dust-toggle">' +
          (showDustHoldings ? "Hide " + toggleDustLabel : "Show " + toggleDustLabel) +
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
          '<button type="button" id="change-wallet" class="btn ghost sm">' + svgIcon("search", "sm") + "Change Address</button>" +
          deskLiveBadgeHtml() +
        "</div>" +
      "</div>" +
    "</section>" +

    '<section class="card card-hero ' + (hasPnl ? "span-7" : "span-12") + '">' +
      '<div class="card-head"><h2>' + panelMarkHtml("wallet", "indigo") + 'Portfolio Value</h2><span class="head-badge">' + svgIcon("clock", "sm") + (d.updated_at ? relTime(d.updated_at) : "Live") + "</span></div>" +
      '<div class="big">' + fmtUsd(d.total_value_usd) + "</div>" +
      '<p class="hero-sub"><span>' + holdings.length + " fungible SPL tokens</span><span>·</span><span>" + mainHoldings.length + " liquid (&ge;$1)</span></p>" +
      allocationBarHtml(holdings, d.total_value_usd) +
    "</section>" +

    pnlCard +
    safetyCard +
    rwaCard +

    '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("coins", "blue") + 'Holdings</h2><span class="head-badge">7d chart · safety</span></div>' +
      holdingsBody +
    "</section>"
  );
}

async function loadPortfolioView() {
  const root = $("#portfolio-root");
  if (!root) return;
  if (!state.wallet) {
    if ($("#wallet-form", root) && $("#wallet-empty-guide", root)) {
      syncPortfolioFormChrome();
    } else {
      root.innerHTML = portfolioFormHtml() + '<div id="wallet-empty-guide" style="display:contents">' + portfolioEmptyGuideHtml() + "</div>";
    }
    dismissSplash();
    return;
  }

  const targetAddr = state.wallet;
  const seq = ++pfLoadSeq;
  saveRecentWallet(targetAddr);
  if (location.hash.slice(1) !== targetAddr) {
    history.replaceState(null, "", "#" + targetAddr);
  }

  if (targetAddr !== pfAddr) pfContext = null;
  const hasCachedMatch = Boolean(pfData && (pfAddr === targetAddr || pfData.address === targetAddr));
  if (!hasCachedMatch) {
    root.innerHTML = portfolioLoadingHtml(targetAddr);
    scheduleCardDepth();
  }

  let data;
  if (pfSrc === "live" && hasCachedMatch && Date.now() - pfTs < REFRESH_MS) {
    data = pfData;
  } else {
    setSplashStatus("Inspecting Solana wallet balances…");
    const live = await fetchApi("/api/portfolio?address=" + encodeURIComponent(targetAddr), 32000);
    if (seq !== pfLoadSeq || state.wallet !== targetAddr) return;
    if (!live) {
      if (hasCachedMatch) {
        data = pfData;
        pfSrc = "stale";
        updateIsland();
      } else {
        const failedAddr = targetAddr;
        state.wallet = null;
        pfSrc = null;
        updateIsland();
        root.innerHTML = viewErrorHtml(
          "Wallet data could not be loaded right now — verify the Solana address or try again in a moment.",
        ) + portfolioFormHtml(failedAddr);
        dismissSplash();
        return;
      }
    } else {
      data = live;
      pfSrc = Boolean(live.meta && live.meta.stale) ? "stale" : "live";
      pfAddr = targetAddr;
      pfTs = Date.now();
      pfData = data;
      updateIsland();
    }
  }

  root.innerHTML = portfolioResultHtml(data, pfContext);
  scheduleCardDepth();
  dismissSplash();

  // Secondary enrichment (PnL, Safety audit, RWA tags & batch logos) runs silently in the background
  // so the topbar status pill settles to "Live" immediately once balances are visible.
  const [pnlLive, safetyLive, rwaData] = await Promise.all([
    fetchApi("/api/pnl?address=" + encodeURIComponent(targetAddr), 18000, { silent: true }),
    fetchApi("/api/safety?address=" + encodeURIComponent(targetAddr), 28000, { silent: true }),
    fetchApi("/api/rwas", 20000, { silent: true }),
  ]);
  if (seq !== pfLoadSeq || state.wallet !== targetAddr) return;
  const pnl = pnlLive && pnlLive.tokens ? pnlLive : (pfContext ? pfContext.pnl : null);
  const safety = safetyLive && safetyLive.checked ? safetyLive : (pfContext ? pfContext.safety : null);

  const holdingAddrs = [...new Set(
    (data.holdings || [])
      .filter((h) => !h.is_spoof_symbol)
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
          fetchApi("/api/tokens/multi?addresses=" + encodeURIComponent(chunk.join(",")), 20000, { silent: true }),
        ),
      )
    : [];
  if (seq !== pfLoadSeq || state.wallet !== targetAddr) return;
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

  if (state.tab === "portfolio" && state.wallet === targetAddr) {
    root.innerHTML = portfolioResultHtml(data, pfContext);
    scheduleCardDepth();
  }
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
    score: sig.score ?? null,
    direction: sig.direction ?? null,
    strength: confidence === "high" ? "strong" : confidence === "medium" ? "medium" : "weak",
    summary: s.description || (sig.label ? "Signal: " + sig.label : ""),
    price_usd: s.price_usd ?? null,
    fdv_usd: s.fdv_usd ?? null,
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
    s.fdv_usd != null ? "<span>FDV " + fmtUsd(s.fdv_usd) + "</span>" : "",
    s.token_address ? '<span class="mono">' + esc(shortAddr(s.token_address)) + "</span>" : "",
  ]);

  return rowCardHtml({
    cls: s.token_address ? "tap sig-row" : "sig-row",
    attr: s.token_address ? ' data-gem-addr="' + esc(s.token_address) + '"' : "",
    title: s.token_address ? "Inspect token details & safety" : "",
    avatar: avatarHtml(s.image, sym),
    titleHtml: '<div class="t1">' + esc(dash(s.asset, "–")) + ' <span class="t1-sub">' + esc(sym) + "</span></div>",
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
  if (!Number.isFinite(min) || !Number.isFinite(max)) return;
  const rawRange = max - min;
  const range = rawRange > 0 ? rawRange : Math.max(Math.abs(max) * 0.02, 1e-9);
  const baseDec = priceDecimals(max);
  const stepDec = rawRange > 0 ? Math.ceil(-Math.log10(rawRange / 3)) + 1 : baseDec;
  const dec = Math.min(10, Math.max(baseDec, stepDec));
  const sampleLabel = "$" + numID(max, dec, dec);
  const effPadR = Math.max(padR, Math.ceil(sampleLabel.length * 6.3) + 12);

  const y = (v) => padT + (1 - (v - min) / range) * (height - padT - padB);
  const n = candles.length;
  const slot = Math.max(2, (w - padL - effPadR) / n);
  const cw = Math.max(3, Math.min(9, slot * 0.56));

  ctx.font = "10px 'Geist Mono', monospace";
  ctx.textAlign = "left";
  for (let g = 0; g <= 3; g++) {
    const val = min + (range * g) / 3;
    const yy = y(val);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, yy);
    ctx.lineTo(w - effPadR + 6, yy);
    ctx.stroke();
    ctx.fillStyle = "#a1a1aa";
    ctx.fillText("$" + numID(val, dec, dec), w - effPadR + 9, yy + 3);
  }

  candles.forEach((p, i) => {
    const x = padL + slot * i + slot / 2;
    const up = p.c >= p.o;
    const color = up ? "#22c55e" : "#ff453a";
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
    ctx.fillStyle = "#a1a1aa";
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
    const t = epCache["trends"]?.data;
    let official24h = null;
    if (t?.market?.symbol === state.chartSymbol && t.market.change_24h_pct != null) {
      official24h = t.market.change_24h_pct;
    } else if (Array.isArray(t?.signals)) {
      const sigMatch = t.signals.find((s) => s.symbol === state.chartSymbol);
      official24h = sigMatch?.signal?.basis?.change_24h_pct ?? null;
    }
    const first = points[0].o;
    const last = points[points.length - 1].c;
    const pct = official24h != null ? official24h : (first ? ((last - first) / first) * 100 : null);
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

  const sigs = t.signals
    .map(normalizeSignal)
    .sort((a, b) => ((b.score ?? -999) - (a.score ?? -999)) || ((SIG_RANK[b.strength] || 0) - (SIG_RANK[a.strength] || 0)));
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
      '<div class="card-head"><h2>' + panelMarkHtml("layers") + 'Signal Guide</h2><span class="head-badge-group">' + deskLiveBadgeHtml() + '<span class="head-badge">' + svgIcon("radar", "sm") + "56% Pool · 44% OHLC</span></span></div>" +
      '<p class="desc">Each signal combines 24h DEX pool momentum (56%) with 30-minute OHLC candle structure (44%), never future predictions:</p>' +
      '<ul class="sig-types">' +
        '<li><span class="sig-type-key"><span class="tag t-up">' + svgIcon("arrowUp", "sm") + 'Upward momentum</span></span><span class="sig-type-val">Sustained positive 24h move &amp; rising OHLC closes</span></li>' +
        '<li><span class="sig-type-key"><span class="tag">' + svgIcon("activity", "sm") + 'Flat / Mixed</span></span><span class="sig-type-val">Range-bound or diverging between 24h pool &amp; OHLC</span></li>' +
        '<li><span class="sig-type-key"><span class="tag t-down">' + svgIcon("arrowDown", "sm") + 'Downward momentum</span></span><span class="sig-type-val">Negative 24h move &amp; declining OHLC structure</span></li>' +
        '<li><span class="sig-type-key"><span class="tag sig-str-pill"><span class="strength"><i class="on"></i><i class="on"></i><i class="on"></i> Strong</span></span></span><span class="sig-type-val">24h volume turnover vs. pool liquidity depth</span></li>' +
      "</ul>" +
    "</section>" +

    '<section class="card span-12">' +
      '<div class="card-head"><h2>' + panelMarkHtml("radar", "blue") + 'Trend Signals</h2><span class="head-badge">' + svgIcon("activity", "sm") + sigs.length + " tokens</span></div>" +
      '<div class="sig-table-head" aria-hidden="true"><span>Token</span><span>Signal</span><span>Strength &amp; Pool</span><span class="is-right">24h / Price</span><span></span></div>' +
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
let sheetLoadSeq = 0;

function sheetSkel(title) {
  return (
    '<div class="sheet-scroll" style="padding-bottom:20px">' +
      '<div class="sheet-title">' + esc(title) + "</div>" +
      '<div class="skel-line w60"></div><div class="skel-line"></div><div class="skel-line w80"></div>' +
    "</div>"
  );
}

function sheetErrorHtml(title, err = null) {
  const status = err && err.status;
  const retrySec = Number(err && err.retryAfterSeconds) || 0;
  let detailMsg = "Details could not be loaded for this asset.";
  if (status === 429) {
    detailMsg = "Rate limit reached — CoinGecko / API request limit hit. Wait " + (retrySec > 0 ? retrySec + "s" : "a few seconds") + ", then tap Try again.";
  } else if (status === 404) {
    detailMsg = "Asset not found or not indexed on CoinGecko — verify the Solana mint address or coin ID.";
  } else if (err && err.errorMessage && err.errorMessage !== "HTTP " + status) {
    detailMsg = err.errorMessage;
  }
  return (
    '<div class="sheet-scroll" style="padding-bottom:20px">' +
      '<div class="sheet-title">' + esc(title) + "</div>" +
      emptyStateHtml(status === 429 ? "clock" : "alertTriangle", "warn", detailMsg) +
      '<div style="text-align:center;margin-top:10px"><button type="button" class="btn sm" id="sheet-retry"' + (retrySec > 0 ? ' data-cooldown="' + retrySec + '"' : "") + ">" +
        (retrySec > 0 ? "Wait " + retrySec + "s · Retry now" : "Try again") +
      "</button></div>" +
    "</div>"
  );
}

let sheetRetryTimer = null;
function bindSheetRetry(fn) {
  clearInterval(sheetRetryTimer);
  const retry = $("#sheet-retry");
  if (!retry) return;
  let wait = Number(retry.dataset.cooldown) || 0;
  if (wait > 0) {
    sheetRetryTimer = setInterval(() => {
      wait -= 1;
      if (!retry.isConnected || !sheetOpen) {
        clearInterval(sheetRetryTimer);
        return;
      }
      if (wait <= 0) {
        clearInterval(sheetRetryTimer);
        retry.textContent = "Try again";
      } else {
        retry.textContent = "Wait " + wait + "s · Retry now";
      }
    }, 1000);
  }
  retry.addEventListener("click", () => {
    clearInterval(sheetRetryTimer);
    fn();
  });
}

function statTile(label, value, iconName = "") {
  if (value == null || value === "" || (typeof value === "number" && Number.isNaN(value))) return "";
  return '<div class="stat"><div class="stat-l">' + (iconName ? svgIcon(iconName, "sm") : "") + esc(label) + "</div>" +
    '<div class="stat-v">' + value + "</div></div>";
}

function trustScoreBadge(score) {
  if (score == null) return "–";
  const s = Math.round(score);
  const cls = s >= 70 ? "f-ok" : s >= 40 ? "f-warn" : "f-bad";
  return '<span class="flag ' + cls + '">' + s + " / 100</span>";
}

function honeypotBadgeHtml(safe, tokenData = null) {
  if (!safe) return '<span class="flag f-rwa">Unverified</span>';
  if (safe.is_honeypot === true) return '<span class="flag f-bad">' + svgIcon("flame", "sm") + "Blocked</span>";
  const st = String(safe.honeypot_status || "").trim().toLowerCase();
  if (safe.is_honeypot === false || st === "no" || st === "false" || st === "0") {
    return '<span class="flag f-ok">Clear</span>';
  }
  if (safe.freeze_authority === false && tokenData && (tokenData.sells_24h ?? 0) > 0) {
    return '<span class="flag f-ok" title="EVM honeypot simulator is N/A on Solana SPL; wallet freeze is Off and live 24h DEX sells are active">Sells Active</span>';
  }
  return '<span class="flag f-rwa" title="Automated honeypot simulation is not indexed for this SPL mint">N/A (SPL)</span>';
}

function authorityBadgeHtml(flagVal, iconName, isRegulated = false) {
  if (flagVal === true) {
    if (isRegulated) return '<span class="flag f-rwa" title="Standard issuer compliance on regulated stablecoins &amp; tokenized assets">' + svgIcon("shieldCheck", "sm") + "Issuer Managed</span>";
    return '<span class="flag f-warn">' + svgIcon(iconName, "sm") + "On</span>";
  }
  if (flagVal === false) return '<span class="flag f-ok">Off</span>';
  return '<span class="flag f-rwa">Unverified</span>';
}

function computeSafetyVerdict(d) {
  const safe = d.safety;
  const isRegulated = Boolean(safe?.is_regulated_issuer || d.rwa);
  const liq = d.reserve_in_usd != null && Number.isFinite(Number(d.reserve_in_usd)) ? Number(d.reserve_in_usd) : null;
  const vol = d.volume_24h_usd != null && Number.isFinite(Number(d.volume_24h_usd)) ? Number(d.volume_24h_usd) : null;
  const buys = d.buys_24h;
  const sells = d.sells_24h;
  const totalTrades = (buys ?? 0) + (sells ?? 0);
  const thinByRatio = liq != null && vol != null && vol > 0 && (liq / vol) < 0.01;
  const lowLiq = liq != null && liq < 10_000;

  const severe = [];
  const cautions = [];

  const trustScore = safe?.trust_score ?? safe?.gt_score;
  if (safe?.is_honeypot === true) severe.push("Token is flagged as a honeypot — selling may be restricted.");
  if (trustScore != null && trustScore < 40) severe.push("Low on-chain trust score (" + Math.round(trustScore) + "/100).");
  if (liq != null && liq < 5_000) severe.push("Extremely low pool liquidity (" + fmtUsd(liq) + ").");
  if (!isRegulated && safe?.freeze_authority === true) {
    severe.push("Wallet freeze authority is active — issuer can freeze token transfers.");
  }

  if (!isRegulated && safe?.mint_authority === true) {
    cautions.push("Mint authority is active — new supply can still be minted by the issuer.");
  }
  if (trustScore != null && trustScore >= 40 && trustScore < 70) {
    cautions.push("Moderate trust score (" + Math.round(trustScore) + "/100) — check liquidity depth and holder concentration.");
  }
  if (!isRegulated && safe?.top_10_holders_pct != null && safe.top_10_holders_pct >= 40) {
    cautions.push("Top 10 wallets hold " + numID(safe.top_10_holders_pct, 1, 1) + "% of token supply.");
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
    return { cls: "v-caution", icon: "shieldAlert", title: "Proceed with Caution — Review Signals", reasons: cautions };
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
    reasons: [
      isRegulated
        ? "Regulated issuer asset with verified pool liquidity; issuer mint/freeze compliance is expected by design."
        : "Supply is fixed (no minting), wallets cannot be frozen, trust score is strong, and pool liquidity is verified.",
    ],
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
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "")) return true;
  if (typeof window !== "undefined" && window.innerWidth <= 820) return true;
  return false;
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
  if (btn) {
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

  const sideBtn = $("#sidebar-wallet-btn");
  const sideLbl = $("#sidebar-wallet-label");
  if (sideBtn && sideLbl) {
    if (connectedWallet && connectedWallet.address) {
      sideBtn.classList.add("is-connected");
      sideBtn.title = "Connected via " + connectedWallet.name + " (" + connectedWallet.address + ")";
      sideLbl.textContent = connectedWallet.name + " · " + shortAddr(connectedWallet.address);
    } else {
      sideBtn.classList.remove("is-connected");
      sideBtn.title = "Connect Phantom, Solflare, Backpack, or OKX Wallet";
      sideLbl.textContent = "Connect Wallet";
    }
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
      syncPortfolioFormChrome();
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
    syncPortfolioFormChrome();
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
    const badgeTxt = detected ? "Detected" : (mobile ? "Open in App ↗" : "Extension / App ↗");
    const desc = detected
      ? "Ready to connect in browser"
      : (mobile ? "Launch CoinCast inside " + w.name + " mobile app" : "Install browser extension or mobile app");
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
    '<p class="wmodal-sub">' +
      (mobile
        ? "On mobile, tap your wallet below to open CoinCast inside the Phantom, Solflare, Backpack, or OKX in-app browser."
        : "Connect a Solana browser extension or mobile wallet app for instant Wallet Radar &amp; In-App Jupiter Swaps.") +
    "</p>" +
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

function assetDetailHtml(d, kind = "token") {
  const isNft = kind === "nft";
  const isCoin = kind === "coin";
  const cid = d.id ? String(d.id).toLowerCase() : "";
  const mintAddr = !isNft ? (d.address || d.solana_address || null) : null;
  const isNativeSol = mintAddr === "So11111111111111111111111111111111111111112" || mintAddr === "11111111111111111111111111111111";
  const canSwap = Boolean(mintAddr && !isNativeSol);

  if (isNft) {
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
  } else if (isCoin && !mintAddr) {
    setShareTouchIcon(cid ? "/share/icon/coin/" + encodeURIComponent(cid) + ".png" : DEFAULT_TOUCH_ICON_HREF);
    activeTokenData = {
      kind: "coin",
      id: cid,
      address: null,
      name: d.name,
      symbol: d.symbol || cid.toUpperCase(),
      logo: d.logo,
      rank: d.rank,
      price_usd: d.price_usd,
      change_24h_pct: d.change_24h_pct,
      market_cap_usd: d.market_cap_usd,
    };
  } else {
    setShareTouchIcon(mintAddr ? "/share/icon/token/" + encodeURIComponent(mintAddr) + ".png" : (cid ? "/share/icon/coin/" + encodeURIComponent(cid) + ".png" : DEFAULT_TOUCH_ICON_HREF));
    activeTokenData = {
      ...d,
      address: mintAddr,
      kind: isCoin && !mintAddr ? "coin" : undefined,
    };
  }

  const name = esc(dash(d.name, "–"));
  const symText = dash(d.symbol, isNft ? "" : "–");
  const sym = esc(symText);
  const links = d.links || {};
  const watchKey = isNft ? ("nft:" + d.id) : (mintAddr || ("coin:" + cid));
  const watched = isWatchlisted(watchKey);
  const jupUrl = canSwap ? "https://jup.ag/swap/SOL-" + encodeURIComponent(mintAddr) : null;

  const metaPills = isNft
    ? [
        '<span class="mpill">' + svgIcon("grid", "sm") + "Solana NFT Collection</span>",
        d.owners != null ? '<span class="mpill">' + svgIcon("users", "sm") + fmtCompact(d.owners) + " owners</span>" : "",
        d.total_supply != null ? '<span class="mpill">' + svgIcon("layers", "sm") + fmtCompact(d.total_supply) + " supply</span>" : "",
      ].filter(Boolean).join("")
    : [
        d.rank != null ? '<span class="mpill">#' + d.rank + " Global</span>" : "",
        d.is_solana_spotlight
          ? '<span class="mpill sol-spot">' + solMonoSvgHtml() + "Solana Spotlight</span>"
          : (mintAddr ? '<span class="mpill">' + solMonoSvgHtml() + "Solana SPL</span>" : '<span class="mpill">' + svgIcon("globe", "sm") + "Global Market</span>"),
        d.category ? '<span class="mpill">' + esc(d.category) + "</span>" : "",
        d.age_hours != null ? '<span class="mpill" title="Pool age">' + svgIcon("clock", "sm") + fmtAgeShort(d.age_hours) + " pool age</span>" : "",
        d.holders != null ? '<span class="mpill" title="Token holders">' + svgIcon("users", "sm") + fmtCompact(d.holders) + " holders</span>" : "",
        d.dex ? '<span class="mpill" title="DEX">' + svgIcon("pool", "sm") + esc(d.dex) + "</span>" : "",
        d.reserve_in_usd != null ? '<span class="mpill" title="Pool liquidity">' + svgIcon("droplet", "sm") + fmtUsd(d.reserve_in_usd) + " liq</span>" : "",
      ].filter(Boolean).join("");

  const mintStripHtml = mintAddr
    ? '<div class="mint-strip">' +
        '<span class="mint-lbl">Mint</span>' +
        '<code class="mint-val mono" title="' + esc(mintAddr) + '">' + esc(mintAddr) + "</code>" +
        '<button type="button" class="mint-copy-btn" data-copy-addr="' + esc(mintAddr) + '" data-copy-msg="Full Solana mint copied">' + svgIcon("copy", "sm") + "Copy</button>" +
      "</div>"
    : "";

  let rangeBar = "";
  if (!isNft && d.low_24h_usd != null && d.high_24h_usd != null && d.high_24h_usd > d.low_24h_usd && d.price_usd != null) {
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

  const pnlTiles = d.pnl
    ? statTile("Closed profit", '<span class="pnl ' + ((d.pnl.realized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(d.pnl.realized_pnl_usd) + "</span>") +
      statTile("Open profit", '<span class="pnl ' + ((d.pnl.unrealized_pnl_usd ?? 0) >= 0 ? "pos" : "neg") + '">' + fmtSignedUsd(d.pnl.unrealized_pnl_usd) + "</span>") +
      (d.pnl.avg_buy_price != null ? statTile("Avg buy", fmtPrice(d.pnl.avg_buy_price)) : "") +
      (d.pnl.buy_count != null ? statTile("Buys / Sells", numID(d.pnl.buy_count, 0, 0) + " / " + numID(d.pnl.sell_count || 0, 0, 0)) : "")
    : "";

  const safe = d.safety;
  const trustRaw = safe ? (safe.trust_score ?? safe.gt_score) : null;
  const trustDisplay = trustRaw != null
    ? trustScoreBadge(trustRaw)
    : '<span class="flag f-rwa">' + (d.rank != null ? "#" + d.rank + " Ranked" : "Not Indexed") + "</span>";

  const change24hVal = isNft ? d.floor_change_24h_pct : d.change_24h_pct;
  const primaryPriceTile = isNft
    ? statTile("Floor Price", fmtUsd(d.floor_price_usd) + (d.floor_price_native != null ? "<small> · " + numID(d.floor_price_native, 2, 3) + " SOL</small>" : ""), "tag")
    : statTile("Price", fmtPrice(d.price_usd));
  const athValue = d.ath_usd != null
    ? fmtPrice(d.ath_usd) + (d.ath_change_pct != null ? "<small>(" + chipText(d.ath_change_pct) + ")</small>" : "")
    : null;
  const supplyBasis = d.circulating_supply ?? d.total_supply;
  const supplyVal = supplyBasis != null
    ? fmtCompact(supplyBasis) + (symText !== "–" ? " " + sym : "") + (d.max_supply != null ? "<small>/ " + fmtCompact(d.max_supply) + "</small>" : "")
    : null;

  const statsHtml =
    '<div class="dl-grid">' +
      primaryPriceTile +
      statTile("24h Change", change24hVal != null ? chip(change24hVal) : "–") +
      statTile("Trust Score", trustDisplay) +
      (!isNft ? statTile("Full value (FDV)", fmtUsd(d.fdv_usd), "layers") : statTile("Owners", d.owners != null ? fmtCompact(d.owners) : "–", "users")) +
      statTile("24h Volume", fmtUsd(d.volume_24h_usd), "activity") +
      statTile("Market Cap", fmtUsd(d.market_cap_usd)) +
      (d.change_7d_pct != null ? statTile("7d Change", chip(d.change_7d_pct)) : "") +
      (athValue ? statTile("All-Time High", athValue) : "") +
      (supplyVal && !isNft ? statTile(d.circulating_supply != null ? "Circulating Supply" : "Total Supply", supplyVal.replace("<small>/ ", " <small>/ ")) : "") +
      (isNft && d.total_supply != null ? statTile("Total Works", fmtCompact(d.total_supply), "grid") : "") +
      pnlTiles +
    "</div>";

  let safetySecHtml = "";
  if (mintAddr) {
    const verdictBlock = safetyVerdictHtml(d);
    const pressureBlock = buySellBarHtml(d);
    safetySecHtml =
      '<div class="dl-sec"><div class="dl-sec-h">' + svgIcon("shieldCheck", "sm") + "Safety &amp; Trade Check</div>" +
        verdictBlock +
        pressureBlock +
        '<div class="dl-grid">' +
          statTile("Trust score", trustDisplay) +
          statTile("New minting", authorityBadgeHtml(safe?.mint_authority ?? null, "key", Boolean(safe?.is_regulated_issuer || d.rwa))) +
          statTile("Wallet freeze", authorityBadgeHtml(safe?.freeze_authority ?? null, "lock", Boolean(safe?.is_regulated_issuer || d.rwa))) +
          statTile("Transfer / Sell", honeypotBadgeHtml(safe, d)) +
          (safe?.top_10_holders_pct != null ? statTile("Top 10 wallets", numID(safe.top_10_holders_pct, 1, 1) + "%") : "") +
          (safe?.developer_holding_percentage != null ? statTile("Creator holds", numID(safe.developer_holding_percentage, 1, 1) + "%") : "") +
        "</div>" +
      "</div>";
  } else {
    safetySecHtml =
      '<div class="dl-sec"><div class="dl-sec-h">' + svgIcon("shieldCheck", "sm") + "Trust &amp; Market Index</div>" +
        '<div class="dl-grid">' +
          statTile("Trust score", trustDisplay) +
          statTile("Index Source", '<span class="flag f-ok">CoinGecko Verified</span>') +
          (d.rank != null ? statTile("Global Rank", "#" + d.rank) : "") +
          (isNft && d.sales_24h != null ? statTile("24h Sales", fmtCompact(d.sales_24h)) : "") +
        "</div>" +
      "</div>";
  }

  const rwaLine = d.rwa
    ? '<div class="dl-row" style="margin-top:8px"><span class="stat-l">' + svgIcon("layers", "sm") + 'Asset Issuer</span><span class="stat-v"><span class="flag f-rwa">RWA · ' + esc(dash(d.rwa.issuer, d.rwa.name)) + "</span></span></div>"
    : "";

  const verdictObj = mintAddr ? computeSafetyVerdict(d) : null;
  const shareUrl = isNft
    ? location.origin + "/share/nft/" + encodeURIComponent(d.id)
    : (mintAddr ? location.origin + "/blink/" + mintAddr : location.origin + "/share/coin/" + encodeURIComponent(cid));
  const shareTitle = (d.name || symText || "Asset") + (symText && symText !== "–" ? " (" + symText + ")" : "") + " · CoinCast";
  const shareSummary = isNft
    ? (d.name || "Solana NFT") + (d.floor_price_usd != null ? " · Floor " + fmtUsd(d.floor_price_usd) : "") + (d.volume_24h_usd != null ? " · 24h Vol " + fmtUsd(d.volume_24h_usd) : "") + " on CoinCast"
    : (d.name || symText || "Token") + " (" + symText + ") — " + (verdictObj ? verdictObj.title : "Market Overview") + (d.price_usd != null ? " · " + fmtPrice(d.price_usd) : "") + (d.reserve_in_usd != null ? " · Liq " + fmtUsd(d.reserve_in_usd) : "");

  const blockedSwap = Boolean(d.safety && d.safety.is_honeypot === true);
  const swapWarnMsg = verdictObj && verdictObj.cls === "v-storm"
    ? "High-risk safety flags detected below. Double-check liquidity and authorities before swapping."
    : (verdictObj && verdictObj.cls === "v-unknown"
      ? "Safety or liquidity data is incomplete for this token. Verify the contract on Solscan before swapping."
      : (verdictObj && verdictObj.cls === "v-caution"
        ? "Caution flags detected on this token. Review the safety breakdown below before swapping."
        : ""));

  const swapPanelHtml = canSwap
    ? '<div id="inapp-swap-panel" class="swap-panel" hidden>' +
        '<div class="swap-head">' +
          '<span>' + svgIcon("swap", "sm") + "Instant Swap · Routed by Jupiter</span>" +
          '<span class="mpill">1% max slippage</span>' +
        "</div>" +
        (swapWarnMsg ? '<div class="swap-warn">' + svgIcon("alertTriangle", "sm") + "<span>" + esc(swapWarnMsg) + "</span></div>" : "") +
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
  const cgNftHref = isNft && d.id ? "https://www.coingecko.com/en/nft/" + encodeURIComponent(d.id) : null;
  const linksHtml = [
    mintAddr ? '<button type="button" class="dl-link" data-copy-addr="' + esc(mintAddr) + '" data-copy-msg="Full Solana mint copied">' + svgIcon("copy", "sm") + "Copy Mint</button>" : "",
    linkBtn(jupUrl, "swap", "Jupiter"),
    linkBtn(links.solscan, "external", "Solscan"),
    linkBtn(links.coingecko || cgNftHref, "external", "CoinGecko"),
    linkBtn(links.website, "globe", "Website"),
    linkBtn(links.twitter, "xLogo", "X"),
    linkBtn(links.explorer, "external", "Explorer"),
  ].filter(Boolean).join("");

  return (
    '<div class="sheet-scroll">' +
      '<div class="sheet-title">' + name + (symText ? ' <span class="t1-sub">' + sym + "</span>" : "") + "</div>" +
      '<div class="dl-head">' + avatarHtml(isNft ? d.image : d.logo, dash(d.symbol, d.name || "?"), (isNft ? "nft " : "") + "big") +
        '<div class="dl-name"><div class="mpills">' + (metaPills || '<span class="mpill">CoinCast Asset</span>') + "</div></div></div>" +
      mintStripHtml +
      rangeBar +
      statsHtml +
      rwaLine +
      safetySecHtml +
      (!isNft ? '<div id="sheet-chart-slot"></div>' : "") +
      (linksHtml ? '<div class="dl-links">' + linksHtml + "</div>" : "") +
      swapPanelHtml +
    "</div>" +
    '<div class="sheet-actions">' +
      (canSwap
        ? '<button type="button" id="swap-panel-toggle" class="btn sm">' + svgIcon("swap", "sm") + "Swap in App</button>"
        : "") +
      '<button type="button" id="watch-toggle" class="btn ghost sm' + (watched ? " is-active" : "") + '">' +
        svgIcon(watched ? "bookmarkFill" : "bookmark", "sm") + (watched ? "Saved" : "Save") +
      "</button>" +
      '<button type="button" id="token-share-btn" class="btn ghost sm" data-share-url="' + esc(shareUrl) + '" data-share-title="' + esc(shareTitle) + '" data-share-text="' + esc(shareSummary) + '" data-share-msg="Link copied — paste anywhere to share">' +
        svgIcon("share", "sm") + "Share Link" +
      "</button>" +
    "</div>"
  );
}

function tokenDetailHtml(d) {
  return assetDetailHtml(d, "token");
}

function nftDetailHtml(d) {
  return assetDetailHtml(d, "nft");
}

function coinDetailHtml(d) {
  return assetDetailHtml(d, "coin");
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
  sheetLoadSeq += 1;
  clearInterval(sheetRetryTimer);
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
  const seq = ++sheetLoadSeq;
  clearInterval(sheetRetryTimer);
  $("#sheet-body").innerHTML = sheetSkel("Token Details");
  openSheet();
  const res = await fetchApiResult("/api/token/" + encodeURIComponent(addr), 20000);
  if (!sheetOpen || seq !== sheetLoadSeq) return;
  if (!res.ok || !res.data) {
    $("#sheet-body").innerHTML = sheetErrorHtml("Token Details", res);
    bindSheetRetry(() => openTokenDetail(addr));
    return;
  }
  const live = res.data;

  const ctx = pfContext || {};
  const pnl = ctx.pnlByAddr && ctx.pnlByAddr[addr];
  const safe = (ctx.safetyByAddr && ctx.safetyByAddr[addr]) || live.safety;
  const rwa = ctx.rwaByAddr && ctx.rwaByAddr[addr];
  $("#sheet-body").innerHTML = tokenDetailHtml({ ...live, pnl, safety: safe, rwa });

  const chartLive = await fetchApi("/api/token/" + encodeURIComponent(addr) + "/chart", 15000, { silent: true });
  if (sheetOpen && seq === sheetLoadSeq && chartLive && Array.isArray(chartLive.candles) && chartLive.candles.length) {
    const pts = chartLive.candles
      .map((c) => ({ t: c[0] < 1e12 ? c[0] * 1000 : c[0], o: c[1], h: c[2], l: c[3], c: c[4] }))
      .sort((a, b) => a.t - b.t);
    if (live.price_usd != null && Number.isFinite(Number(live.price_usd)) && pts.length) {
      const spot = Number(live.price_usd);
      const lastBar = pts[pts.length - 1];
      lastBar.c = spot;
      lastBar.h = Math.max(lastBar.h, spot);
      lastBar.l = Math.min(lastBar.l, spot);
    }
    const low = Math.min(...pts.map((p) => p.l));
    const high = Math.max(...pts.map((p) => p.h));
    const first = pts[0].c || pts[0].o;
    const last = pts[pts.length - 1].c;
    const pct = first ? ((last - first) / first) * 100 : null;

    const sec = document.createElement("div");
    sec.className = "dl-sec";
    sec.innerHTML =
      '<div class="dl-sec-h">' + svgIcon("activity", "sm") + "Price · Last 7 Days (4h OHLC)</div>" +
      '<div class="chart-wrap mini"><canvas id="token-chart-canvas"></canvas></div>' +
      '<div class="chart-stats"><span>7d Low: ' + fmtPrice(low) + "</span><span>7d High: " + fmtPrice(high) + "</span><span>7d OHLC: " + chip(pct) + "</span></div>";
    const slot = $("#sheet-chart-slot") || $(".sheet-scroll") || $("#sheet-body");
    slot.appendChild(sec);
    requestAnimationFrame(() => drawCandles($("#token-chart-canvas"), pts, { height: 145, padR: 54, showTime: true }));
  }
}

async function openCoinDetail(id) {
  const cid = String(id || "").trim().toLowerCase();
  if (!COIN_ID_RE.test(cid)) return;
  const seq = ++sheetLoadSeq;
  clearInterval(sheetRetryTimer);
  $("#sheet-body").innerHTML = sheetSkel("Market Overview");
  openSheet();
  const res = await fetchApiResult("/api/coin/" + encodeURIComponent(cid), 20000);
  if (!sheetOpen || seq !== sheetLoadSeq) return;
  if (!res.ok || !res.data) {
    $("#sheet-body").innerHTML = sheetErrorHtml("Market Overview", res);
    bindSheetRetry(() => openCoinDetail(cid));
    return;
  }
  const live = res.data;
  $("#sheet-body").innerHTML = coinDetailHtml(live);

  const chartLive = await fetchApi("/api/coin/" + encodeURIComponent(cid) + "/chart", 15000, { silent: true });
  if (sheetOpen && seq === sheetLoadSeq && chartLive && Array.isArray(chartLive.candles) && chartLive.candles.length) {
    const pts = chartLive.candles
      .map((c) => ({ t: c[0] < 1e12 ? c[0] * 1000 : c[0], o: c[1], h: c[2], l: c[3], c: c[4] }))
      .sort((a, b) => a.t - b.t);
    if (live.price_usd != null && Number.isFinite(Number(live.price_usd)) && pts.length) {
      const spot = Number(live.price_usd);
      const lastBar = pts[pts.length - 1];
      lastBar.c = spot;
      lastBar.h = Math.max(lastBar.h, spot);
      lastBar.l = Math.min(lastBar.l, spot);
    }
    const low = Math.min(...pts.map((p) => p.l));
    const high = Math.max(...pts.map((p) => p.h));
    const first = pts[0].c || pts[0].o;
    const last = pts[pts.length - 1].c;
    const pct = live.change_7d_pct != null ? live.change_7d_pct : (first ? ((last - first) / first) * 100 : null);

    const sec = document.createElement("div");
    sec.className = "dl-sec";
    sec.innerHTML =
      '<div class="dl-sec-h">' + svgIcon("activity", "sm") + "Price · Last 7 Days (CoinGecko OHLC)</div>" +
      '<div class="chart-wrap mini"><canvas id="coin-chart-canvas"></canvas></div>' +
      '<div class="chart-stats"><span>7d Low: ' + fmtPrice(low) + "</span><span>7d High: " + fmtPrice(high) + "</span><span>7d: " + chip(pct) + "</span></div>";
    const slot = $("#sheet-chart-slot") || $(".sheet-scroll") || $("#sheet-body");
    slot.appendChild(sec);
    requestAnimationFrame(() => drawCandles($("#coin-chart-canvas"), pts, { height: 145, padR: 54, showTime: true }));
  }
}

async function openNftDetail(id) {
  const seq = ++sheetLoadSeq;
  clearInterval(sheetRetryTimer);
  $("#sheet-body").innerHTML = sheetSkel("Collection Details");
  openSheet();
  const res = await fetchApiResult("/api/nfts/" + encodeURIComponent(id), 20000);
  if (!sheetOpen || seq !== sheetLoadSeq) return;
  if (res.ok && res.data) {
    $("#sheet-body").innerHTML = nftDetailHtml(res.data);
  } else {
    $("#sheet-body").innerHTML = sheetErrorHtml("Collection Details", res);
    bindSheetRetry(() => openNftDetail(id));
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

function syncDesktopNav() {
  const activeKey = state.tab === "market"
    ? (state.marketScope === "global" ? "market-global" : "market-solana")
    : state.tab;
  $$("[data-side-nav]").forEach((btn) => {
    const on = btn.dataset.sideNav === activeKey;
    btn.classList.toggle("active", on);
    if (on) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
}

function fmtSidebarPrice(v, isUsdFloor = false) {
  if (v == null || !Number.isFinite(Number(v))) return "–";
  const n = Number(v);
  if (isUsdFloor || Math.abs(n) >= 10_000) return fmtUsd(n);
  return fmtPrice(n);
}

function fmtSidebarPct(v) {
  if (v == null || !Number.isFinite(Number(v))) return { cls: "", text: "–" };
  const n = Number(v);
  if (Math.abs(n) <= 0.05) return { cls: "", text: "0.0%" };
  const sign = n > 0 ? "+" : "-";
  const abs = Math.abs(n);
  const body = abs >= 1000 ? fmtCompact(abs) : numID(abs, 1, 1);
  return { cls: n > 0 ? "pos" : "neg", text: sign + body + "%" };
}

function renderSidebarWatchlist() {
  const box = $("#sidebar-watchlist");
  if (!box) return;

  const items = getWatchlist();
  if (!items.length) {
    box.innerHTML =
      '<div class="desk-watch-empty">' +
        '<p class="desk-watch-empty-title">Your watchlist is empty</p>' +
        '<button type="button" class="desk-watch-empty-cta" data-open-scanner="1">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>' +
          '<span>Add your first token</span>' +
        "</button>" +
      "</div>";
    return;
  }

  const volTokens = epCache["volume"]?.data?.tokens || [];
  const gemTokens = epCache["gems"]?.data?.gems || [];
  const globalTop = epCache["globalMarket"]?.data?.top_coins || [];
  const nftCols = epCache["nfts"]?.data?.collections || [];
  const trendsMarket = epCache["trends"]?.data?.market || null;

  const shown = items.slice(0, 3);
  const rowsHtml = shown.map((item) => {
    const k = watchItemKey(item);
    const live = (k && lastWatchLiveByKey[k]) || {};

    if (item.kind === "nft") {
      const nMatch = nftCols.find((n) => n.id === item.id);
      const floor = live.floor_price_usd ?? nMatch?.floor_price_usd ?? item.floor_price_usd ?? null;
      const chg = live.volume_change_24h_pct ?? nMatch?.volume_change_24h_pct ?? item.volume_change_24h_pct ?? null;
      const img = live.image || live.logo || nMatch?.image || item.logo || null;
      const titleName = live.name || nMatch?.name || item.name || item.id;
      const rawSym = live.symbol && live.symbol !== "NFT" ? live.symbol : (item.symbol && item.symbol !== "NFT" ? item.symbol : titleName);
      const pctObj = fmtSidebarPct(chg);
      return (
        '<button type="button" class="desk-watch-item" data-nft-id="' + esc(item.id) + '" title="Inspect ' + esc(titleName) + '">' +
          avatarHtml(img, rawSym, "sm nft") +
          '<span class="desk-watch-sym">' + esc(rawSym) + "</span>" +
          '<span class="desk-watch-nums">' +
            '<span class="desk-watch-price">' + esc(fmtSidebarPrice(floor, true)) + "</span>" +
            '<span class="desk-watch-chg' + (pctObj.cls ? " " + pctObj.cls : "") + '">' + esc(pctObj.text) + "</span>" +
          "</span>" +
        "</button>"
      );
    }

    if (item.kind === "coin") {
      const cMatch = globalTop.find((c) => c.id === item.id);
      const isSol = item.id === "solana";
      const pr = live.price_usd ?? cMatch?.price_usd ?? (isSol ? trendsMarket?.price_usd : null) ?? item.price_usd ?? null;
      const chg = live.change_24h_pct ?? cMatch?.change_24h_pct ?? (isSol ? trendsMarket?.change_24h_pct : null) ?? item.change_24h_pct ?? null;
      const sym = String(live.symbol || cMatch?.symbol || item.symbol || item.id).toUpperCase();
      const img = live.image || live.logo || cMatch?.image || item.logo || (isSol ? SOLANA_LOGO_FALLBACK : null);
      const titleName = live.name || cMatch?.name || item.name || sym;
      const pctObj = fmtSidebarPct(chg);
      return (
        '<button type="button" class="desk-watch-item" data-global-coin="' + esc(item.id) + '" title="Inspect ' + esc(titleName) + " (" + esc(sym) + ')">' +
          avatarHtml(img, sym, "sm") +
          '<span class="desk-watch-sym">' + esc(sym) + "</span>" +
          '<span class="desk-watch-nums">' +
            '<span class="desk-watch-price">' + esc(fmtSidebarPrice(pr)) + "</span>" +
            '<span class="desk-watch-chg' + (pctObj.cls ? " " + pctObj.cls : "") + '">' + esc(pctObj.text) + "</span>" +
          "</span>" +
        "</button>"
      );
    }

    const addr = item.address || "";
    const vMatch = volTokens.find((t) => t.token_address === addr);
    const gMatch = gemTokens.find((g) => (g.base_token_address || g.token_address) === addr);
    const isSolMint = addr === NATIVE_SOL_ADDR || addr === WRAPPED_SOL_ADDR;
    const pr = live.price_usd ?? vMatch?.price_usd ?? gMatch?.price_usd ?? (isSolMint ? trendsMarket?.price_usd : null) ?? item.price_usd ?? null;
    const chg = live.change_24h_pct ?? vMatch?.change_24h_pct ?? gMatch?.change_24h_pct ?? (isSolMint ? trendsMarket?.change_24h_pct : null) ?? item.change_24h_pct ?? null;
    const rawSym = live.symbol || vMatch?.symbol || gMatch?.base_symbol || gMatch?.symbol || item.symbol;
    const sym = rawSym && rawSym !== "?" && rawSym !== "–" ? String(rawSym).toUpperCase() : shortAddr(addr);
    const img = live.image || live.logo || vMatch?.image || gMatch?.image || item.logo || (isSolMint ? SOLANA_LOGO_FALLBACK : null);
    const titleName = live.name || vMatch?.name || gMatch?.base_name || item.name || sym;
    const pctObj = fmtSidebarPct(chg);
    return (
      '<button type="button" class="desk-watch-item" data-gem-addr="' + esc(addr) + '" title="Inspect ' + esc(titleName) + " (" + esc(sym) + ')">' +
        avatarHtml(img, sym, "sm") +
        '<span class="desk-watch-sym">' + esc(sym) + "</span>" +
        '<span class="desk-watch-nums">' +
          '<span class="desk-watch-price">' + esc(fmtSidebarPrice(pr)) + "</span>" +
          '<span class="desk-watch-chg' + (pctObj.cls ? " " + pctObj.cls : "") + '">' + esc(pctObj.text) + "</span>" +
        "</span>" +
      "</button>"
    );
  }).join("");

  const viewAllHtml = items.length > 3
    ? '<button type="button" class="desk-watch-more" data-view-watchlist="1" title="View all ' + items.length + ' saved watchlist assets">' +
        '<span>View all</span>' +
        '<span class="desk-watch-more-count">' + items.length + " &rarr;</span>" +
      "</button>"
    : "";

  box.innerHTML = rowsHtml + viewAllHtml;
}

async function openTokenScannerFlow() {
  if (sheetOpen) closeSheet();
  if (state.tab !== "home") {
    await switchTab("home");
  } else if (!$("#token-scan-input")) {
    await loadHome();
  }
  const card = $("#token-scan-card");
  const input = $("#token-scan-input");
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    const bar = $(".cmdbar", card);
    if (bar) {
      bar.classList.add("is-spotlight");
      setTimeout(() => bar.classList.remove("is-spotlight"), 1400);
    }
  }
  if (input) {
    setTimeout(() => {
      input.focus({ preventScroll: true });
      input.select();
    }, 260);
  }
}

async function openFullWatchlistFlow() {
  if (sheetOpen) closeSheet();
  if (state.tab !== "home") {
    await switchTab("home");
  } else if (!$("#watchlist-box")) {
    await loadHome();
  }
  const target = $(".watch-head") || $("#watchlist-box") || $("#token-scan-card");
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

const QUICK_ALIASES = {
  sol: { coin: "solana", name: "Solana", symbol: "SOL", image: SOLANA_LOGO_FALLBACK },
  solana: { coin: "solana", name: "Solana", symbol: "SOL", image: SOLANA_LOGO_FALLBACK },
  btc: { coin: "bitcoin", name: "Bitcoin", symbol: "BTC" },
  bitcoin: { coin: "bitcoin", name: "Bitcoin", symbol: "BTC" },
  eth: { coin: "ethereum", name: "Ethereum", symbol: "ETH" },
  ethereum: { coin: "ethereum", name: "Ethereum", symbol: "ETH" },
  bonk: { token: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", name: "Bonk", symbol: "BONK" },
  jup: { token: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", name: "Jupiter", symbol: "JUP" },
  jupiter: { token: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", name: "Jupiter", symbol: "JUP" },
  tslax: { token: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", name: "Tesla xStock", symbol: "TSLAx" },
  usdc: { token: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", name: "USD Coin", symbol: "USDC" },
  usdt: { token: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", name: "Tether", symbol: "USDT" },
};

function closeAllSearchSuggests() {
  $$(".search-suggest").forEach((box) => {
    box.hidden = true;
    box.innerHTML = "";
  });
}

function buildSearchSuggestions(rawQuery) {
  const raw = String(rawQuery || "").trim().replace(/^#/, "");
  const addr = extractSolanaAddress(raw);
  if (addr) {
    return [
      {
        key: "token:" + addr,
        attr: ' data-suggest-token="' + esc(addr) + '"',
        symbol: "SPL",
        name: "Scan Token Safety & 7d Chart",
        sub: shortAddr(addr),
        badge: "Token CA",
        image: null,
        priceStr: "Scan",
      },
      {
        key: "wallet:" + addr,
        attr: ' data-suggest-wallet="' + esc(addr) + '"',
        symbol: "WAL",
        name: "Inspect Wallet Portfolio & PnL",
        sub: shortAddr(addr),
        badge: "Wallet",
        image: null,
        priceStr: "Inspect",
      },
    ];
  }

  const ql = raw.toLowerCase();
  const candidates = [];
  const seen = new Set();
  const pushCandidate = (c) => {
    if (!c || !c.key || seen.has(c.key)) return;
    seen.add(c.key);
    candidates.push(c);
  };

  const volTokens = epCache["volume"]?.data?.tokens || [];
  const gemTokens = epCache["gems"]?.data?.gems || [];
  const trendSignals = epCache["trends"]?.data?.signals || [];
  const trendingPools = epCache["trends"]?.data?.trending || [];
  const globalTop = epCache["globalMarket"]?.data?.top_coins || [];
  const nftCols = epCache["nfts"]?.data?.collections || [];
  const solMarket = epCache["trends"]?.data?.market || null;

  // Always seed core assets first so even cold-boot typing ("s", "so", "bo", "bt") responds in 0ms
  const solGlobal = globalTop.find((c) => c.id === "solana");
  const solVol = volTokens.find((t) => String(t.symbol || "").toUpperCase() === "SOL");
  pushCandidate({
    key: "coin:solana",
    attr: ' data-global-coin="solana"',
    symbol: "SOL",
    name: "Solana",
    badge: "Solana",
    image: solGlobal?.image || solVol?.image || SOLANA_LOGO_FALLBACK,
    price: solMarket?.price_usd ?? solGlobal?.price_usd ?? solVol?.price_usd ?? null,
  });

  for (const w of getWatchlist()) {
    const wk = watchItemKey(w);
    if (!wk) continue;
    const live = lastWatchLiveByKey[wk] || {};
    if (w.kind === "coin") {
      pushCandidate({
        key: "coin:" + w.id,
        attr: ' data-global-coin="' + esc(w.id) + '"',
        symbol: String(live.symbol || w.symbol || w.id).toUpperCase(),
        name: live.name || w.name || w.id,
        badge: "Saved",
        image: live.image || live.logo || w.logo || null,
        price: live.price_usd ?? w.price_usd ?? null,
      });
    } else if (w.kind === "nft") {
      pushCandidate({
        key: "nft:" + w.id,
        attr: ' data-nft-id="' + esc(w.id) + '"',
        symbol: "NFT",
        name: live.name || w.name || w.id,
        badge: "Saved NFT",
        image: live.image || live.logo || w.logo || null,
        price: live.floor_price_usd ?? w.floor_price_usd ?? null,
        isNft: true,
      });
    } else if (w.address) {
      pushCandidate({
        key: "token:" + w.address,
        attr: ' data-gem-addr="' + esc(w.address) + '"',
        symbol: String(live.symbol || w.symbol || "SPL").toUpperCase(),
        name: live.name || w.name || w.symbol || "Token",
        addr: w.address,
        fdv: live.fdv_usd ?? null,
        badge: "Saved",
        image: live.image || live.logo || w.logo || null,
        price: live.price_usd ?? w.price_usd ?? null,
      });
    }
  }

  for (const t of volTokens) {
    const sym = String(t.symbol || "").toUpperCase();
    if (!sym) continue;
    if (t.id === "solana" || sym === "SOL") continue;
    const attr = t.token_address
      ? ' data-gem-addr="' + esc(t.token_address) + '"'
      : (t.id ? ' data-global-coin="' + esc(t.id) + '"' : "");
    if (!attr) continue;
    pushCandidate({
      key: t.token_address ? "token:" + t.token_address : "coin:" + t.id,
      attr,
      symbol: sym,
      name: t.name || sym,
      addr: t.token_address || null,
      fdv: t.market_cap_usd ?? null,
      badge: "Solana",
      image: t.image || null,
      price: t.price_usd ?? null,
    });
  }

  for (const p of TOKEN_PRESETS) {
    pushCandidate({
      key: "token:" + p.address,
      attr: ' data-gem-addr="' + esc(p.address) + '"',
      symbol: p.label.toUpperCase(),
      name: p.label === "TSLAx" ? "Tesla xStock" : p.label,
      addr: p.address,
      badge: "Solana SPL",
      image: null,
      price: null,
    });
  }

  for (const g of gemTokens) {
    const addr = g.base_token_address || g.token_address;
    if (!addr) continue;
    const sym = String(g.base_symbol || g.symbol || "").toUpperCase();
    pushCandidate({
      key: "token:" + addr,
      attr: ' data-gem-addr="' + esc(addr) + '"',
      symbol: sym || "GEM",
      name: g.base_name || g.name || sym || "New Gem",
      addr,
      fdv: g.fdv_usd ?? null,
      liq: g.reserve_in_usd ?? null,
      badge: "New Gem",
      image: g.image || null,
      price: g.price_usd ?? null,
    });
  }

  for (const s of [...trendSignals, ...trendingPools]) {
    const addr = s.base_token_address || s.token_address;
    if (!addr) continue;
    const sym = String(s.symbol || s.base_symbol || "").toUpperCase();
    pushCandidate({
      key: "token:" + addr,
      attr: ' data-gem-addr="' + esc(addr) + '"',
      symbol: sym || "SPL",
      name: s.name || s.base_name || sym || "Token",
      addr,
      fdv: s.fdv_usd ?? null,
      liq: s.reserve_in_usd ?? null,
      badge: "Trending",
      image: s.image || null,
      price: s.price_usd ?? null,
    });
  }

  for (const c of globalTop) {
    if (!c.id) continue;
    const isNativeSpl = Boolean(c.is_solana_spotlight && c.solana_address && c.id !== "solana");
    pushCandidate({
      key: isNativeSpl ? "token:" + c.solana_address : "coin:" + c.id,
      attr: isNativeSpl
        ? ' data-gem-addr="' + esc(c.solana_address) + '"'
        : ' data-global-coin="' + esc(c.id) + '"',
      symbol: String(c.symbol || c.id).toUpperCase(),
      name: c.name || c.id,
      addr: isNativeSpl ? c.solana_address : null,
      fdv: c.market_cap_usd ?? c.fdv_usd ?? null,
      badge: c.is_solana_spotlight ? "Solana" : "Global",
      image: c.image || null,
      price: c.price_usd ?? null,
    });
  }

  for (const [aliasKey, info] of Object.entries(QUICK_ALIASES)) {
    if (info.coin) {
      pushCandidate({
        key: "coin:" + info.coin,
        attr: ' data-global-coin="' + esc(info.coin) + '"',
        symbol: info.symbol,
        name: info.name,
        badge: info.coin === "solana" ? "Solana" : "Global",
        image: info.image || null,
        price: null,
      });
    } else if (info.token) {
      pushCandidate({
        key: "token:" + info.token,
        attr: ' data-gem-addr="' + esc(info.token) + '"',
        symbol: info.symbol,
        name: info.name,
        addr: info.token,
        badge: "Solana SPL",
        image: null,
        price: null,
      });
    }
    if (!aliasKey) continue;
  }

  for (const n of nftCols) {
    if (!n.id) continue;
    pushCandidate({
      key: "nft:" + n.id,
      attr: ' data-nft-id="' + esc(n.id) + '"',
      symbol: String(n.symbol || "NFT").toUpperCase(),
      name: n.name || n.id,
      badge: "NFT",
      image: n.image || null,
      price: n.floor_price_usd ?? null,
      isNft: true,
    });
  }

  // Track duplicate symbols & highest FDV per symbol so users never confuse a real token with a low-FDV copycat
  const symStats = new Map();
  for (const c of candidates) {
    const s = String(c.symbol || "").toUpperCase();
    if (!s) continue;
    const prev = symStats.get(s) || { count: 0, maxFdv: 0 };
    prev.count += 1;
    if (c.fdv != null && c.fdv > prev.maxFdv) prev.maxFdv = c.fdv;
    symStats.set(s, prev);
  }
  for (const c of candidates) {
    const s = String(c.symbol || "").toUpperCase();
    const st = symStats.get(s);
    const isDup = Boolean(st && st.count > 1);
    const isTinyClone = isDup && c.fdv != null && st.maxFdv >= 500_000 && c.fdv < st.maxFdv * 0.02;
    if (isTinyClone) c.badge = "Low-FDV Clone";
    if (!c.sub && c.addr && (isDup || c.fdv != null || c.liq != null)) {
      c.sub = shortAddr(c.addr) +
        (c.fdv != null ? " · FDV " + fmtUsd(c.fdv) : (c.liq != null ? " · Liq " + fmtUsd(c.liq) : ""));
    } else if (!c.sub && isDup && c.fdv != null) {
      c.sub = "MCap/FDV " + fmtUsd(c.fdv);
    }
  }

  if (!ql) {
    return candidates.slice(0, 5);
  }

  const scored = [];
  for (const item of candidates) {
    const symL = String(item.symbol || "").toLowerCase();
    const nameL = String(item.name || "").toLowerCase();
    let score = 0;
    if (symL === ql) score = 100;
    else if (nameL === ql) score = 95;
    else if (symL.startsWith(ql)) score = 85;
    else if (nameL.startsWith(ql)) score = 75;
    else if (symL.includes(ql)) score = 60;
    else if (nameL.includes(ql)) score = 50;
    if (score > 0) {
      if (item.badge === "Low-FDV Clone") score -= 18;
      else if (item.fdv != null && item.fdv >= 1_000_000) score += 2;
      scored.push({ item, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 6).map((s) => s.item);
}

const liveSearchCache = new Map();
let scanSuggestSeq = 0;

function apiItemToSearchCandidate(item) {
  if (!item) return null;
  const isNft = item.kind === "nft";
  const mint = !isNft ? (item.address || null) : null;
  const attr = isNft && item.id
    ? ' data-nft-id="' + esc(item.id) + '"'
    : (mint ? ' data-gem-addr="' + esc(mint) + '"' : (item.id ? ' data-global-coin="' + esc(item.id) + '"' : ""));
  if (!attr) return null;
  const sym = String(item.symbol || (isNft ? "NFT" : "SPL")).toUpperCase();
  const badge = item.is_low_fdv_clone
    ? "Low-FDV Clone"
    : (isNft ? "NFT" : (mint ? "Solana SPL" : (item.rank ? "#" + item.rank + " Global" : "Global")));
  const subParts = [];
  if (mint) subParts.push(shortAddr(mint));
  else if (item.id) subParts.push(item.id);
  if (item.fdv_usd != null) subParts.push("FDV " + fmtUsd(item.fdv_usd));
  else if (item.market_cap_usd != null) subParts.push("MCap " + fmtUsd(item.market_cap_usd));
  else if (item.liquidity_usd != null) subParts.push("Liq " + fmtUsd(item.liquidity_usd));
  else if (item.rank != null) subParts.push("Rank #" + item.rank);
  return {
    key: isNft ? "nft:" + item.id : (mint ? "token:" + mint : "coin:" + item.id),
    attr,
    symbol: sym,
    name: item.name || sym,
    addr: mint,
    fdv: item.fdv_usd ?? item.market_cap_usd ?? null,
    liq: item.liquidity_usd ?? null,
    badge,
    sub: subParts.join(" · "),
    image: item.image || null,
    price: item.price_usd ?? null,
    isNft,
  };
}

function mergeSearchCandidates(localItems, remoteItems, ql) {
  const merged = [];
  const seen = new Set();
  for (const item of [...(localItems || []), ...(remoteItems || [])]) {
    if (!item || !item.key || seen.has(item.key)) continue;
    seen.add(item.key);
    merged.push(item);
  }
  const symStats = new Map();
  for (const c of merged) {
    const s = String(c.symbol || "").toUpperCase();
    if (!s) continue;
    const prev = symStats.get(s) || { count: 0, maxFdv: 0 };
    prev.count += 1;
    if (c.fdv != null && c.fdv > prev.maxFdv) prev.maxFdv = c.fdv;
    symStats.set(s, prev);
  }
  for (const c of merged) {
    const s = String(c.symbol || "").toUpperCase();
    const st = symStats.get(s);
    const isDup = Boolean(st && st.count > 1);
    if (isDup && c.fdv != null && st.maxFdv >= 500_000 && c.fdv < st.maxFdv * 0.02) {
      c.badge = "Low-FDV Clone";
    }
    if (!c.sub && c.addr) {
      c.sub = shortAddr(c.addr) + (c.fdv != null ? " · FDV " + fmtUsd(c.fdv) : "");
    }
  }
  if (!ql) return merged.slice(0, 12);
  return merged.sort((a, b) => {
    const rankOf = (x) => {
      const symL = String(x.symbol || "").toLowerCase();
      const nameL = String(x.name || "").toLowerCase();
      let sc = symL === ql ? 100 : (nameL === ql ? 95 : (symL.startsWith(ql) ? 80 : (nameL.startsWith(ql) ? 70 : 40)));
      if (x.badge === "Low-FDV Clone") sc -= 25;
      if (x.fdv != null && x.fdv >= 1_000_000) sc += 8;
      if (x.addr) sc += 3;
      return sc;
    };
    return rankOf(b) - rankOf(a);
  });
}

async function fetchLiveSearch(query) {
  const ql = String(query || "").trim().toLowerCase();
  if (!ql || ql.length < 2) return { ok: true, results: [], errorMessage: null };
  const cached = liveSearchCache.get(ql);
  if (cached && Date.now() - cached.ts < 45_000) return { ok: true, results: cached.results, errorMessage: null };
  const res = await fetchApiResult("/api/search?q=" + encodeURIComponent(query.trim()), 12000, { silent: true });
  if (!res.ok || !res.data) {
    return { ok: false, results: [], errorMessage: res.errorMessage || "Live search temporarily unavailable." };
  }
  const list = Array.isArray(res.data.results) ? res.data.results.map(apiItemToSearchCandidate).filter(Boolean) : [];
  liveSearchCache.set(ql, { ts: Date.now(), results: list });
  return { ok: true, results: list, errorMessage: null };
}

function renderSuggestBoxHtml(box, matches, queryVal, { loading = false } = {}) {
  if (!box) return;
  if (!matches.length) {
    box.innerHTML =
      '<div class="suggest-empty">' +
        (loading
          ? '<span>Searching CoinGecko &amp; Solana pools for &ldquo;' + esc(queryVal) + '&rdquo;…</span>'
          : '<span>No matching cached results for &ldquo;' + esc(queryVal) + '&rdquo; — press <b>Scan</b> to search all CoinGecko assets or paste a mint address.</span>') +
      "</div>";
    box.hidden = false;
    return;
  }
  box.innerHTML = matches.slice(0, 8).map((m) => {
    const priceTxt = m.priceStr || (m.price != null ? (m.isNft ? fmtUsd(m.price) : fmtSidebarPrice(m.price)) : "");
    return (
      '<button type="button" class="suggest-item" role="option"' + m.attr + ">" +
        avatarHtml(m.image, m.symbol, "sm" + (m.isNft ? " nft" : "")) +
        '<span class="suggest-meta">' +
          '<span class="suggest-name">' + esc(m.name) + ' <span class="t1-sub">' + esc(m.symbol) + "</span></span>" +
          (m.sub ? '<span class="suggest-sub mono">' + esc(m.sub) + "</span>" : "") +
        "</span>" +
        '<span class="suggest-right">' +
          (m.addr ? '<span class="suggest-copy" role="button" tabindex="-1" data-copy-addr="' + esc(m.addr) + '" data-copy-msg="Mint copied">' + svgIcon("copy", "sm") + "</span>" : "") +
          (priceTxt ? '<span class="suggest-price">' + esc(priceTxt) + "</span>" : "") +
          '<span class="suggest-badge' + (m.badge === "Low-FDV Clone" ? " is-warn" : "") + '">' + esc(m.badge) + "</span>" +
        "</span>" +
      "</button>"
    );
  }).join("");
  box.hidden = false;
}

const debouncedLiveSuggest = debounce(async (inputEl, val, seq) => {
  if (!inputEl || String(inputEl.value || "").trim() !== val || seq !== scanSuggestSeq) return;
  const box = $("#scan-suggest-box");
  if (!box) return;
  const res = await fetchLiveSearch(val);
  if (seq !== scanSuggestSeq || !inputEl.isConnected || String(inputEl.value || "").trim() !== val) return;
  if (document.activeElement !== inputEl && box.hidden) return;
  const localMatches = buildSearchSuggestions(val);
  const merged = mergeSearchCandidates(localMatches, res.results, val.toLowerCase());
  renderSuggestBoxHtml(box, merged, val, { loading: false });
}, 260);

function renderSearchSuggestionsFor(inputEl) {
  if (!inputEl) return;
  const box = inputEl.id === "desk-quick-input" ? $("#desk-suggest-box") : $("#scan-suggest-box");
  if (!box) return;
  delete box.dataset.navActive;
  const val = String(inputEl.value || "").trim();
  if (!val) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const matches = buildSearchSuggestions(val);
  const addr = extractSolanaAddress(val.replace(/^#/, ""));
  if (addr) {
    renderSuggestBoxHtml(box, matches, val, { loading: false });
    return;
  }
  renderSuggestBoxHtml(box, matches, val, { loading: val.length >= 2 && !matches.length });
  if (val.length >= 2) {
    const seq = ++scanSuggestSeq;
    debouncedLiveSuggest(inputEl, val, seq);
  }
}

function renderSearchResultsBox(query, results, { loading = false, errorMessage = null } = {}) {
  const box = $("#scan-results-box");
  if (!box) return;
  if (!query) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  if (loading) {
    box.innerHTML =
      '<div class="scan-res-head"><span>Searching &ldquo;' + esc(query) + '&rdquo;…</span></div>' +
      '<div class="skel-line w60"></div><div class="skel-line w80"></div>';
    box.hidden = false;
    return;
  }
  const headerHtml =
    '<div class="scan-res-head">' +
      '<span>Search results for &ldquo;' + esc(query) + '&rdquo; (' + results.length + ")</span>" +
      '<button type="button" id="scan-results-clear" class="btn ghost xs">Clear</button>' +
    "</div>";

  if (!results.length) {
    const emptyMsg = errorMessage ||
      'No tokens, coins, or NFTs matched "' + query + '". Try another symbol (SOL, BONK, CLAUDIA) or paste a 32–44 char Solana mint address.';
    box.innerHTML = headerHtml + emptyStateHtml("search", errorMessage ? "warn" : "", emptyMsg);
    box.hidden = false;
    return;
  }

  const rowsHtml = results.map((m) => {
    const priceTxt = m.priceStr || (m.price != null ? (m.isNft ? fmtUsd(m.price) : fmtPrice(m.price)) : "");
    const fdvTxt = m.fdv != null ? "FDV/MCap " + fmtUsd(m.fdv) : "";
    const metaLine = [
      '<span class="suggest-badge' + (m.badge === "Low-FDV Clone" ? " is-warn" : "") + '">' + esc(m.badge) + "</span>",
      fdvTxt ? "<span>" + esc(fdvTxt) + "</span>" : "",
      m.addr ? '<span class="mono scan-res-mint" title="' + esc(m.addr) + '">Mint: ' + esc(shortAddr(m.addr)) + "</span>" : "",
    ].filter(Boolean).join('<span class="msep">&middot;</span>');

    return (
      '<div class="row compact tap scan-res-row"' + m.attr + ">" +
        avatarHtml(m.image, m.symbol, m.isNft ? "nft" : "") +
        '<div class="row-main">' +
          '<div class="row-top">' +
            '<div class="t1">' + esc(m.name) + ' <span class="t1-sub">' + esc(m.symbol) + "</span></div>" +
            (m.addr
              ? '<button type="button" class="btn ghost xs scan-res-copy" data-copy-addr="' + esc(m.addr) + '" data-copy-msg="Full mint copied (' + esc(shortAddr(m.addr)) + ')">' + svgIcon("copy", "sm") + "Copy Mint</button>"
              : "") +
          "</div>" +
          '<div class="row-sub">' +
            '<div class="row-info"><div class="meta-line">' + metaLine + "</div></div>" +
            '<div class="num">' + (priceTxt ? '<span class="t1">' + esc(priceTxt) + "</span>" : '<span class="t1-sub">Inspect</span>') + "</div>" +
          "</div>" +
        "</div>" +
      "</div>"
    );
  }).join("");

  box.innerHTML = headerHtml + '<div class="rows scan-res-rows">' + rowsHtml + "</div>";
  box.hidden = false;
}

async function handleQuickSearch(rawQuery) {
  const q = String(rawQuery || "").trim().replace(/^#/, "");
  closeAllSearchSuggests();
  if (!q) return;

  if (q.toLowerCase().startsWith("token:")) {
    const mint = extractSolanaAddress(q.slice(6));
    if (mint) { openTokenDetail(mint); return; }
  }
  if (q.toLowerCase().startsWith("wallet:")) {
    const addr = extractSolanaAddress(q.slice(7));
    if (addr) { openWallet(addr); return; }
  }
  if (q.toLowerCase().startsWith("coin:")) {
    const cid = q.slice(5).trim().toLowerCase();
    if (COIN_ID_RE.test(cid)) { openCoinDetail(cid); return; }
  }
  if (q.toLowerCase().startsWith("nft:")) {
    const nid = q.slice(4).trim();
    if (nid) { openNftDetail(nid); return; }
  }

  const extractedAddr = extractSolanaAddress(q);
  if (extractedAddr) {
    const knownWallet = (connectedWallet && connectedWallet.address === extractedAddr) ||
      WALLET_PRESETS.some((p) => p.address === extractedAddr) ||
      getRecentWallets().includes(extractedAddr);
    if (knownWallet) {
      openWallet(extractedAddr);
      return;
    }
    const knownToken = extractedAddr === NATIVE_SOL_ADDR ||
      extractedAddr === WRAPPED_SOL_ADDR ||
      TOKEN_PRESETS.some((p) => p.address === extractedAddr) ||
      (epCache["volume"]?.data?.tokens || []).some((t) => t.token_address === extractedAddr) ||
      (epCache["gems"]?.data?.gems || []).some((g) => (g.base_token_address || g.token_address) === extractedAddr);
    if (knownToken) {
      openTokenDetail(extractedAddr);
      return;
    }
    toast("Scanning Solana address…");
    const probe = await fetchApi("/api/token/" + encodeURIComponent(extractedAddr), 8000);
    if (probe && (probe.price_usd != null || probe.reserve_in_usd != null || probe.safety != null || probe.pool_address)) {
      openTokenDetail(extractedAddr);
    } else {
      openWallet(extractedAddr);
    }
    return;
  }

  if (state.tab !== "home") await switchTab("home");
  renderSearchResultsBox(q, [], { loading: true });
  const localMatches = buildSearchSuggestions(q);
  const remoteRes = await fetchLiveSearch(q);
  const merged = mergeSearchCandidates(localMatches, remoteRes.results, q.toLowerCase());
  renderSearchResultsBox(q, merged, { loading: false, errorMessage: !merged.length ? remoteRes.errorMessage : null });
}

function tabHashFor(name) {
  if (name === "portfolio") return state.wallet ? "#" + state.wallet : "#wallet";
  if (name === "market") return state.marketScope === "global" ? "#global" : "#market";
  if (name === "alert") return "#signals";
  return "#forecast";
}

function switchTab(name, { updateHash = true } = {}) {
  state.tab = name;
  $$(".view").forEach((el) => el.classList.toggle("active", el.dataset.view === name));
  $$(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  syncDesktopNav();
  if (updateHash) {
    const wantHash = tabHashFor(name);
    if (location.hash !== wantHash) {
      history.replaceState(null, "", wantHash);
    }
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
  const appEl = $("#app");
  if (appEl && appEl.scrollTop > 0) appEl.scrollTo({ top: 0, behavior: "smooth" });
  return LOADERS[name]();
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
  const extracted = extractSolanaAddress(addr);
  if (!extracted) {
    const errEl = $("#wallet-form-err");
    if (errEl) {
      errEl.textContent = "Enter a valid Solana wallet address (32–44 base58 characters).";
      errEl.style.display = "block";
    }
    const input = $("#wallet-input");
    if (input) input.focus();
    toast("Enter a valid Solana address (32–44 base58 chars).");
    return;
  }
  const errEl = $("#wallet-form-err");
  if (errEl) errEl.style.display = "none";
  state.wallet = extracted;
  showDustHoldings = false;
  if (state.tab !== "portfolio") switchTab("portfolio");
  else loadPortfolioView();
}

function bindEvents() {
  $$(".tabbar button").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  const deskQuickForm = $("#desk-quick-form");
  if (deskQuickForm) {
    deskQuickForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("#desk-quick-input");
      const val = input ? input.value : "";
      if (!val.trim()) {
        if (input) input.focus();
        return;
      }
      handleQuickSearch(val);
    });
  }

  // Handle autocomplete item clicks on pointerdown/mousedown BEFORE focus or background updates can detach the element
  document.addEventListener("mousedown", (e) => {
    const copyInsideSuggest = e.target.closest(".suggest-item [data-copy-addr]");
    if (copyInsideSuggest) {
      e.preventDefault();
      e.stopPropagation();
      copyText(copyInsideSuggest.dataset.copyAddr, copyInsideSuggest.dataset.copyMsg || "Mint copied");
      return;
    }
    const sugBtn = e.target.closest(".suggest-item");
    if (!sugBtn) return;
    e.preventDefault();
    sugBtn.dataset.suggestPressed = "1";
    activateSuggestionItem(sugBtn);
  });

  document.addEventListener("focusin", (e) => {
    if (e.target && (e.target.id === "desk-quick-input" || e.target.id === "token-scan-input")) {
      if (e.target.value && e.target.value.trim()) {
        renderSearchSuggestionsFor(e.target);
      }
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#desk-search-wrap, #token-scan-form")) {
      closeAllSearchSuggests();
    }

    if (e.target.closest("#mobile-search-btn")) {
      openTokenScannerFlow();
      return;
    }

    const suggestTokenBtn = e.target.closest("[data-suggest-token]");
    if (suggestTokenBtn) {
      e.preventDefault();
      closeAllSearchSuggests();
      openTokenDetail(suggestTokenBtn.dataset.suggestToken);
      return;
    }

    const suggestWalletBtn = e.target.closest("[data-suggest-wallet]");
    if (suggestWalletBtn) {
      e.preventDefault();
      closeAllSearchSuggests();
      openWallet(suggestWalletBtn.dataset.suggestWallet);
      return;
    }

    const quickWatchBtn = e.target.closest("[data-quick-watch]");
    if (quickWatchBtn) {
      const key = quickWatchBtn.dataset.quickWatch;
      const meta = watchMetaRegistry[key] || normalizeWatchItem(key);
      if (meta) {
        const added = toggleWatchlistItem(meta);
        syncWatchButtons(key, added);
        toast(added ? "Saved to Watchlist" : "Removed from Watchlist");
        refreshWatchlistBox();
      }
      return;
    }

    if (e.target.closest("[data-open-scanner]")) {
      openTokenScannerFlow();
      return;
    }

    if (e.target.closest("[data-view-watchlist]")) {
      openFullWatchlistFlow();
      return;
    }

    const sideNavBtn = e.target.closest("[data-side-nav]");
    if (sideNavBtn) {
      const target = sideNavBtn.dataset.sideNav;
      if (target === "market-solana") {
        const changed = state.marketScope !== "solana";
        state.marketScope = "solana";
        syncDesktopNav();
        if (location.hash !== "#market") history.replaceState(null, "", "#market");
        if (state.tab !== "market") switchTab("market");
        else if (changed) loadMarket();
      } else if (target === "market-global") {
        const changed = state.marketScope !== "global";
        state.marketScope = "global";
        syncDesktopNav();
        if (location.hash !== "#global") history.replaceState(null, "", "#global");
        if (state.tab !== "market") switchTab("market");
        else if (changed) loadMarket();
      } else if (target && LOADERS[target]) {
        switchTab(target);
      }
      return;
    }

    if (e.target.closest("[data-spot-prev]")) {
      renderSpotlightSlide(spotlightIdx - 1);
      startSpotlightTimer();
      return;
    }

    if (e.target.closest("[data-spot-next]")) {
      renderSpotlightSlide(spotlightIdx + 1);
      startSpotlightTimer();
      return;
    }

    const spotDot = e.target.closest("[data-spot-dot]");
    if (spotDot) {
      const i = Number(spotDot.dataset.spotDot);
      if (Number.isFinite(i)) {
        renderSpotlightSlide(i);
        startSpotlightTimer();
      }
      return;
    }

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

    if (e.target.closest("#weather-reset-today, [data-weather-reset]")) {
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
      watchAlertDrawerOpen = !watchAlertDrawerOpen;
      const drawer = $("#watch-alert-drawer");
      if (drawer) drawer.hidden = !watchAlertDrawerOpen;
      alertToggleBtn.setAttribute("aria-expanded", watchAlertDrawerOpen ? "true" : "false");
      return;
    }

    if (e.target.closest("#scan-results-clear")) {
      const box = $("#scan-results-box");
      if (box) { box.hidden = true; box.innerHTML = ""; }
      return;
    }

    if (e.target.closest("#watch-alert-power")) {
      const cur = getWatchAlertPrefs();
      const next = { ...cur, enabled: !cur.enabled };
      setWatchAlertPrefs(next);
      if (next.enabled && "Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().then((perm) => {
          toast(perm === "granted"
            ? "Alerts ON + browser notifications enabled"
            : "In-tab Alerts ON (±" + next.thresholdPct + "% move, >20% liq drop & targets)");
          refreshWatchlistBox();
        }).catch(() => refreshWatchlistBox());
        return;
      }
      toast(next.enabled
        ? "In-tab Alerts ON (±" + next.thresholdPct + "% move, >20% liq drop & targets)"
        : "Watchlist Alerts paused");
      refreshWatchlistBox();
      return;
    }

    if (e.target.closest("#watch-alert-test")) {
      const msg = "Sample alert triggered: SOL ±" + getWatchAlertPrefs().thresholdPct + "% watchlist check works in this tab.";
      toast("Test Alert: " + msg);
      if ("Notification" in window && Notification.permission === "granted") {
        try { new Notification("CoinCast Test Alert", { body: msg, icon: "/icon-512.png" }); } catch { /* ignore */ }
      }
      return;
    }

    const threshBtn = e.target.closest("[data-alert-thresh]");
    if (threshBtn) {
      const pct = Number(threshBtn.dataset.alertThresh);
      if (pct > 0) {
        const cur = getWatchAlertPrefs();
        const next = { ...cur, enabled: true, thresholdPct: pct };
        setWatchAlertPrefs(next);
        toast("Alert volatility trigger set to ±" + pct + "%");
        refreshWatchlistBox();
      }
      return;
    }

    if (e.target.closest("#alert-target-save")) {
      const selEl = $("#alert-target-asset");
      const priceEl = $("#alert-target-price");
      const assetKey = selEl ? selEl.value : "";
      const tp = priceEl ? Number(priceEl.value) : NaN;
      if (!assetKey || !Number.isFinite(tp) || tp <= 0) {
        toast("Enter a valid target USD price greater than 0.");
        return;
      }
      const cur = getWatchAlertPrefs();
      const curLive = lastWatchLiveByKey[assetKey];
      const curPrice = curLive?.price_usd;
      const dir = curPrice != null && tp < curPrice ? "below" : "above";
      const targets = { ...(cur.targets || {}), [assetKey]: { price: tp, dir, triggered: false } };
      setWatchAlertPrefs({ ...cur, enabled: true, targets });
      toast("Price target set (" + (dir === "below" ? "≤ " : "≥ ") + fmtPrice(tp) + ") — Alerts ON");
      refreshWatchlistBox();
      return;
    }

    const clearTargetBtn = e.target.closest("[data-clear-target]");
    if (clearTargetBtn) {
      const tKey = clearTargetBtn.dataset.clearTarget;
      const cur = getWatchAlertPrefs();
      const targets = { ...(cur.targets || {}) };
      delete targets[tKey];
      setWatchAlertPrefs({ ...cur, targets });
      toast("Removed price target");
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
        syncDesktopNav();
        if (state.tab === "market") {
          history.replaceState(null, "", tabHashFor("market"));
        }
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
          renderMarketCards(lastMarketState.v, lastMarketState.nftsAll);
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
      e.preventDefault();
      closeAllSearchSuggests();
      openWallet(homeWalletBtn.dataset.openWallet);
      return;
    }

    const g = e.target.closest("[data-goto]");
    if (g) {
      e.preventDefault();
      switchTab(g.dataset.goto);
      return;
    }

    const gemRowEl = e.target.closest("[data-gem-addr]");
    if (gemRowEl && gemRowEl.dataset.gemAddr) {
      e.preventDefault();
      closeAllSearchSuggests();
      openTokenDetail(gemRowEl.dataset.gemAddr);
      return;
    }

    const globalCoinEl = e.target.closest("[data-global-coin]");
    if (globalCoinEl && globalCoinEl.dataset.globalCoin) {
      e.preventDefault();
      closeAllSearchSuggests();
      openCoinDetail(globalCoinEl.dataset.globalCoin);
      return;
    }

    const volCoinEl = e.target.closest("[data-vol-coin]");
    if (volCoinEl && volCoinEl.dataset.volCoin) {
      e.preventDefault();
      closeAllSearchSuggests();
      openCoinDetail(volCoinEl.dataset.volCoin);
      return;
    }

    const nftRowEl = e.target.closest("[data-nft-id]");
    if (nftRowEl && nftRowEl.dataset.nftId && !nftRowEl.hasAttribute("data-watch-key")) {
      e.preventDefault();
      closeAllSearchSuggests();
      openNftDetail(nftRowEl.dataset.nftId);
      return;
    }

    if (e.target.closest("#topbar-wallet-btn, #sidebar-wallet-btn")) {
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
      return;
    }
    if (e.target && (e.target.id === "desk-quick-input" || e.target.id === "token-scan-input")) {
      renderSearchSuggestionsFor(e.target);
      return;
    }
    if (e.target && e.target.id === "wallet-input") {
      const errEl = $("#wallet-form-err");
      if (errEl) errEl.style.display = "none";
    }
  });

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && String(e.key || "").toLowerCase() === "k") {
      e.preventDefault();
      const quickInput = $("#desk-quick-input");
      if (quickInput && quickInput.offsetParent !== null) {
        quickInput.focus();
        quickInput.select();
      } else {
        openTokenScannerFlow();
      }
      return;
    }
    if (e.target && (e.target.id === "desk-quick-input" || e.target.id === "token-scan-input")) {
      const box = e.target.id === "desk-quick-input" ? $("#desk-suggest-box") : $("#scan-suggest-box");
      if (box && !box.hidden) {
        const items = $$(".suggest-item", box);
        if (items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          box.dataset.navActive = "1";
          const curIdx = items.findIndex((el) => el.classList.contains("is-active"));
          const nextIdx = curIdx < 0
            ? 0
            : (e.key === "ArrowDown"
              ? (curIdx + 1) % items.length
              : (curIdx - 1 + items.length) % items.length);
          items.forEach((el, idx) => el.classList.toggle("is-active", idx === nextIdx));
          return;
        }
        if (items.length && e.key === "Enter" && box.dataset.navActive === "1") {
          const activeItem = items.find((el) => el.classList.contains("is-active"));
          if (activeItem) {
            e.preventDefault();
            activeItem.click();
            return;
          }
        }
        if (e.key === "Escape") {
          e.preventDefault();
          closeAllSearchSuggests();
          return;
        }
      }
    }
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
      const raw = (input ? input.value : "").trim();
      if (!raw) {
        if (input) input.focus();
        return;
      }
      handleQuickSearch(raw);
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
      e.preventDefault();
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
      pfAddr = null;
      pfData = null;
      pfContext = null;
      history.replaceState(null, "", location.pathname);
      loadPortfolioView();
      requestAnimationFrame(() => {
        const wIn = $("#wallet-input");
        if (wIn) wIn.focus();
      });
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

function activateSuggestionItem(sugBtn) {
  if (!sugBtn) return;
  closeAllSearchSuggests();
  if (sugBtn.dataset.suggestToken) {
    openTokenDetail(sugBtn.dataset.suggestToken);
  } else if (sugBtn.dataset.suggestWallet) {
    openWallet(sugBtn.dataset.suggestWallet);
  } else if (sugBtn.dataset.gemAddr) {
    openTokenDetail(sugBtn.dataset.gemAddr);
  } else if (sugBtn.dataset.globalCoin) {
    openCoinDetail(sugBtn.dataset.globalCoin);
  } else if (sugBtn.dataset.nftId) {
    openNftDetail(sugBtn.dataset.nftId);
  }
}

function applyHashRoute(forceLoad = false) {
  const rawHash = location.hash.replace(/^#/, "").trim();
  const slug = rawHash.toLowerCase();
  if (slug === "wallet" || slug === "portfolio" || slug === "wallet-radar") {
    if (forceLoad || state.tab !== "portfolio") switchTab("portfolio", { updateHash: false });
    return true;
  }
  if (slug === "market" || slug === "solana" || slug === "solana-market") {
    const scopeChanged = state.marketScope !== "solana";
    state.marketScope = "solana";
    if (forceLoad || state.tab !== "market") switchTab("market", { updateHash: false });
    else if (scopeChanged) loadMarket();
    return true;
  }
  if (slug === "global" || slug === "global-market" || slug === "all-market") {
    const scopeChanged = state.marketScope !== "global";
    state.marketScope = "global";
    if (forceLoad || state.tab !== "market") switchTab("market", { updateHash: false });
    else if (scopeChanged) loadMarket();
    return true;
  }
  if (slug === "signals" || slug === "trend-signals" || slug === "alerts" || slug === "alert") {
    if (forceLoad || state.tab !== "alert") switchTab("alert", { updateHash: false });
    return true;
  }
  if (slug === "forecast" || slug === "home") {
    if (forceLoad || state.tab !== "home") switchTab("home", { updateHash: false });
    return true;
  }
  if (slug === "scanner" || slug === "token-scanner") {
    openTokenScannerFlow();
    return true;
  }
  if (rawHash.startsWith("token:")) {
    const mint = rawHash.slice(6).trim();
    if (SOLANA_ADDR_RE.test(mint)) {
      if (forceLoad || state.tab !== "home") switchTab("home", { updateHash: false });
      openTokenDetail(mint);
      return true;
    }
  }
  if (rawHash.startsWith("nft:")) {
    let nftId = "";
    try { nftId = decodeURIComponent(rawHash.slice(4).trim()); } catch { nftId = rawHash.slice(4).trim(); }
    if (nftId) {
      if (forceLoad || state.tab !== "home") switchTab("home", { updateHash: false });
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
        switchTab("market", { updateHash: false });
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

      const hosts = document.querySelectorAll(".view.active .card:not(.is-loading), .view.active .market-scope-bar, .tabbar, .desk-sidebar, .desk-search");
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
          : host.classList.contains("desk-search")
            ? 16
            : host.classList.contains("market-scope-bar")
              ? 22
              : 28;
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
  if (canvas) canvas.style.display = "none";
  document.querySelectorAll("canvas.lg-canvas").forEach((el) => el.remove());
  return;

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

  const syncOnScroll = () => {
    scrollY = window.scrollY || document.documentElement.scrollTop || (appEl ? appEl.scrollTop : 0) || 0;
    scheduleGlassSync();
  };
  const appEl = document.getElementById("app");
  window.addEventListener("scroll", syncOnScroll, { passive: true });
  if (appEl) {
    appEl.addEventListener("scroll", syncOnScroll, { passive: true });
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
  renderSidebarWatchlist();
  if (!applyHashRoute(true)) {
    switchTab("home");
  }
  if (state.tab !== "home" && getWatchlist().length) {
    refreshWatchlistBox(true);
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
    const scanFocused = document.activeElement &&
      (document.activeElement.id === "token-scan-input" || document.activeElement.id === "desk-quick-input");
    const suggestOpen = Boolean($(".search-suggest:not([hidden])"));
    if (state.tab === "portfolio" && !state.wallet) {
      // Do not wipe Wallet Radar input on background interval
    } else if (state.tab === "home" && (scanFocused || suggestOpen)) {
      // Defer home redraw while user is actively interacting with Token Scanner search/dropdown
    } else {
      LOADERS[state.tab]();
    }
    if (state.tab !== "home" && (getWatchAlertPrefs().enabled || getWatchlist().length)) {
      refreshWatchlistBox(true);
    }
  }, REFRESH_MS);

  const app = $("#app");
  window.addEventListener("scroll", scheduleCardDepth, { passive: true });
  if (app) app.addEventListener("scroll", scheduleCardDepth, { passive: true });

  window.addEventListener("hashchange", () => applyHashRoute(false));

  window.addEventListener("resize", debounce(() => {
    if (state.tab === "alert") drawChart();
    scheduleCardDepth();
  }, 150));
}

document.addEventListener("DOMContentLoaded", init);
