import assert from "node:assert/strict";
import test from "node:test";
import { analyticsConfig, captureProductEvent } from "../lib/server/product-analytics.ts";

const token = "phc_example";
const pilot = analyticsConfig(token, "test");
const production = analyticsConfig(token, "production");
const anonymousId = "752f7463-6d43-4207-a259-5efb01843e63";
const account = { owner: "editai-account-id", telemetry: 1 };
function event(body: object, headers?: HeadersInit) {
  return new Request("http://localhost/api/product-analytics", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

test("pilot events send only allowed properties and link onboarding to the same account on both platforms", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
  const filters = { title: "private project", url: "private path" };
  assert.equal((await captureProductEvent(event({
    event: "onboarding_step_viewed", step: "account", anonymousId, ...filters,
  }), pilot, "web")).status, 202);
  await captureProductEvent(event({ event: "publik_signed_in", anonymousId, ...filters }), pilot, "web", account);
  await captureProductEvent(event({ event: "export_succeeded", ...filters }), pilot, "desktop", account);
  const [onboarding, signedIn, exported] = calls.mock.calls.map(({ arguments: args }) => {
    const [url, request] = args as unknown as [string, RequestInit];
    assert.equal(url, "https://us.i.posthog.com/batch/");
    return JSON.parse(request.body as string).batch;
  });
  assert.deepEqual(onboarding, [{
    event: "onboarding_step_viewed",
    distinct_id: "pilot-visitor:" + anonymousId,
    properties: {
      platform: "web", environment: "test", step: "account",
      $geoip_disable: true, $process_person_profile: false,
    },
  }]);
  assert.equal(signedIn[0].event, "$identify");
  assert.equal(signedIn[0].properties.$anon_distinct_id, onboarding[0].distinct_id);
  assert.equal(signedIn[1].distinct_id, exported[0].distinct_id);
  assert.notEqual(exported[0].distinct_id, account.owner);
  assert.deepEqual(exported[0].properties, {
    platform: "desktop", environment: "test", $geoip_disable: true, $process_person_profile: true,
  });
});

test("disabled, opted-out, anonymous editor and malformed events do not leave EditAI", async (t) => {
  const calls = t.mock.method(globalThis, "fetch");
  const edit = { event: "export_succeeded" };
  await captureProductEvent(event(edit), undefined, "desktop", account);
  await captureProductEvent(event(edit), pilot, "desktop", { ...account, telemetry: 0 });
  await captureProductEvent(event(edit, { "sec-gpc": "1" }), production, "desktop", account, anonymousId);
  await captureProductEvent(event({ ...edit, anonymousId }, { dnt: "1" }), production, "web", account);
  await captureProductEvent(event(edit), pilot, "web");
  await captureProductEvent(event({ event: "onboarding_step_viewed", step: "private", anonymousId }), pilot, "web");
  assert.equal(calls.mock.callCount(), 0);
});

test("production tracks visits without joining accounts or trusting a desktop renderer's visit ID", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
  const desktopId = "4e2cd2a4-2f22-4388-801f-4ac53ea54739";
  await captureProductEvent(event({ event: "onboarding_step_viewed", step: "account", anonymousId }), production, "web");
  await captureProductEvent(event({ event: "publik_signed_in", anonymousId }), production, "web", account);
  await captureProductEvent(event({ event: "export_succeeded", anonymousId }), production, "desktop", account, desktopId);
  const events = calls.mock.calls.map(({ arguments: args }) => {
    const [, request] = args as unknown as [string, RequestInit];
    const { batch } = JSON.parse(request.body as string);
    assert.equal(batch.length, 1);
    assert.equal(batch[0].properties.environment, "production");
    assert.equal(batch[0].properties.$process_person_profile, false);
    return batch[0];
  });
  assert.equal(events[0].distinct_id, "editai-visit:" + anonymousId);
  assert.equal(events[0].distinct_id, events[1].distinct_id);
  assert.equal(events[2].distinct_id, "editai-visit:" + desktopId);
  assert.ok(!JSON.stringify(events).includes(account.owner));
});
