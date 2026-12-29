import { z } from "zod";

export const visibilitySchema = z.enum(["show", "dim", "hide"]);
export type PlanVisibility = z.infer<typeof visibilitySchema>;
