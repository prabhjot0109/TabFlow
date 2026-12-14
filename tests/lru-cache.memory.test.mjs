import assert from "node:assert/strict";
import test from "node:test";

import { LRUCache } from "../src/background/cache/lru-cache.ts";

class FakeStorage {
  values = new Map();
  writes = [];
  deletes = [];

  async getAllKeys() {
    return Array.from(this.values.keys());
  }

  async getAll() {
    return Array.from(this.values.values());
  }

  async set(key, value) {
    this.writes.push({ key, value });
    this.values.set(key, value);
  }

  async delete(key) {
    this.deletes.push(key);
    this.values.delete(key);
  }

  async clear() {
    this.values.clear();
  }
}

test("fresh cache reads update memory recency without rewriting screenshot blobs", async () => {
  const storage = new FakeStorage();
  const cache = new LRUCache(3, 1024 * 1024, storage);
  await cache.ready;

  const screenshot = "data:image/jpeg;base64," + "a".repeat(4096);
  cache.set(1, screenshot);
  assert.equal(storage.writes.length, 1);

  storage.writes = [];
  const cached = cache.getIfFresh(1, 60_000);

  assert.equal(cached?.data, screenshot);
  assert.equal(storage.writes.length, 0);
});

test("a stale entry stays readable and is not deleted", async () => {
  const storage = new FakeStorage();
  const cache = new LRUCache(3, 1024 * 1024, storage);
  await cache.ready;

  const screenshot = "data:image/jpeg;base64,stale";
  cache.set(1, screenshot);
  storage.deletes = [];

  // A negative max age makes any entry stale regardless of wall-clock timing.
  assert.equal(cache.getIfFresh(1, -1), null, "should report as not fresh");
  assert.equal(
    cache.get(1)?.data,
    screenshot,
    "stale preview must still be displayable",
  );
  assert.deepEqual(storage.deletes, [], "staleness must not evict from storage");
});

test("replacing an existing entry does not evict a different one", async () => {
  const storage = new FakeStorage();
  const cache = new LRUCache(2, 1024 * 1024, storage);
  await cache.ready;

  cache.set(1, "data:image/jpeg;base64,one");
  cache.set(2, "data:image/jpeg;base64,two");
  cache.set(1, "data:image/jpeg;base64,one-updated");

  assert.equal(cache.get(1)?.data, "data:image/jpeg;base64,one-updated");
  assert.equal(cache.get(2)?.data, "data:image/jpeg;base64,two");
  assert.equal(cache.getStats().entries, 2);
});

test("cache evicts the least recently used entry after a fresh read", async () => {
  const storage = new FakeStorage();
  const cache = new LRUCache(2, 1024 * 1024, storage);
  await cache.ready;

  cache.set(1, "data:image/jpeg;base64,one");
  cache.set(2, "data:image/jpeg;base64,two");

  assert.equal(cache.getIfFresh(1, 60_000)?.data, "data:image/jpeg;base64,one");
  cache.set(3, "data:image/jpeg;base64,three");

  assert.equal(cache.getIfFresh(1, 60_000)?.data, "data:image/jpeg;base64,one");
  assert.equal(cache.getIfFresh(2, 60_000), null);
  assert.equal(cache.getIfFresh(3, 60_000)?.data, "data:image/jpeg;base64,three");
});

test("startup restore does not overwrite a fresher capture written before ready resolves", async () => {
  const storage = new FakeStorage();
  const staleData = "data:image/jpeg;base64,old";
  storage.values.set(1, {
    data: staleData,
    size: staleData.length * 2,
    timestamp: 1000,
    lastAccessed: 1000,
  });

  // Delay storage reads so set() happens while _restoreFromStorage is in flight.
  const origGetAllKeys = storage.getAllKeys.bind(storage);
  storage.getAllKeys = async () => {
    await new Promise((r) => setTimeout(r, 10));
    return origGetAllKeys();
  };

  const cache = new LRUCache(3, 1024 * 1024, storage);
  const freshData = "data:image/jpeg;base64,fresh-capture";
  cache.set(1, freshData);
  await cache.ready;

  assert.equal(cache.get(1)?.data, freshData);
  assert.equal(cache.getStats().bytes, freshData.length * 2);
});

test("startup restore evicts oldest persisted entries instead of a newer live capture", async () => {
  const storage = new FakeStorage();
  storage.values.set(1, {
    data: "data:image/jpeg;base64,oldest",
    size: 58,
    timestamp: 1000,
    lastAccessed: 1000,
  });
  storage.values.set(2, {
    data: "data:image/jpeg;base64,older",
    size: 56,
    timestamp: 2000,
    lastAccessed: 2000,
  });
  storage.values.set(5, {
    data: "data:image/jpeg;base64,deleted-before-ready",
    size: 72,
    timestamp: 3000,
    lastAccessed: 3000,
  });

  const origGetAllKeys = storage.getAllKeys.bind(storage);
  storage.getAllKeys = async () => {
    await new Promise((r) => setTimeout(r, 10));
    return origGetAllKeys();
  };

  const cache = new LRUCache(2, 1024 * 1024, storage);
  cache.set(3, "data:image/jpeg;base64,live");
  cache.delete(5);
  await cache.ready;

  // Under maxTabs=2 with {1, 2, 3} (5 was deleted), restore must evict oldest (1) and keep (2, 3).
  assert.equal(cache.get(1), null, "oldest restored entry should be evicted first");
  assert.equal(cache.get(5), null, "pre-ready delete must not be resurrected");
  assert.equal(cache.get(2)?.data, "data:image/jpeg;base64,older");
  assert.equal(cache.get(3)?.data, "data:image/jpeg;base64,live");
});
