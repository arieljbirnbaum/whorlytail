import {
  type ReactNode,
  useCallback,
  useState,
  useSyncExternalStore,
} from "react";
import { CalendarViewport } from "./calendar/CalendarViewport.tsx";
import { Icon } from "./Icon.tsx";
import { useAppSelector } from "./store/hooks.ts";
import { ConflictCard } from "./sync/ui/ConflictCard.tsx";
import { RollbackToast } from "./sync/ui/RollbackToast.tsx";
import { SyncPill } from "./sync/ui/SyncPill.tsx";
import "./sync/ui/sync.css";
import { TrackSkeleton } from "./sync/ui/TrackSkeleton.tsx";
import { useSyncIndicator } from "./sync/ui/useSyncIndicator.ts";
import type { WorkspaceRepository } from "./sync/workspaceRepository.ts";

const SHORT_VIEWPORT = window.matchMedia("(max-height: 500px)");
const TOPBAR_CONTENT_ID = "wt-topbar-content";
const CONFLICT_CARD_ID = "wt-conflict-card";

function subscribeToShortViewport(onChange: () => void): () => void {
  SHORT_VIEWPORT.addEventListener("change", onChange);
  return () => {
    SHORT_VIEWPORT.removeEventListener("change", onChange);
  };
}

function Workspace(props: { readonly initialNowMs: number }) {
  const hasTracks = useAppSelector((state) => state.tracks.ids.length > 0);
  const isKnown = useAppSelector((state) => state.sync.isWorkspaceKnown);
  const isLoading = useAppSelector((state) => state.sync.isActive);
  if (hasTracks) {
    return <CalendarViewport initialNowMs={props.initialNowMs} />;
  }
  return isKnown ? (
    <p className="wt-empty-workspace">No tracks yet</p>
  ) : (
    <TrackSkeleton isLoading={isLoading} />
  );
}

function Notices(props: {
  readonly repository: WorkspaceRepository;
  readonly isConflictCardOpen: boolean;
  readonly children: ReactNode;
}) {
  const { repository } = props;
  const conflicts = useAppSelector((state) => state.sync.conflicts);
  const rollback = useAppSelector((state) => state.sync.lastRejection);
  const dismiss = useCallback(() => {
    repository.dismissRejection();
  }, [repository]);
  const [conflict] = conflicts;
  return (
    <div className="wt-notices">
      {conflict === undefined || !props.isConflictCardOpen ? null : (
        <ConflictCard
          id={CONFLICT_CARD_ID}
          key={conflict.id}
          conflict={conflict}
          count={conflicts.length}
          onResolve={(id, choice) => {
            void repository.resolveConflict(id, choice);
          }}
        />
      )}
      <div aria-live="polite">
        {rollback === null ? null : (
          <RollbackToast
            key={rollback.id}
            rollback={rollback}
            onDismiss={dismiss}
          />
        )}
      </div>
      {props.children}
    </div>
  );
}

export function App(props: {
  readonly initialNowMs: number;
  readonly repository: WorkspaceRepository;
  /** Rendered with the other notices; null outside pull request previews. */
  readonly previewControls: ReactNode;
}) {
  const { repository } = props;
  const short = useSyncExternalStore(
    subscribeToShortViewport,
    () => SHORT_VIEWPORT.matches,
  );
  const [expanded, setExpanded] = useState(false);
  if (!short && expanded) {
    setExpanded(false);
  }
  const hasConflicts = useAppSelector(
    (state) => state.sync.conflicts.length > 0,
  );
  const isPillForConflicts = useAppSelector(
    (state) => state.sync.status === "conflict",
  );
  const [isConflictCardClosed, setIsConflictCardClosed] = useState(false);
  if (!hasConflicts && isConflictCardClosed) {
    setIsConflictCardClosed(false);
  }
  /** Only the conflict pill can reopen the card, so it stays closed only beside it. */
  const isConflictCardOpen = !(isConflictCardClosed && isPillForConflicts);
  const chrome = short ? (expanded ? "expanded" : "collapsed") : "full";
  const indicator = useSyncIndicator();
  const toggleStatus =
    indicator === null
      ? ""
      : `, ${indicator.label === "" ? (indicator.action?.label ?? "") : indicator.label}`;

  return (
    <div className="wt-app" data-chrome={chrome}>
      <header className="wt-topbar">
        {short ? (
          <button
            type="button"
            className="wt-chrome-toggle"
            aria-label={`Top bar${toggleStatus}`}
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
            {indicator !== null && chrome === "collapsed" ? (
              <span
                className="wt-chrome-toggle-status"
                data-tone={indicator.tone}
              />
            ) : null}
          </button>
        ) : null}
        <div
          id={TOPBAR_CONTENT_ID}
          className="wt-topbar-content"
          hidden={chrome === "collapsed"}
        >
          <span>Whorlytail</span>
          <SyncPill
            indicator={indicator}
            conflictCardId={CONFLICT_CARD_ID}
            isConflictCardOpen={isConflictCardOpen}
            onToggleConflictCard={() => {
              setIsConflictCardClosed(isConflictCardOpen);
            }}
            onRetry={() => {
              repository.retry();
            }}
          />
        </div>
      </header>
      <Workspace initialNowMs={props.initialNowMs} />
      <Notices repository={repository} isConflictCardOpen={isConflictCardOpen}>
        {props.previewControls}
      </Notices>
    </div>
  );
}
