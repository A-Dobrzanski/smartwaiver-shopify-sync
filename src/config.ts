import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  APP_BASE_URL: z.string().url(),
  INTEGRATION_SECRET: z.string().min(20),

  SHOPIFY_STORE_DOMAIN: z.string().min(3),

  SHOPIFY_CLIENT_ID: z.string().min(10),
  SHOPIFY_CLIENT_SECRET: z.string().min(10),

  SHOPIFY_API_VERSION:
    z.string().default("2026-07"),

  SMARTWAIVER_API_KEY:
    z.string().min(10),

  SMARTWAIVER_TEMPLATE_ID:
    z.string().default("6192c4818026c"),

  SMARTWAIVER_PREFILL_EXPIRATION_SECONDS:
    z.coerce.number()
      .min(300)
      .max(2592000)
      .default(86400),

  SMARTWAIVER_GUARDIAN_RELATIONSHIP_GUID:
    z.string().optional().default(""),

  SMARTWAIVER_CUSTOM_WAIVER_FIELDS_JSON:
    z.string().default("{}"),

  SMARTWAIVER_CUSTOM_PARTICIPANT_FIELDS_JSON:
    z.string().default("{}"),

  DATABASE_URL:
    z.string().default("file:./dev.db")
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment variables.");
}

export const config = parsed.data;

export function jsonEnv(value: string): Record<string, string> {
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected JSON object.");
  }
  return parsed as Record<string, string>;
}
