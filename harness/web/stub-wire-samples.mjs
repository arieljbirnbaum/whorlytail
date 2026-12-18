/**
 * Fault response bodies shared by the Playwright stub and wire/check-fixtures.mjs.
 * Only these shapes are schema-checked against the stub; request/success samples
 * live under wire/fixtures/ and the protocol builders.
 */

export function faultBody(fault) {
  if (fault === "sessionExpired") return { error: { sessionExpired: {} } };
  if (fault === "originNotAllowed") return { error: { originNotAllowed: {} } };
  if (fault === "rateLimited") {
    return {
      error: { rateLimited: { retryAfterSeconds: 12, scope: "client" } },
    };
  }
  return { error: { serverBusy: { retryAfterSeconds: 1 } } };
}

export const stubFaultSamples = [
  { schema: "ErrorBody", value: faultBody("sessionExpired") },
  { schema: "ErrorBody", value: faultBody("originNotAllowed") },
  { schema: "ErrorBody", value: faultBody("rateLimited") },
  { schema: "ErrorBody", value: faultBody("serverBusy") },
];
