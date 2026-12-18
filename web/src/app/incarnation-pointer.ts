function incarnationPointerKey(serverName: string, username: string): string {
  return `whorlytail:incarnation:${serverName}:${username}`;
}

export function readIncarnationPointer(
  serverName: string,
  username: string,
): string | null {
  try {
    return localStorage.getItem(incarnationPointerKey(serverName, username));
  } catch {
    return null;
  }
}

export function writeIncarnationPointer(
  serverName: string,
  username: string,
  incarnationId: string,
): void {
  try {
    localStorage.setItem(
      incarnationPointerKey(serverName, username),
      incarnationId,
    );
  } catch (error) {
    console.error(error);
  }
}

export function clearIncarnationPointer(
  serverName: string,
  username: string,
): void {
  try {
    localStorage.removeItem(incarnationPointerKey(serverName, username));
  } catch (error) {
    console.error(error);
  }
}
