import "./app.css";
import { ClientApp } from "./app/app.ts";
import { type ClientConfig, clientConfigSchema } from "./protocol/index.ts";
import { createView } from "./view.ts";

const view = createView(document);
view.setNotice("Loading…", "info");

void loadConfig(`${import.meta.env.BASE_URL}config.json`)
  .then((config) => new ClientApp(config, view).start())
  .catch((error: unknown) => {
    console.error(error);
    view.setNotice("The client configuration could not be loaded.", "error");
  });

async function loadConfig(url: string): Promise<ClientConfig> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("config");
  const body: unknown = await response.json();
  return clientConfigSchema.parse(body);
}
