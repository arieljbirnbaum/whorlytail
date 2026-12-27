import { type APIRequestContext, expect } from "@playwright/test";

const PLAN =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-00000000000a";

export async function post(
  request: APIRequestContext,
  baseURL: string | undefined,
  path: string,
  data: unknown,
): Promise<void> {
  if (baseURL === undefined) {
    throw new Error("The Playwright project has no baseURL");
  }
  const response = await request.post(path, {
    data,
    headers: { origin: baseURL },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

export async function resetServer(
  request: APIRequestContext,
  baseURL: string | undefined,
): Promise<void> {
  await post(request, baseURL, "/__test/reset", {});
}

/** Signs up at the API under `apiPrefix` and gives the account one plan. */
export async function signUpWithPlan(
  request: APIRequestContext,
  baseURL: string | undefined,
  apiPrefix: string,
): Promise<void> {
  const rpc = (data: unknown) =>
    post(request, baseURL, `${apiPrefix}/rpc`, data);
  await rpc({
    account: {
      command: "signUp",
      username: "ada",
      password: "correct horse battery",
      timeZone: "Europe/Berlin",
      invite: "test-invite",
      deliverSessionAs: "cookie",
    },
  });
  await rpc({
    plans: {
      command: "createPlan",
      plan: PLAN,
      name: "Real plan",
      idempotencyKey: "create",
      version: 0,
    },
  });
  await rpc({
    plan: {
      plan: PLAN,
      command: "addTrack",
      track: `${PLAN}/track/00000000-0000-4000-8000-00000000000b`,
      index: 0,
      idempotencyKey: "track",
      version: 0,
    },
  });
}
