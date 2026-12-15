import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { clientKey, limited } from "@/lib/rate-limit";
import { sharedCache } from "@/lib/shared-cache";
import { acceptValuation, valuationCacheKey, valuationModel, valuationResponse, VALUATION_CACHE_TTL_SECONDS, VALUATION_MAX_TOKENS } from "@/lib/valuation";

/**
 * Vehicle facts → a likely UK private-sale price range, estimated by Claude (ANTHROPIC_API_KEY).
 * A guide for sizing the loan, never a valuation or an offer: the page says so. Without a key the page asks for the price.
 *
 * The model defaults to Haiku 5.5 (VALUATION_MODEL overrides it). Thinking is off so the
 * token cap covers the four-field JSON only. Repeated lookups of the same make, year, fuel
 * and engine size are served from the shared cache for seven days.
 */
const Valuation = z.object({
  low: z.number().describe("Lower end of a likely UK private-sale price in GBP"),
  high: z.number().describe("Upper end of a likely UK private-sale price in GBP"),
  typical: z.number().describe("Most likely UK private-sale price in GBP"),
  basis: z.string().describe("One short sentence on what the estimate assumes, e.g. average mileage and condition for its age"),
});

const unavailable = () => NextResponse.json({ error: "Value estimates aren’t available right now. Enter the price of the car instead." }, { status: 503 });
const unusable = () => NextResponse.json({ error: "We couldn’t estimate a value for this vehicle. Enter the price instead." }, { status: 502 });

export async function POST(req: NextRequest) {
  if (await limited("valuation", clientKey(req.headers))) return NextResponse.json({ error: "Too many requests. Please wait a minute and try again." }, { status: 429 });
  if (!process.env.ANTHROPIC_API_KEY) return unavailable();
  const body = await req.json().catch(() => ({}));
  const v = body.vehicle || {};
  if (!v.make) return NextResponse.json({ error: "No vehicle to estimate." }, { status: 400 });

  const cacheKey = valuationCacheKey(v);
  const store = await sharedCache();
  try {
    const cached = acceptValuation((await store.get(cacheKey)) as { low?: unknown; high?: unknown; typical?: unknown; basis?: unknown } | null);
    if (cached) return NextResponse.json(valuationResponse(cached));
  } catch (error) {
    console.error("[valuation] cache read failed", error);
  }

  const facts = [`Make: ${v.make}`, v.year && `Year of manufacture: ${v.year}`, v.fuel && `Fuel: ${v.fuel}`, v.engineCc && `Engine: ${v.engineCc} cc`, v.co2 && `CO2: ${v.co2} g/km`, v.colour && `Colour: ${v.colour}`, v.motStatus && `MOT: ${v.motStatus}`].filter(Boolean).join("\n");
  try {
    const client = new Anthropic();
    const res = await client.messages.parse({
      model: valuationModel(),
      max_tokens: VALUATION_MAX_TOKENS,
      thinking: { type: "disabled" },
      output_config: { effort: "low", format: zodOutputFormat(Valuation) },
      system: "You estimate used-car prices for a UK credit union's car-loan calculator. Given the DVLA record of a vehicle (make, year, fuel, engine size; the model is not provided), estimate a likely private-sale price range in GBP today, assuming average mileage and condition for its age and a mid-range model for that make and engine. Round to the nearest £50. Be realistic and conservative. The estimate is a guide for sizing a loan, not a valuation.",
      messages: [{ role: "user", content: `Estimate the price of this vehicle:\n${facts}` }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return unusable();
    const valuation = acceptValuation(res.parsed_output);
    if (!valuation) return unusable();
    try {
      await store.set(cacheKey, valuation, VALUATION_CACHE_TTL_SECONDS);
    } catch (error) {
      console.error("[valuation] cache write failed", error);
    }
    return NextResponse.json(valuationResponse(valuation));
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "Value estimates are busy right now. Enter the price of the car instead." }, { status: 503 });
    if (e instanceof Anthropic.APIError) console.error("[valuation] API error", e.status, e.message);
    else console.error("[valuation]", e);
    return unavailable();
  }
}
