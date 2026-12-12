import { parseProductEvent } from "../editor/product-analytics.ts";
import { hash, jsonBody } from "./security.ts";

export type AnalyticsEnvironment = "test" | "production";
export type AnalyticsConfig = { token: string; environment: AnalyticsEnvironment };

export function analyticsConfig(
  token: string | undefined,
  environment: AnalyticsEnvironment,
): AnalyticsConfig | undefined {
  return token && /^phc_[a-zA-Z0-9]+$/.test(token) ? { token, environment } : undefined;
}

export async function captureProductEvent(
  request: Request,
  config: AnalyticsConfig | undefined,
  platform: "web" | "desktop",
  account?: { owner: string | null; telemetry: number } | null,
  desktopVisitId?: string,
) {
  const headers = { "cache-control": "no-store" };
  const permitted = request.headers.get("dnt") !== "1" && request.headers.get("sec-gpc") !== "1";
  if (request.method === "GET") {
    return Response.json({
      enabled: !!config && permitted,
      environment: config?.environment,
    }, { headers });
  }
  const ignored = () => new Response(null, { status: 204, headers });
  if (!config || !permitted || request.method !== "POST" || account?.telemetry === 0)
    return ignored();
  const input = await jsonBody(request, 512).catch(() => null);
  const event = parseProductEvent(input);
  if (!event) return ignored();
  try {
    const production = config.environment === "production";
    const id = production && platform === "desktop" ? desktopVisitId : input.anonymousId;
    const anonymousId = typeof id === "string" &&
      /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(id)
      ? (production ? "editai-visit:" : "pilot-visitor:") + id
      : null;
    const isOnboarding = event.event === "onboarding_step_viewed";
    const anonymous = production || isOnboarding;
    if ((!isOnboarding && !account?.owner) || (anonymous && !anonymousId)) return ignored();
    const distinctId = anonymous ? anonymousId : await hash("posthog-pilot:" + account!.owner);
    const properties = {
      platform,
      environment: config.environment,
      $geoip_disable: true,
      $process_person_profile: !anonymous,
      ...("step" in event ? { step: event.step } : {}),
    };
    const batch = [];
    if (!production && event.event === "publik_signed_in" && anonymousId) {
      batch.push({
        event: "$identify",
        distinct_id: distinctId,
        properties: { ...properties, $anon_distinct_id: anonymousId },
      });
    }
    batch.push({ event: event.event, distinct_id: distinctId, properties });
    const response = await fetch("https://us.i.posthog.com/batch/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api_key: config.token, batch }),
      redirect: "manual",
      signal: AbortSignal.timeout(2500),
    });
    return new Response(null, { status: response.ok ? 202 : 502, headers });
  } catch {}
  return new Response(null, { status: 502, headers });
}
