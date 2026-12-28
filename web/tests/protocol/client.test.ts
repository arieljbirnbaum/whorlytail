import { describe, expect, test } from "vitest";
import {
  createProtocolClient,
  type ProtocolClient,
} from "../../src/protocol/client.ts";
import type { WireRequest } from "../../src/protocol/requests.ts";
import type { WirePath, WireReply } from "../../src/protocol/transport.ts";
import { wireFixture } from "./fixtures.ts";

const PLAN =
  "whorlytail://alice@whorlytail.test/plan/00000000-0000-0000-0000-000000000001";
const WORKING_DATA = { idempotencyKey: "key-1", version: 3 };

type SentRequest = { readonly path: WirePath; readonly request: WireRequest };

function answering(reply: WireReply): {
  readonly client: ProtocolClient;
  readonly sent: SentRequest[];
} {
  const sent: SentRequest[] = [];
  const client = createProtocolClient((path, request) => {
    sent.push({ path, request });
    return Promise.resolve(reply);
  });
  return { client, sent };
}

function reply(status: number, body: unknown): WireReply {
  return { kind: "reply", status, body, retryAfterSeconds: null };
}

function write(client: ProtocolClient) {
  return client.writeBacklogCommand(
    PLAN,
    { command: "removeGoal", goal: `${PLAN}/goal/1` },
    WORKING_DATA,
  );
}

describe("requests", () => {
  const unmodified = reply(200, { unmodified: null, version: 4 });

  test("reads name one kind and send a version only when they have one", async () => {
    const { client, sent } = answering(unmodified);
    await client.readProfile();
    await client.readPlanList(null);
    await client.readPlanList(4);
    await client.readSnapshot(PLAN, null);
    await client.readSnapshot(PLAN, 4);
    expect(sent).toEqual([
      { path: "/query", request: { profile: { query: "account" } } },
      { path: "/query", request: { plans: { query: "listPlans" } } },
      {
        path: "/query",
        request: { plans: { query: "listPlans", version: 4 } },
      },
      {
        path: "/query",
        request: { plan: { plan: PLAN, query: "snapshot" } },
      },
      {
        path: "/query",
        request: { plan: { plan: PLAN, query: "snapshot", version: 4 } },
      },
    ]);
  });

  test("account commands ask for a session cookie, never a token", async () => {
    const { client, sent } = answering(reply(200, { accepted: null }));
    const credentials = { username: "ada", password: "correct horse" };
    const registration = {
      ...credentials,
      timeZone: "Europe/Berlin",
      invite: "invite",
    };
    await client.logIn(credentials);
    await client.signUp(registration);
    await client.logOut();
    await client.verifyEmail("token");
    await client.requestEmailChange("ada@example.com");
    await client.requestPasswordReset("ada");
    await client.completePasswordReset({
      token: "token",
      newPassword: "battery staple",
    });
    expect(sent.map(({ path }) => path)).toEqual(Array(7).fill("/rpc"));
    expect(sent.map(({ request }) => request)).toEqual([
      {
        account: {
          command: "logIn",
          ...credentials,
          deliverSessionAs: "cookie",
        },
      },
      {
        account: {
          command: "signUp",
          ...registration,
          deliverSessionAs: "cookie",
        },
      },
      { logOut: {} },
      { account: { command: "verifyEmail", token: "token" } },
      { profile: { command: "requestEmailChange", email: "ada@example.com" } },
      { account: { command: "requestPasswordReset", username: "ada" } },
      {
        account: {
          command: "completePasswordReset",
          token: "token",
          newPassword: "battery staple",
        },
      },
    ]);
  });

  test("writes keep composites nested beside the routing and working data", async () => {
    const { client, sent } = answering(
      reply(200, wireFixture("responses", "AcceptedAt", 0)),
    );
    const edge = { blocker: `${PLAN}/goal/1`, blocked: `${PLAN}/goal/2` };
    await client.writeBacklogCommand(
      PLAN,
      { command: "addDependencyEdge", edge },
      WORKING_DATA,
    );
    await client.writePlanCommand(
      { command: "renamePlan", plan: PLAN, name: "Main" },
      WORKING_DATA,
    );
    expect(sent).toEqual([
      {
        path: "/rpc",
        request: {
          plan: {
            command: "addDependencyEdge",
            edge,
            plan: PLAN,
            ...WORKING_DATA,
          },
        },
      },
      {
        path: "/rpc",
        request: {
          plans: {
            command: "renamePlan",
            plan: PLAN,
            name: "Main",
            ...WORKING_DATA,
          },
        },
      },
    ]);
  });
});

