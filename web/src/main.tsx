import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import "../../design/src/tokens.css";
import { App } from "./App.tsx";
import "./index.css";
import { createMemoryRepository } from "./store/seed.ts";
import { createWorkspaceStore } from "./store/store.ts";

const rootNode = document.getElementById("root");
if (rootNode === null) {
  throw new Error("Missing #root");
}

const initialNowMs = Date.now();
const store = createWorkspaceStore(createMemoryRepository(initialNowMs));

createRoot(rootNode).render(
  <StrictMode>
    <Provider store={store}>
      <App initialNowMs={initialNowMs} />
    </Provider>
  </StrictMode>,
);
