/**
 * Bounded in-memory TTL cache untuk optimasi konkurensi baca (Tahap 8).
 * Mendukung namespace prefix agar invalidasi per modul berjalan instan & aman dari memory leak.
 */
class MemoryCache {
    constructor(maxEntries = 1000) {
        this.maxEntries = maxEntries;
        this.store = new Map();
    }

    get(key) {
        const entry = this.store.get(key);
        if (!entry) return undefined;
        if (Date.now() > entry.expiresAt) {
            this.store.delete(key);
            return undefined;
        }
        return entry.value;
    }

    set(key, value, ttlMs) {
        if (this.store.has(key)) {
            this.store.delete(key);
        } else if (this.store.size >= this.maxEntries) {
            const now = Date.now();
            for (const [k, v] of this.store.entries()) {
                if (now > v.expiresAt) this.store.delete(k);
                if (this.store.size < this.maxEntries) break;
            }
            if (this.store.size >= this.maxEntries) {
                const oldestKey = this.store.keys().next().value;
                if (oldestKey !== undefined) this.store.delete(oldestKey);
            }
        }
        this.store.set(key, {
            value,
            expiresAt: Date.now() + ttlMs,
        });
    }

    invalidatePrefix(prefix) {
        for (const key of this.store.keys()) {
            if (key.startsWith(prefix)) {
                this.store.delete(key);
            }
        }
    }

    clear() {
        this.store.clear();
    }
}

const appCache = new MemoryCache(1000);

module.exports = {
    MemoryCache,
    appCache,
};