describe("reads", () => {
  test("an unmodified read carries no result", async () => {
    const { client } = answering(
      reply(200, wireFixture("responses", "PlanListRead", 0)),
    );
    expect(await client.readPlanList(4)).toEqual({
      kind: "unmodified",
      version: 4,
    });
  });

  test("a full read decodes the result with the schema of the query", async () => {
    const snapshot = wireFixture("responses", "PlanSnapshot", 1);
    const { client } = answering(reply(200, { version: 7, result: snapshot }));
    expect(await client.readSnapshot(PLAN, null)).toEqual({
      kind: "read",
      version: 7,
      result: snapshot,
    });
    expect(await client.readProfile()).toEqual({
      kind: "unexpectedReply",
      status: 200,
    });
  });
});

describe("writes", () => {
  test("acceptance and rejection are told apart by their bodies", async () => {
    const accepted = answering(
      reply(200, wireFixture("responses", "AcceptedAt", 0)),
    );
    expect(await write(accepted.client)).toEqual({
      kind: "accepted",
      version: 3,
    });
    const rejected = answering(
      reply(422, { rejected: { goalNotFound: "g" }, version: 3 }),
    );
    expect(await write(rejected.client)).toEqual({
      kind: "rejected",
      rejection: { goalNotFound: "g" },
    });
  });
});

describe("failures", () => {
  test.each([
    [{ kind: "unreachable" }, { kind: "unreachable" }],
    [
      reply(412, { error: { versionMismatch: { version: 9 } } }),
      { kind: "versionMismatch", version: 9 },
    ],
    [reply(401, { error: { unauthorized: {} } }), { kind: "unauthenticated" }],
    [
      reply(401, { error: { sessionExpired: {} } }),
      { kind: "unauthenticated" },
    ],
    [
      reply(429, {
        error: { rateLimited: { retryAfterSeconds: 12, scope: "client" } },
      }),
      { kind: "rateLimited", retryAfterMs: 12_000 },
    ],
    [
      reply(503, { error: { serverBusy: { retryAfterSeconds: 2 } } }),
      { kind: "serverError", retryAfterMs: 2_000 },
    ],
    [
      reply(500, { error: { internal: {} } }),
      { kind: "serverError", retryAfterMs: null },
    ],
    [reply(502, null), { kind: "serverError", retryAfterMs: null }],
    [
      { kind: "reply", status: 429, body: null, retryAfterSeconds: 5 },
      { kind: "rateLimited", retryAfterMs: 5_000 },
    ],
    [reply(404, { error: { planNotFound: PLAN } }), { kind: "planGone" }],
    [
      reply(413, { error: { payloadTooLarge: { maxBytes: 1 } } }),
      { kind: "unsendable", problem: "tooLarge" },
    ],
    [{ kind: "misconfigured" }, { kind: "misconfigured" }],
    [reply(403, { error: { originNotAllowed: {} } }), { kind: "refused" }],
    [reply(200, "<html>"), { kind: "unexpectedReply", status: 200 }],
  ] satisfies [WireReply, object][])("%j", async (wireReply, outcome) => {
    expect(await write(answering(wireReply).client)).toEqual(outcome);
  });
});

describe("answers to account commands", () => {
  const logIn = (answer: WireReply) =>
    answering(answer).client.logIn({ username: "ada", password: "x" });

  test.each<[string, WireReply, unknown]>([
    ["accepted", reply(200, { accepted: null }), { kind: "accepted" }],
    [
      "wrong credentials, which are no expired session",
      reply(401, { rejected: "invalidCredentials" }),
      { kind: "rejected", rejection: "invalidCredentials" },
    ],
    [
      "no session",
      reply(401, { error: { unauthorized: {} } }),
      { kind: "unauthenticated" },
    ],
    ["no connection", { kind: "unreachable" }, { kind: "unreachable" }],
    [
      "a body of another kind",
      reply(200, { accepted: null, version: 1 }),
      { kind: "unexpectedReply", status: 200 },
    ],
  ])("%s", async (_name, answer, outcome) => {
    expect(await logIn(answer)).toEqual(outcome);
  });
});
