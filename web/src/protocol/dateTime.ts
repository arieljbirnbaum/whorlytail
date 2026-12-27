import { z } from "zod";

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

const instantText = z
  .string()
  .refine((text) => text.endsWith("Z") && !Number.isNaN(Date.parse(text)));
const localText = z
  .string()
  .refine(
    (text) => LOCAL_TIME.test(text) && !Number.isNaN(Date.parse(`${text}Z`)),
  );

const fixedDateTimeSchema = z.strictObject({
  fixed: z.strictObject({ instant: instantText, timeZone: z.string() }),
});
const wallDateTimeSchema = z.strictObject({
  wall: z.strictObject({ local: localText, timeZone: z.string() }),
});

/**
 * The exported schema for a date is empty because `Whorlytail.Wire.Time` parses
 * it by hand. This states the same grammar: exactly one of `fixed` or `wall`.
 */
export const dateTimeSchema = z.union([
  fixedDateTimeSchema,
  wallDateTimeSchema,
]);

export type FixedDateTime = z.infer<typeof fixedDateTimeSchema>["fixed"];
export type WallDateTime = z.infer<typeof wallDateTimeSchema>["wall"];
