/**
 * Pure helpers for POST /api/valuation. The route calls Claude; these decide the
 * model, the cache key, and whether a parsed estimate is safe to show.
 */

export const DEFAULT_VALUATION_MODEL = "claude-haiku-5-5";
/** Four short fields. Thinking is disabled on the request so this cap is the JSON, not a reasoning budget. */
export const VALUATION_MAX_TOKENS = 300;
export const VALUATION_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

export type Valuation = { low: number; high: number; typical: number; basis: string };

export type VehicleFacts = {
  make?: unknown;
  year?: unknown;
  fuel?: unknown;
  engineCc?: unknown;
};

export function valuationModel(): string {
  const configured = process.env.VALUATION_MODEL?.trim();
  return configured || DEFAULT_VALUATION_MODEL;
}

function part(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.round(value));
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return String(Math.round(Number(value)));
  if (typeof value === "string") return value.trim().toLowerCase();
  return "";
}

/**
 * Same make, year, fuel and engine size share one estimate. Registration, colour,
 * CO2 and MOT are left out: the prompt assumes an average car of that specification,
 * and the key must not store a registration number.
 */
export function valuationCacheKey(vehicle: VehicleFacts): string {
  return `valuation:${JSON.stringify([part(vehicle.make), part(vehicle.year), part(vehicle.fuel), part(vehicle.engineCc)])}`;
}

/** The four fields the car-loan page reads. Returns null when the range is not usable. */
export function acceptValuation(out: { low?: unknown; high?: unknown; typical?: unknown; basis?: unknown } | null | undefined): Valuation | null {
  if (!out || typeof out.low !== "number" || typeof out.high !== "number" || typeof out.typical !== "number" || typeof out.basis !== "string") return null;
  const valuation: Valuation = { low: Math.round(out.low), high: Math.round(out.high), typical: Math.round(out.typical), basis: out.basis };
  if (!(valuation.low > 0 && valuation.high >= valuation.typical && valuation.typical >= valuation.low)) return null;
  return valuation;
}

export function valuationResponse(valuation: Valuation): { valuation: Valuation } {
  return { valuation: { low: valuation.low, high: valuation.high, typical: valuation.typical, basis: valuation.basis } };
}
