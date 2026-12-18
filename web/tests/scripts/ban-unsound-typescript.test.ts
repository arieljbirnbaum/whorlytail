import assert from "node:assert/strict";
import { test } from "node:test";
import { findUnsoundConstructs } from "../../scripts/ban-unsound-typescript.ts";

test("findUnsoundConstructs allows as const and reports as, angle brackets, !, and any", () => {
  const source = `
const allowed = ["a"] as const;
const cast = value as number;
const angle = <string>value;
const bang = value!.length;
const loose: any = value;
`;
  const findings = findUnsoundConstructs(source, "probe.ts");
  assert.deepEqual(
    findings.map((finding) => finding.kind),
    [
      "`as` assertion",
      "angle-bracket type assertion",
      "non-null assertion",
      "`any` type",
    ],
  );
});

test("findUnsoundConstructs reports no findings for clean source", () => {
  const source = `const labels = ["a", "b"] as const;\nconst n: number = 1;\n`;
  assert.deepEqual(findUnsoundConstructs(source, "clean.ts"), []);
});
