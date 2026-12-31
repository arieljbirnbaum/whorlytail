import {
  type ReactNode,
  useCallback,
  useState,
  useSyncExternalStore,
} from "react";
import { BacklogWorkspace } from "./backlog/BacklogWorkspace.tsx";
import { PlansMenu } from "./backlog/PlansMenu.tsx";
import { CalendarViewport } from "./calendar/CalendarViewport.tsx";
import { FocusWorkspace } from "./focus/FocusWorkspace.tsx";
import { FocusModelProvider } from "./focus/useFocusModel.tsx";
import { Icon } from "./Icon.tsx";
import { HistoryButtons, ModalHost, UndoToast } from "./modals/ModalHost.tsx";
import { WorkspaceEditorProvider } from "./modals/WorkspaceEditor.tsx";
import {
  useBeaconPreferences,
  ViewPreferencesProvider,
} from "./preferences/ViewPreferences.tsx";
import type {
  AccountService,
  EmailVerification,
} from "./session/accountService.ts";
import { AccountMenu } from "./session/ui/AccountMenu.tsx";
import {
  EmailVerificationCard,
  SignInAgainCard,
} from "./session/ui/sessionNotices.tsx";
import { useSignOut } from "./session/ui/useSignOut.tsx";
import { BeaconPolicy } from "./shell/BeaconPolicy.tsx";
import { SurfaceProvider, useSurface } from "./shell/surface.tsx";
import { useAppSelector } from "./store/hooks.ts";
import { ConflictCard } from "./sync/ui/ConflictCard.tsx";
import { RollbackToast } from "./sync/ui/RollbackToast.tsx";
import { SyncPill } from "./sync/ui/SyncPill.tsx";
import { TrackSkeleton } from "./sync/ui/TrackSkeleton.tsx";
import { useSyncIndicator } from "./sync/ui/useSyncIndicator.ts";
import type { WorkspaceRepository } from "./sync/workspaceRepository.ts";
import { NARROW_QUERY, useMediaQuery } from "./ui/useMediaQuery.ts";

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
  /** A new account's starter tracks arrive with its first sync. */
  const isSynced = useAppSelector(
    ({ sync }) => sync.isWorkspaceKnown && sync.lastSyncedAt !== null,
  );
  const isLoading = useAppSelector((state) => state.sync.isActive);
  if (hasTracks) {
    return (
      <FocusWorkspace>
        {(chronograph) => (
          <CalendarViewport
            initialNowMs={props.initialNowMs}
            chronograph={chronograph}
          />
        )}
      </FocusWorkspace>
    );
  }
  return isSynced ? (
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
      <UndoToast />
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

type AppProps = {
  readonly deployment: string;
  readonly username: string;
  readonly initialNowMs: number;
  readonly repository: WorkspaceRepository;
  /** Rendered with the other notices; null outside pull request previews. */
  readonly previewControls: ReactNode;
  readonly accounts: AccountService;
  /** Null once dismissed, and for everyone who has not just asked for it. */
  readonly emailVerification: EmailVerification | null;
  readonly onEmailVerificationDismissed: () => void;
};

export function App(props: AppProps) {
  return (
    <SurfaceProvider>
      <ViewPreferencesProvider
        deployment={props.deployment}
        username={props.username}
      >
        <WorkspaceEditorProvider repository={props.repository}>
          <FocusModelProvider>
            <BeaconPolicy>
              <AppContent {...props} />
            </BeaconPolicy>
          </FocusModelProvider>
        </WorkspaceEditorProvider>
      </ViewPreferencesProvider>
    </SurfaceProvider>
  );
}

function AppContent(props: AppProps) {
  const { accounts, repository, emailVerification } = props;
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
  const account = useAppSelector((state) => state.sync.account);
  const isSignedOut = useAppSelector(
    (state) => state.sync.status === "unauthenticated",
  );
  const [isSignInCardClosed, setIsSignInCardClosed] = useState(false);
  if (!isSignedOut && isSignInCardClosed) {
    setIsSignInCardClosed(false);
  }
  const signOut = useSignOut(accounts.signOut);
  const chrome = short ? (expanded ? "expanded" : "collapsed") : "full";
  const indicator = useSyncIndicator();
  const { surface, setSurface } = useSurface();
  const { beacon, dismissBeacon } = useBeaconPreferences();
  const narrow = useMediaQuery(NARROW_QUERY);
  const calendarBeacon = surface === "focus" && beacon === "calendar";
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
          <AccountMenu hasMark={!short} onSignOut={signOut.request} />
          <PlansMenu />
          <fieldset className="wt-surface-switch">
            <legend className="wt-visually-hidden">Surface</legend>
            <button
              type="button"
              data-surface="calendar"
              aria-pressed={surface === "calendar"}
              aria-label="Calendar"
              className={calendarBeacon ? "wt-beacon" : undefined}
              onClick={() => {
                if (calendarBeacon) {
                  dismissBeacon("calendar");
                }
                setSurface("calendar");
              }}
            >
              {narrow ? (
                <span className="wt-surface-switch-icon">
                  <Icon name="calendar" sizePx={14} />
                </span>
              ) : null}
              <span className="wt-surface-switch-label">Calendar</span>
            </button>
            <button
              type="button"
              data-surface="focus"
              aria-pressed={surface === "focus"}
              aria-label="Focus"
              onClick={() => {
                setSurface("focus");
              }}
            >
              {narrow ? (
                <span className="wt-surface-switch-icon">
                  <Icon name="focus" sizePx={14} />
                </span>
              ) : null}
              <span className="wt-surface-switch-label">Focus</span>
            </button>
          </fieldset>
          <SyncPill
            indicator={indicator}
            conflictCardId={CONFLICT_CARD_ID}
            isConflictCardOpen={isConflictCardOpen}
            onToggleConflictCard={() => {
              setIsConflictCardClosed(isConflictCardOpen);
            }}
            onAction={() => {
              if (isSignedOut) {
                setIsSignInCardClosed(false);
              } else {
                repository.retry();
              }
            }}
          />
          <HistoryButtons />
        </div>
      </header>
      <BacklogWorkspace>
        <Workspace initialNowMs={props.initialNowMs} />
      </BacklogWorkspace>
      <ModalHost />
      <Notices repository={repository} isConflictCardOpen={isConflictCardOpen}>
        {isSignedOut && account.kind === "present" && !isSignInCardClosed ? (
          <SignInAgainCard
            key={account.username}
            username={account.username}
            logIn={accounts.logIn}
            onUseAnotherAccount={signOut.switchAccounts}
            onDismiss={() => {
              setIsSignInCardClosed(true);
            }}
          />
        ) : null}
        {emailVerification === null || isSignedOut ? null : (
          <EmailVerificationCard
            verification={emailVerification}
            requestEmailChange={accounts.requestEmailChange}
            onDismiss={props.onEmailVerificationDismissed}
          />
        )}
        {props.previewControls}
      </Notices>
      {signOut.dialog}
    </div>
  );
}
