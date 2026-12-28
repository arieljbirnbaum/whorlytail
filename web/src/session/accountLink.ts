/** The one-time links that the server mails: `/app/?verify=…` and `/app/?reset=…`. */
export type AccountLink = {
  readonly kind: "verifyEmail" | "passwordReset";
  readonly token: string;
};

const PARAMETERS: Readonly<Record<AccountLink["kind"], string>> = {
  verifyEmail: "verify",
  passwordReset: "reset",
};

export function hasAccountLinkParameters(search: string): boolean {
  const query = new URLSearchParams(search);
  return Object.values(PARAMETERS).some((parameter) => query.has(parameter));
}

/** The server never mails a link with both, so such a query is no link. */
export function accountLinkOf(search: string): AccountLink | null {
  const query = new URLSearchParams(search);
  const verify = query.get(PARAMETERS.verifyEmail) ?? "";
  const reset = query.get(PARAMETERS.passwordReset) ?? "";
  if (verify !== "" && reset !== "") {
    return null;
  }
  if (reset !== "") {
    return { kind: "passwordReset", token: reset };
  }
  return verify === "" ? null : { kind: "verifyEmail", token: verify };
}

/** The same query with this link instead of any other. */
export function linkSearch(search: string, link: AccountLink | null): string {
  const query = new URLSearchParams(search);
  for (const parameter of Object.values(PARAMETERS)) {
    query.delete(parameter);
  }
  if (link !== null) {
    query.set(PARAMETERS[link.kind], link.token);
  }
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}
