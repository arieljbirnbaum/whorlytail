import { useState, useSyncExternalStore } from "react";
import { CalendarViewport } from "./calendar/CalendarViewport.tsx";
import { Icon } from "./Icon.tsx";

const SHORT_VIEWPORT = window.matchMedia("(max-height: 500px)");
const TOPBAR_CONTENT_ID = "wt-topbar-content";

function subscribeToShortViewport(onChange: () => void): () => void {
  SHORT_VIEWPORT.addEventListener("change", onChange);
  return () => {
    SHORT_VIEWPORT.removeEventListener("change", onChange);
  };
}

export function App(props: { readonly initialNowMs: number }) {
  const short = useSyncExternalStore(
    subscribeToShortViewport,
    () => SHORT_VIEWPORT.matches,
  );
  const [expanded, setExpanded] = useState(false);
  if (!short && expanded) {
    setExpanded(false);
  }
  const chrome = short ? (expanded ? "expanded" : "collapsed") : "full";

  return (
    <div className="wt-app" data-chrome={chrome}>
      <header className="wt-topbar">
        {short ? (
          <button
            type="button"
            className="wt-chrome-toggle"
            aria-label="Top bar"
            aria-expanded={expanded}
            aria-controls={TOPBAR_CONTENT_ID}
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            <Icon name="mark" sizePx={18} />
            <span className="wt-chevron" data-open={expanded}>
              <Icon name="chevron" sizePx={12} />
            </span>
          </button>
        ) : null}
        <div id={TOPBAR_CONTENT_ID} hidden={chrome === "collapsed"}>
          Whorlytail
        </div>
      </header>
      <CalendarViewport initialNowMs={props.initialNowMs} />
    </div>
  );
}
