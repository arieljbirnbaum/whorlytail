import { passwordRejection } from "./accountRules.ts";

export type PasswordStrength = {
  readonly level: 1 | 2 | 3 | 4;
  readonly label: string;
};

const CHARACTER_SETS: readonly {
  readonly pattern: RegExp;
  readonly size: number;
}[] = [
  { pattern: /[a-z]/, size: 26 },
  { pattern: /[A-Z]/, size: 26 },
  { pattern: /[0-9]/, size: 10 },
  { pattern: /[^a-zA-Z0-9]/, size: 33 },
];

/** An upper bound on the guesses needed, in bits. Repeats add nothing. */
function searchSpaceBits(password: string): number {
  const alphabet = CHARACTER_SETS.filter(({ pattern }) =>
    pattern.test(password),
  ).reduce((total, { size }) => total + size, 0);
  const characters = [...password];
  const varied = Math.min(characters.length, 2 * new Set(characters).size);
  return varied * Math.log2(Math.max(alphabet, 1));
}

/** Null while there is nothing to judge. */
export function passwordStrength(password: string): PasswordStrength | null {
  if (password === "") {
    return null;
  }
  if (passwordRejection(password) === "passwordTooShort") {
    return { level: 1, label: "Too short" };
  }
  const bits = searchSpaceBits(password);
  if (bits < 50) {
    return { level: 1, label: "Weak" };
  }
  if (bits < 70) {
    return { level: 2, label: "Fair" };
  }
  return bits < 100
    ? { level: 3, label: "Strong" }
    : { level: 4, label: "Very strong" };
}
