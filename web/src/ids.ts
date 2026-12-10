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

export function trackUri(plan: string, trackId: string): string {
  return `${plan}/track/${trackId}`;
}

export function cycleUri(plan: string, cycleId: string): string {
  return `${plan}/cycle/${cycleId}`;
}

export function newId(): string {
  return crypto.randomUUID();
}
