import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { acceptValuation, valuationCacheKey, valuationModel, valuationResponse, DEFAULT_VALUATION_MODEL } from "./valuation";

describe("acceptValuation", () => {
  it("rounds to a four-field response the car-loan page can read", () => {
    const valuation = acceptValuation({ low: 6420.4, high: 8100.2, typical: 7250.6, basis: "Average mileage for a 2018 petrol." });
    assert.deepEqual(valuation, { low: 6420, high: 8100, typical: 7251, basis: "Average mileage for a 2018 petrol." });
    assert.deepEqual(valuationResponse(valuation!), {
      valuation: { low: 6420, high: 8100, typical: 7251, basis: "Average mileage for a 2018 petrol." },
    });
    assert.deepEqual(Object.keys(valuationResponse(valuation!).valuation).sort(), ["basis", "high", "low", "typical"]);
  });

  it("rejects a range that is empty, inverted, or the wrong shape", () => {
    assert.equal(acceptValuation({ low: 0, high: 1000, typical: 500, basis: "x" }), null);
    assert.equal(acceptValuation({ low: 800, high: 700, typical: 750, basis: "x" }), null);
    assert.equal(acceptValuation({ low: 500, high: 900, typical: 400, basis: "x" }), null);
    assert.equal(acceptValuation({ low: "500", high: 900, typical: 700, basis: "x" }), null);
    assert.equal(acceptValuation(null), null);
  });
});

describe("valuationCacheKey", () => {
  it("keys on make, year, fuel and engine size, ignoring registration and colour", () => {
    const a = valuationCacheKey({ make: "Ford", year: 2018, fuel: "Petrol", engineCc: 998 });
    const b = valuationCacheKey({ make: " ford ", year: "2018", fuel: "PETROL", engineCc: 998.4 });
    assert.equal(a, b);
    assert.notEqual(valuationCacheKey({ make: "Ford", year: 2018, fuel: "Petrol", engineCc: 1498 }), a);
  });
});

describe("valuationModel", () => {
  const previous = process.env.VALUATION_MODEL;
  afterEach(() => {
    if (previous === undefined) delete process.env.VALUATION_MODEL;
    else process.env.VALUATION_MODEL = previous;
  });

  it("defaults to Haiku and honours an override", () => {
    delete process.env.VALUATION_MODEL;
    assert.equal(valuationModel(), DEFAULT_VALUATION_MODEL);
    assert.equal(DEFAULT_VALUATION_MODEL, "claude-haiku-5-5");
    process.env.VALUATION_MODEL = " claude-sonnet-5-5 ";
    assert.equal(valuationModel(), "claude-sonnet-5-5");
  });
});
