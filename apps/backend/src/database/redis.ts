import Redis from "ioredis";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

let sharedRedis: Redis | null = null;
let redisErrorLogged = false;

export function isRedisConfigured(): boolean {
  if (!env.REDIS_URL) return false;
  if (
    process.env.VERCEL &&
    (env.REDIS_URL.includes("127.0.0.1") || env.REDIS_URL.includes("localhost"))
  ) {
    return false;
  }
  return true;
}

export function createRedisConnection(purpose = "shared"): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy: (times: number) => Math.min(times * 250, 5000)
  });

  client.on("error", (err) => {
    if (!redisErrorLogged) {
      redisErrorLogged = true;
      logger.warn("Redis connection error", {
        purpose,
        error: err.message
      });
    }
  });

  client.on("ready", () => {
    redisErrorLogged = false;
    logger.info("Redis connection ready", { purpose });
  });

  return client;
}

export function getRedis(): Redis {
  if (!sharedRedis) {
    sharedRedis = createRedisConnection("api");
  }
  return sharedRedis;
}

export async function checkRedisHealth(): Promise<boolean> {
  if (!isRedisConfigured()) {
    return false;
  }
  try {
    const client = getRedis();
    if (client.status === "wait") {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  if (sharedRedis) {
    await sharedRedis.quit().catch(() => sharedRedis?.disconnect());
    sharedRedis = null;
  }
}
