export const onboardingSteps = [
  "role", "niches", "frequency", "volume", "editingTime", "estimate", "ready", "account",
] as const;

const productEvents = [
  "publik_signed_in", "profile_completed", "editor_opened", "media_imported",
  "captions_generated", "export_succeeded", "export_failed",
] as const;

export type ProductEvent =
  | { event: (typeof productEvents)[number] }
  | { event: "onboarding_step_viewed"; step: (typeof onboardingSteps)[number] };

export function parseProductEvent(input: unknown): ProductEvent | null {
  if (!input || typeof input !== "object" || !("event" in input)) return null;
  if (input.event === "onboarding_step_viewed" && "step" in input) {
    const step = onboardingSteps.find((value) => value === input.step);
    return step ? { event: input.event, step } : null;
  }
  const event = productEvents.find((value) => value === input.event);
  return event ? { event } : null;
}

const anonymousKey = "editai.posthog-pilot.onboarding";
type Environment = "test" | "production";
let enabled: Promise<Environment | undefined> | undefined;
let visitId: string | undefined;

export function trackProductEvent(event: ProductEvent) {
  if (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl)
    return;
  if (location.protocol !== "editai:" &&
      !["editai.it.com", "localhost", "127.0.0.1", "[::1]"].includes(location.hostname))
    return;
  enabled ??= fetch("/api/product-analytics")
    .then(async (response) => {
      if (!response.ok) return;
      const config = await response.json() as { enabled?: boolean; environment?: Environment };
      if (config.enabled) return config.environment;
    })
    .catch(() => undefined);
  void enabled.then(async (environment) => {
    if (!environment) return;
    let anonymousId: string | null = null;
    if (environment === "production") {
      visitId ??= crypto.randomUUID();
      anonymousId = visitId;
    } else if (event.event === "onboarding_step_viewed" || event.event === "publik_signed_in") {
      anonymousId = sessionStorage.getItem(anonymousKey);
      if (!anonymousId && event.event === "onboarding_step_viewed") {
        anonymousId = crypto.randomUUID();
        sessionStorage.setItem(anonymousKey, anonymousId);
      }
      if (!anonymousId && event.event === "publik_signed_in") return;
      if (event.event === "publik_signed_in") sessionStorage.removeItem(anonymousKey);
    }
    await fetch("/api/product-analytics", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...event, anonymousId }),
      keepalive: true,
    });
  }).catch(() => {});
}
