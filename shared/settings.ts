import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const AFTER_MINUTES = [5, 15, 30, 60, 120] as const;
export const REPEAT_MINUTES = [15, 30, 60, 120] as const;

export const alertSettings = defineSettings({
  id: "alerts",
  scope: "host",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(false),
    afterMinutes: z.number().int().min(1).max(1440).default(30),
    repeatMinutes: z.number().int().min(5).max(1440).default(60),
  }),
});
