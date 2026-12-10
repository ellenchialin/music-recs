import { z } from "zod";

// Same rule as server/utils/env.ts: environment variables are read only through a zod schema
const apiEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  // The job queues. The default is the Docker container (docker-compose.yml); a hosted Redis is
  // usually rediss://, with TLS
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).default("redis://localhost:6380"),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function parseApiEnv(source: Record<string, string | undefined> = process.env): ApiEnv {
  const result = apiEnvSchema.safeParse(source);
  if (!result.success) {
    // Names only, never values: the message may be logged and values may be secrets
    const fields = result.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment variables: ${fields}. See .env.example.`);
  }
  return result.data;
}
