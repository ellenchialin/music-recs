import { z } from "zod";

// One zod schema per response: it types the controller and becomes the OpenAPI schema
export const healthOkSchema = z.object({ status: z.literal("ok"), db: z.literal("up") });
export const healthDownSchema = z.object({ status: z.literal("error"), db: z.literal("down") });

export type HealthOk = z.infer<typeof healthOkSchema>;
export type HealthDown = z.infer<typeof healthDownSchema>;
