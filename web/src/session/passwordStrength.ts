import { match } from "ts-pattern";

export type PasswordStrength = {
  readonly level: 1 | 2 | 3 | 4;
  readonly label: string;
};

/** `personal` holds what an attacker would try first, such as the username. */
export type StrengthEstimator = (
  password: string,
  personal: readonly string[],
) => PasswordStrength;

export type BreachChecker = (password: string) => Promise<boolean>;

export type PasswordChecks = {
  readonly estimate: StrengthEstimator;
  readonly isExposed: BreachChecker;
};

/** The estimator's word lists are large, so only a form that needs them loads them. */
export async function loadPasswordChecks(): Promise<PasswordChecks> {
  const [
    { ZxcvbnFactory },
    { adjacencyGraphs, dictionary },
    english,
    { matcherPwnedFactory },
  ] = await Promise.all([
    import("@zxcvbn-ts/core"),
    import("@zxcvbn-ts/language-common"),
    import("@zxcvbn-ts/language-en"),
    import("@zxcvbn-ts/matcher-pwned"),
  ]);
  const zxcvbn = new ZxcvbnFactory({
    graphs: adjacencyGraphs,
    dictionary: { ...dictionary, ...english.dictionary },
    translations: english.translations,
  });
  const breaches = new ZxcvbnFactory(
    { maxLength: 512 },
    {
      pwned: matcherPwnedFactory(async (input, init) => {
        const response = await fetch(input, {
          ...init,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          return response;
        }
        const body = await response.text();
        const entries = body
          .split(/\r?\n/)
          .filter((line) => !line.endsWith(":0"));
        return new Response(entries.join("\n"), { status: response.status });
      }, {}),
    },
  );
  return {
    estimate: (password, personal) =>
      match(zxcvbn.check(password, [...personal]).score)
        .returnType<PasswordStrength>()
        .with(0, 1, () => ({ level: 1, label: "Weak" }))
        .with(2, () => ({ level: 2, label: "Fair" }))
        .with(3, () => ({ level: 3, label: "Strong" }))
        .with(4, () => ({ level: 4, label: "Very strong" }))
        .exhaustive(),
    isExposed: async (password) => {
      try {
        const result = await breaches.checkAsync(password, []);
        return result.sequence.some(({ pattern }) => pattern === "pwned");
      } catch {
        return false;
      }
    },
  };
}

export async function loadStrengthEstimator(): Promise<StrengthEstimator> {
  return (await loadPasswordChecks()).estimate;
}
