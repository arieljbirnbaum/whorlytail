import type { ReactNode } from "react";
import { Icon } from "../../Icon.tsx";

export function Lockup() {
  return (
    <div className="wt-lockup">
      <Icon name="mark" sizePx={28} />
      <span className="wt-wordmark">Whorlytail</span>
    </div>
  );
}

/** The page around everything that shows no calendar. */
export function SessionScreen(props: {
  readonly notices: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="wt-session">
      <main className="wt-session-content">
        <Lockup />
        {props.children}
      </main>
      <div className="wt-notices">{props.notices}</div>
    </div>
  );
}
