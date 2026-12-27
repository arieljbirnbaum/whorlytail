export type Deployment = {
  /** Names this page's local storage. Pages on one origin must not share it. */
  readonly name: string;
  readonly server: "simulated" | "configured";
};

/**
 * A pull request preview answers from sample data, or from the API in its
 * `config.json` with `?api=live`. The two keep separate storage, so that a
 * queued sample edit never reaches the API.
 */
export function deploymentOf(
  basePath: string,
  search: string,
  hasSimulatedServer: boolean,
): Deployment {
  const name = `whorlytail:${basePath}`;
  if (!hasSimulatedServer) {
    return { name, server: "configured" };
  }
  return new URLSearchParams(search).get("api") === "live"
    ? { name: `${name}:live`, server: "configured" }
    : { name, server: "simulated" };
}
