import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { z } from "zod";
import { RejectionName } from "../../src/protocol/schema.generated.ts";
import {
  emailRejection,
  passwordRejection,
  usernameRejection,
} from "../../src/session/accountRules.ts";

const samplesSchema = z.array(
  z.strictObject({ value: z.string(), rejected: RejectionName.nullable() }),
);
const fixturesSchema = z.strictObject({
  username: samplesSchema,
  password: samplesSchema,
  email: samplesSchema,
});

const fixtures = fixturesSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../../../wire/fixtures/account-rules.json", import.meta.url),
      "utf8",
    ),
  ),
);

test.each([
  { samples: fixtures.username, rejectionOf: usernameRejection },
  { samples: fixtures.password, rejectionOf: passwordRejection },
  { samples: fixtures.email, rejectionOf: emailRejection },
])("$rejectionOf.name agrees with the server", ({ samples, rejectionOf }) => {
  for (const { value, rejected } of samples) {
    expect([value, rejectionOf(value)]).toEqual([value, rejected]);
  }
});
