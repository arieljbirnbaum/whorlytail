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

/** The estimator's word lists are large, so only a form that needs them loads them. */
export async function loadStrengthEstimator(): Promise<StrengthEstimator> {
  const [{ ZxcvbnFactory }, { adjacencyGraphs, dictionary }] =
    await Promise.all([
      import("@zxcvbn-ts/core"),
      import("@zxcvbn-ts/language-common"),
    ]);
  const zxcvbn = new ZxcvbnFactory({ graphs: adjacencyGraphs, dictionary });
  return (password, personal) =>
    match(zxcvbn.check(password, [...personal]).score)
      .returnType<PasswordStrength>()
      .with(0, 1, () => ({ level: 1, label: "Weak" }))
      .with(2, () => ({ level: 2, label: "Fair" }))
      .with(3, () => ({ level: 3, label: "Strong" }))
      .with(4, () => ({ level: 4, label: "Very strong" }))
      .exhaustive();
}
