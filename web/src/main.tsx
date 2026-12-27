import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import "../../design/src/tokens.css";
import { App } from "./App.tsx";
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

const initialNowMs = Date.now();
// Pull request previews share one origin, so each build owns its names.
const deploymentName = `whorlytail:${import.meta.env.BASE_URL}`;
const preview = __SIMULATED_SERVER__
  ? (await import("./preview/preview.tsx")).createPreview(deploymentName)
  : null;

const store = createWorkspaceStore();
const repository = createWorkspaceRepository({
  client: createProtocolClient(
    preview?.transport ??
      createHttpTransport(`${import.meta.env.BASE_URL}config.json`, () =>
        Date.now(),
      ),
  ),
  store: createIndexedDbReplicaStore(deploymentName),
  environment: createBrowserEnvironment(deploymentName),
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
