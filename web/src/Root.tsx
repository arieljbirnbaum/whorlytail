import { type ReactNode, useState } from "react";
import { match } from "ts-pattern";
import { App } from "./App.tsx";
import type {
  AccountOutcome,
  ProtocolClient,
  Registration,
} from "./protocol/client.ts";
import type { AccountLink } from "./session/accountLink.ts";
import { problemOf } from "./session/accountProblem.ts";
import { NewPasswordCard, VerifyEmailCard } from "./session/ui/LinkCards.tsx";
import { SessionScreen } from "./session/ui/SessionScreen.tsx";
import { SignInCards } from "./session/ui/SignInCards.tsx";
import type { EmailVerification } from "./session/ui/sessionNotices.tsx";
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
  readonly initialNowMs: number;
  readonly initialLink: AccountLink | null;
  readonly client: ProtocolClient;
  readonly repository: WorkspaceRepository;
  /** Null outside pull request previews. */
  readonly previewControls: ReactNode;
}) {
  const { client, repository, previewControls } = props;
  const account = useAppSelector((state) => state.sync.account);
  const sessionUsername = useAppSelector(({ sync }) =>
    sync.account.kind === "present" && sync.status !== "unauthenticated"
      ? sync.account.username
      : null,
  );
  const [link, setLink] = useState(props.initialLink);
  const [emailVerification, setEmailVerification] =
    useState<EmailVerification | null>(null);

  /** The account exists whether or not its address could be mailed. */
  const signUp = async (
    registration: Registration,
    email: string,
  ): Promise<AccountOutcome> => {
    const outcome = await repository.signUp(registration);
    if (outcome.kind === "accepted") {
      const mailed = await client.requestEmailChange(email);
      setEmailVerification({
        username: registration.username,
        email,
        isSent: mailed.kind === "accepted",
        problem:
          mailed.kind === "accepted" ? null : problemOf(mailed, Date.now()),
      });
    }
    return outcome;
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
            completePasswordReset={client.completePasswordReset}
            onDone={leave}
          />
        ) : (
          <VerifyEmailCard
            token={link.token}
            verifyEmail={client.verifyEmail}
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
        initialNowMs={props.initialNowMs}
        repository={repository}
        previewControls={previewControls}
        requestEmailChange={client.requestEmailChange}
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
          logIn={repository.logIn}
          signUp={signUp}
          requestPasswordReset={client.requestPasswordReset}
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
