import { z } from "zod";

export const clientConfigSchema = z.strictObject({
  apiOrigin: z.string(),
  serverName: z.string().min(1),
});

export type ClientConfig = z.infer<typeof clientConfigSchema>;

export function endpoint(apiOrigin: string, path: "/rpc" | "/query"): string {
  if (apiOrigin.length === 0) return path;
  const base = apiOrigin.endsWith("/") ? apiOrigin.slice(0, -1) : apiOrigin;
  return base + path;
}
