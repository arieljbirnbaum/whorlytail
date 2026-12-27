import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import "../../design/src/tokens.css";
import { App } from "./App.tsx";
import { deploymentOf } from "./deployment.ts";
import "./index.css";
import { createProtocolClient } from "./protocol/client.ts";
import { createHttpTransport } from "./protocol/transport.ts";
import { createIndexedDbReplicaStore } from "./replica/indexedDbReplicaStore.ts";
import { workspaceHydrated } from "./store/hydration.ts";
import { createWorkspaceStore } from "./store/store.ts";
import { syncChanged } from "./store/syncSlice.ts";
import { createBrowserEnvironment } from "./sync/syncEnvironment.ts";
import { createWorkspaceRepository } from "./sync/workspaceRepository.ts";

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

const store = createWorkspaceStore();
const repository = createWorkspaceRepository({
  client: createProtocolClient(
    preview?.transport ??
      createHttpTransport(`${import.meta.env.BASE_URL}config.json`, () =>
        Date.now(),
      ),
  ),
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
      <App
        initialNowMs={initialNowMs}
        repository={repository}
        previewControls={preview?.controls(repository) ?? null}
      />
    </Provider>
  </StrictMode>,
);
