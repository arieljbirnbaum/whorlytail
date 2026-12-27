const TRACKS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/** Still while nothing is on its way, for example when signed out. */
export function TrackSkeleton(props: { readonly isLoading: boolean }) {
  return (
    <main
      className="wt-skeleton"
      aria-label="Plans"
      aria-busy={props.isLoading}
    >
      {TRACKS.map((track) => (
        <div key={track} className="wt-skeleton-track">
          <div className="wt-skeleton-header" />
          <div className="wt-skeleton-cycle" />
          <div className="wt-skeleton-cycle" />
        </div>
      ))}
    </main>
  );
}
