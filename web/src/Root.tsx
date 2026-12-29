import { type ReactNode, useState } from "react";
import { match } from "ts-pattern";
import { App } from "./App.tsx";
import type { Registration } from "./protocol/client.ts";
import type { AccountLink } from "./session/accountLink.ts";
import type { AccountProblem } from "./session/accountProblem.ts";
import type {
  AccountService,
  EmailVerification,
} from "./session/accountService.ts";
import { NewPasswordCard, VerifyEmailCard } from "./session/ui/LinkCards.tsx";
import { SessionScreen } from "./session/ui/SessionScreen.tsx";
import { SignInCards } from "./session/ui/SignInCards.tsx";
import { useAppSelector } from "./store/hooks.ts";
import { StatusPill } from "./sync/ui/SyncPill.tsx";
import { useSyncIndicator } from "./sync/ui/useSyncIndicator.ts";
import type { WorkspaceRepository } from "./sync/workspaceRepository.ts";

/** Shown until the server says whether this browser has a session. */
function BootStatus(props: { readonly onRetry: () => void }) {
  const indicator = useSyncIndicator();
  return (
    <div className="wt-boot-status">
      {indicator === null ? null : (
        <StatusPill indicator={indicator} onAction={props.onRetry} />
      )}
    </div>
  );
}

export function Root(props: {
  readonly deployment: string;
  readonly initialNowMs: number;
  readonly initialLink: AccountLink | null;
  readonly accounts: AccountService;
  readonly repository: WorkspaceRepository;
  /** Null outside pull request previews. */
  readonly previewControls: ReactNode;
}) {
  const { accounts, repository, previewControls } = props;
  const account = useAppSelector((state) => state.sync.account);
  const sessionUsername = useAppSelector(({ sync }) =>
    sync.account.kind === "present" && sync.status !== "unauthenticated"
      ? sync.account.username
      : null,
  );
  const [link, setLink] = useState(props.initialLink);
  const [emailVerification, setEmailVerification] =
    useState<EmailVerification | null>(null);

  const signUp = async (
    registration: Registration,
    email: string,
  ): Promise<AccountProblem | null> => {
    const result = await accounts.signUp(registration, email);
    if (result.kind === "failed") {
      return result.problem;
    }
    setEmailVerification(result.verification);
    return null;
  };

  if (link !== null) {
    const leave = (): void => {
      setLink(null);
      repository.retry();
    };
    return (
      <SessionScreen notices={previewControls}>
        {link.kind === "passwordReset" ? (
          <NewPasswordCard
            token={link.token}
            completePasswordReset={accounts.completePasswordReset}
            onDone={leave}
          />
        ) : (
          <VerifyEmailCard
            token={link.token}
            verifyEmail={accounts.verifyEmail}
            onRequestNewLink={
              sessionUsername === null
                ? null
                : () => {
                    setEmailVerification({
                      username: sessionUsername,
                      email: "",
                      isSent: false,
                      problem: null,
                    });
                    leave();
                  }
            }
            onDone={leave}
          />
        )}
      </SessionScreen>
    );
  }

  return match(account)
    .with({ kind: "present" }, ({ username }) => (
      <App
        key={username}
        deployment={props.deployment}
        username={username}
        initialNowMs={props.initialNowMs}
        repository={repository}
        previewControls={previewControls}
        accounts={accounts}
        emailVerification={
          emailVerification?.username === username ? emailVerification : null
        }
        onEmailVerificationDismissed={() => {
          setEmailVerification(null);
        }}
      />
    ))
    .with({ kind: "absent" }, () => (
      <SessionScreen notices={previewControls}>
        <SignInCards
          nowMs={props.initialNowMs}
          logIn={accounts.logIn}
          signUp={signUp}
          requestPasswordReset={accounts.requestPasswordReset}
        />
      </SessionScreen>
    ))
    .with({ kind: "unknown" }, () => (
      <SessionScreen notices={previewControls}>
        <BootStatus
          onRetry={() => {
            repository.retry();
          }}
        />
      </SessionScreen>
    ))
    .exhaustive();
}
