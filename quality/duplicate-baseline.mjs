import { z } from "zod";

export const duplicateBaseline = z.object({
  version: z.literal(1),
  fingerprints: z.record(z.string().regex(/^[a-f0-9]{16}$/u), z.number().int().positive()),
});
