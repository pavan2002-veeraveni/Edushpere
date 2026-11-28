import dotenv from "dotenv";
import path from "path";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().default(process.env.KV_URL || "redis://127.0.0.1:6379"),
  API_BASE_URL: z
    .string()
    .default(process.env.VERCEL ? "/api/v1" : "http://localhost:4000/api/v1"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),

  JWT_ACCESS_SECRET: z.string().min(16).default("change_me_dev_access_secret_min_32_characters_long"),
  JWT_REFRESH_SECRET: z.string().min(16).default("change_me_dev_refresh_secret_min_32_characters_long"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => (v !== undefined ? v === "true" : Boolean(process.env.VERCEL))),
  CSRF_SECRET: z.string().min(16).default("change_me_dev_csrf_secret_min_32_characters"),

  STORAGE_SIGNING_SECRET: z.string().min(16).default("change_me_dev_storage_signing_secret_32_chars"),
  VIDEO_SIGNING_SECRET: z.string().min(16).default("change_me_dev_video_signing_secret_32_chars"),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).default("change_me_dev_payment_webhook_secret_32_chars"),

  ANALYTICS_SERVICE_URL: z.string().default("http://127.0.0.1:8000"),
  ANALYTICS_INTERNAL_TOKEN: z.string().min(8).default("change_me_internal_service_token_32_chars"),
  ANALYTICS_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),

  STORAGE_LOCAL_DIR: z
    .string()
    .default(process.env.VERCEL ? "/tmp/edusphere-storage/objects" : "./storage/objects"),
  SANDBOX_MAIL_DIR: z
    .string()
    .default(process.env.VERCEL ? "/tmp/edusphere-storage/sandbox-mail" : "./storage/sandbox-mail"),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10)
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid backend environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
