export type TrackCycleCount = {
  readonly cycles: readonly unknown[];
};

export function boardHasNoCycles(tracks: readonly TrackCycleCount[]): boolean {
  if (tracks.length === 0) return true;
  return tracks.every((track) => track.cycles.length === 0);
}

export function emptyTracksBesidePopulated(
  tracks: readonly TrackCycleCount[],
): boolean {
  if (boardHasNoCycles(tracks)) return false;
  return tracks.some((track) => track.cycles.length === 0);
}
