import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientKey, limited } from "./rate-limit";
import { memoryCacheStore } from "./shared-cache";

describe("limited", () => {
  it("blocks the 11th call inside the window and shares that count across callers", async () => {
    const store = memoryCacheStore();
    const opts = { limit: 10, windowMs: 60_000, store };
    for (let i = 0; i < 10; i++) assert.equal(await limited("valuation", "203.0.113.5", opts), false);
    assert.equal(await limited("valuation", "203.0.113.5", opts), true);
    assert.equal(await limited("valuation", "203.0.113.5", { ...opts, store }), true);
  });

  it("keeps valuation and vehicle limits separate, and forgets hits outside the window", async () => {
    const store = memoryCacheStore();
    const opts = { limit: 1, windowMs: 60_000, store };
    assert.equal(await limited("valuation", "203.0.113.8", opts), false);
    assert.equal(await limited("vehicle", "203.0.113.8", opts), false);
    assert.equal(await limited("valuation", "203.0.113.8", opts), true);

    const expired = memoryCacheStore();
    await expired.set("rl:valuation:203.0.113.9", [Date.now() - 120_000], 60);
    assert.equal(await limited("valuation", "203.0.113.9", { limit: 1, windowMs: 60_000, store: expired }), false);
  });
});

describe("clientKey", () => {
  it("uses the first forwarded address", () => {
    const headers = new Headers({ "x-forwarded-for": " 203.0.113.4, 198.51.100.2 " });
    assert.equal(clientKey(headers), "203.0.113.4");
    assert.equal(clientKey(new Headers()), "local");
  });
});
