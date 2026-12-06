const scheme = "whorlytail://";

export function planUri(
  username: string,
  serverName: string,
  planId: string,
): string {
  return `${scheme}${username}@${serverName}/plan/${planId}`;
}

export function goalUri(plan: string, goalId: string): string {
  return `${plan}/goal/${goalId}`;
}

export function newId(): string {
  return crypto.randomUUID();
}
