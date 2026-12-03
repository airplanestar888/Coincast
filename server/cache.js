'use strict';

/**
 * Server-side TTL cache (one entry per proxy endpoint, 60s by default).
 *
 * "Live" for COINCAST means polling a cached endpoint, not real-time ticks:
 * CoinGecko itself refreshes its own data every 30-60s, so hammering it faster
 * only burns API quota. Every cache hit is served with the entry's age so the
 * client can show "diperbarui X detik lalu" honestly.
 */

const DEFAULT_TTL_MS = Number(process.env.CACHE_TTL_MS) || 60_000;
const MAX_ENTRIES = 500;

class TTLCache {
  constructor(ttlMs = DEFAULT_TTL_MS, maxEntries = MAX_ENTRIES) {
    this.ttlMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS;
    this.maxEntries = maxEntries;
    this.entries = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  /** Fresh value or null. Expired entries stay around for stale-if-error. */
  get(key, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    const ageMs = now - entry.storedAt;
    if (ageMs >= entry.ttlMs) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    return { value: entry.value, ageMs, storedAt: entry.storedAt };
  }

  /**
   * Expired entry, for serving stale data when CoinGecko is briefly down.
   * Refuses anything older than maxAgeMs so a broken upstream cannot serve
   * decade-old numbers as if they were current.
   */
  getStale(key, maxAgeMs, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    const ageMs = now - entry.storedAt;
    if (ageMs > maxAgeMs) return null;
    return { value: entry.value, ageMs, storedAt: entry.storedAt };
  }

  set(key, value, ttlMs = this.ttlMs, now = Date.now()) {
    this.entries.delete(key);
    this.entries.set(key, { value, storedAt: now, ttlMs });
    this.prune(now);
    return value;
  }

  /** Map iteration is insertion-ordered, so the oldest keys go first. */
  prune(now = Date.now(), maxAgeMs = 30 * 60_000) {
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= this.maxEntries && now - entry.storedAt <= maxAgeMs) break;
      this.entries.delete(key);
    }
  }

  stats() {
    return {
      entries: this.entries.size,
      hits: this.hits,
      misses: this.misses,
      ttl_seconds: Math.round(this.ttlMs / 1000),
    };
  }
}

module.exports = { TTLCache, DEFAULT_TTL_MS };
