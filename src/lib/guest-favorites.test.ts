import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GUEST_FAVORITES_KEY,
  addGuestFavorite,
  clearGuestFavorites,
  mergeFavoriteSlugs,
  parseGuestFavorites,
  readGuestFavorites,
  serializeGuestFavorites,
  toggleGuestFavorite,
  writeGuestFavorites,
  type FavoritesStorage,
} from "./guest-favorites.ts";

function memoryStorage(initial: Record<string, string> = {}): FavoritesStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

describe("guest favorites storage", () => {
  it("parses a valid JSON string array and drops duplicates", () => {
    assert.deepEqual(parseGuestFavorites('["lanqiao","ccpc","lanqiao"]'), ["lanqiao", "ccpc"]);
  });

  it("is corruption-safe for bad JSON, non-arrays and wrong item types", () => {
    assert.deepEqual(parseGuestFavorites(null), []);
    assert.deepEqual(parseGuestFavorites(""), []);
    assert.deepEqual(parseGuestFavorites("{not json"), []);
    assert.deepEqual(parseGuestFavorites('{"slug":"lanqiao"}'), []);
    assert.deepEqual(parseGuestFavorites('["lanqiao",42,null,"ccpc"]'), ["lanqiao", "ccpc"]);
  });

  it("drops slugs that would be dangerous in a route param", () => {
    assert.deepEqual(
      parseGuestFavorites('["../../admin","UPPER CASE","double--dash","lanqiao",""]'),
      ["lanqiao"],
    );
  });

  it("validates against the live catalog when one is supplied", () => {
    assert.deepEqual(
      parseGuestFavorites('["lanqiao","deleted-contest","ccpc"]', ["lanqiao", "ccpc"]),
      ["lanqiao", "ccpc"],
    );
  });

  it("reads and writes the documented localStorage key", () => {
    const storage = memoryStorage();
    const written = writeGuestFavorites(storage, ["lanqiao", "bad slug"], ["lanqiao", "ccpc"]);
    assert.deepEqual(written, ["lanqiao"]);
    assert.equal(storage.data[GUEST_FAVORITES_KEY], '["lanqiao"]');
    assert.deepEqual(readGuestFavorites(storage, ["lanqiao", "ccpc"]), ["lanqiao"]);
    assert.equal(serializeGuestFavorites(["ccpc", "ccpc"]), '["ccpc"]');
  });

  it("removes the key when the saved list is emptied or cleared", () => {
    const storage = memoryStorage({ [GUEST_FAVORITES_KEY]: '["lanqiao"]' });
    writeGuestFavorites(storage, []);
    assert.equal(storage.data[GUEST_FAVORITES_KEY], undefined);
    storage.data[GUEST_FAVORITES_KEY] = '["lanqiao"]';
    clearGuestFavorites(storage);
    assert.equal(storage.data[GUEST_FAVORITES_KEY], undefined);
  });

  it("returns empty safely when no storage is available (SSR) or storage throws", () => {
    assert.deepEqual(readGuestFavorites(null), []);
    assert.doesNotThrow(() => writeGuestFavorites(undefined, ["lanqiao"]));
    const throwing: FavoritesStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    assert.deepEqual(readGuestFavorites(throwing), []);
    assert.deepEqual(writeGuestFavorites(throwing, ["lanqiao"]), ["lanqiao"]);
    assert.doesNotThrow(() => clearGuestFavorites(throwing));
  });
});

describe("guest favorite mutations and merge", () => {
  it("toggles on and off, filtering unknown catalog slugs", () => {
    const known = ["lanqiao", "ccpc"];
    const added = toggleGuestFavorite([], "lanqiao", known);
    assert.deepEqual(added, ["lanqiao"]);
    assert.deepEqual(toggleGuestFavorite(added, "lanqiao", known), []);
    assert.deepEqual(toggleGuestFavorite([], "not-in-catalog", known), []);
  });

  it("adds idempotently for import without toggling an existing item off", () => {
    const known = ["lanqiao", "ccpc"];
    assert.deepEqual(addGuestFavorite(["lanqiao"], "lanqiao", known), ["lanqiao"]);
    assert.deepEqual(addGuestFavorite(["lanqiao"], "ccpc", known), ["ccpc", "lanqiao"]);
  });

  it("merges server and guest lists without duplicates, preserving server order", () => {
    assert.deepEqual(
      mergeFavoriteSlugs(["ccpc", "lanqiao"], ["lanqiao", "icpc-asia-east"]),
      ["ccpc", "lanqiao", "icpc-asia-east"],
    );
    assert.deepEqual(mergeFavoriteSlugs([], []), []);
  });
});
