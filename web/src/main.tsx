import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import "../../design/src/tokens.css";
import { deploymentOf } from "./deployment.ts";
import { initializeTheme } from "./preferences/theme.ts";
import "./index.css";
import { createProtocolClient } from "./protocol/client.ts";
import { createHttpConnection } from "./protocol/transport.ts";
import { Root } from "./Root.tsx";
import { createIndexedDbReplicaStore } from "./replica/indexedDbReplicaStore.ts";
import {
  accountLinkOf,
  hasAccountLinkParameters,
  linkSearch,
} from "./session/accountLink.ts";
import { createAccountService } from "./session/accountService.ts";
import "./session/ui/session.css";
import { workspaceHydrated } from "./store/hydration.ts";
import { createWorkspaceStore } from "./store/store.ts";
import { syncChanged } from "./store/syncSlice.ts";
import "./sync/ui/sync.css";
import { createBrowserEnvironment } from "./sync/syncEnvironment.ts";
import { createWorkspaceRepository } from "./sync/workspaceRepository.ts";

initializeTheme();

const rootNode = document.getElementById("root");
if (rootNode === null) {
  throw new Error("Missing #root");
}

// A build-time constant. Testing it before the import is what keeps preview.tsx out of other builds.
const simulatedServerBundled = __SIMULATED_SERVER__;

const initialNowMs = Date.now();
const deployment = deploymentOf(
  import.meta.env.BASE_URL,
  window.location.search,
  simulatedServerBundled,
);
const preview =
  simulatedServerBundled && deployment.server === "simulated"
    ? (await import("./preview/preview.tsx")).createPreview(deployment.name)
    : null;

/** A one-time token has no place in the address bar or the history. */
const { pathname, search, hash } = window.location;
const accountLink = accountLinkOf(search);
if (hasAccountLinkParameters(search)) {
  window.history.replaceState(
    window.history.state,
    "",
    pathname + linkSearch(search, null) + hash,
  );
}

const { transport, serverName } =
  preview?.connection ??
  createHttpConnection(
    `${import.meta.env.BASE_URL}config.json`,
    window.location.hostname,
    () => Date.now(),
  );
const client = createProtocolClient(transport);
const store = createWorkspaceStore();
const repository = createWorkspaceRepository({
  client,
  serverName,
  store: createIndexedDbReplicaStore(deployment.name),
  environment: createBrowserEnvironment(deployment.name),
  publishWorkspace: (workspace) => {
    store.dispatch(workspaceHydrated(workspace));
  },
  publishSync: (sync) => {
    store.dispatch(syncChanged(sync));
  },
});
await repository.start();

createRoot(rootNode).render(
  <StrictMode>
    <Provider store={store}>
      <Root
        deployment={deployment.name}
        initialNowMs={initialNowMs}
        initialLink={accountLink}
        accounts={createAccountService({
          client,
          repository,
          now: () => Date.now(),
        })}
        repository={repository}
        previewControls={preview?.controls(repository) ?? null}
      />
    </Provider>
  </StrictMode>,
);
