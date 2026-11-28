import fs from "fs/promises";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { env } from "../../config/env.js";
import { createSignedToken, sha256Hex, verifySignedToken } from "../../utils/crypto.js";

function resolveStorageRoot(): string {
  return path.isAbsolute(env.STORAGE_LOCAL_DIR)
    ? env.STORAGE_LOCAL_DIR
    : path.resolve(process.cwd(), env.STORAGE_LOCAL_DIR);
}

export async function savePrivateObject(params: {
  folder: "submissions" | "attachments" | "videos";
  originalName: string;
  buffer: Buffer;
}): Promise<{ storageKey: string; checksumSha256: string; sizeBytes: number }> {
  const root = resolveStorageRoot();
  const safeBase = path.basename(params.originalName).replace(/[^A-Za-z0-9._-]/g, "_");
  const storageKey = `${params.folder}/${uuidv4()}_${safeBase}`;
  const fullPath = path.join(root, storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.buffer);

  return {
    storageKey,
    checksumSha256: sha256Hex(params.buffer),
    sizeBytes: params.buffer.byteLength
  };
}

export async function readPrivateObject(storageKey: string): Promise<{ buffer: Buffer; fullPath: string }> {
  const root = path.resolve(resolveStorageRoot());
  const normalized = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, "");
  const fullPath = path.resolve(root, normalized);
  if (!fullPath.startsWith(root)) {
    throw new Error("Invalid storage key path traversal attempt");
  }
  const buffer = await fs.readFile(fullPath);
  return { buffer, fullPath };
}

export function createSignedFileUrl(storageKey: string, userId: string, ttlSeconds = 900): string {
  const token = createSignedToken(
    {
      sub: userId,
      resource: storageKey,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds
    },
    env.STORAGE_SIGNING_SECRET
  );
  return `${env.API_BASE_URL}/integrations/files/download?token=${encodeURIComponent(token)}`;
}

export function verifySignedFileToken(token: string) {
  return verifySignedToken(token, env.STORAGE_SIGNING_SECRET);
}

export function createSignedVideoToken(lessonId: string, userId: string, ttlSeconds = 1800): string {
  return createSignedToken(
    {
      sub: userId,
      resource: `video:${lessonId}`,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds
    },
    env.VIDEO_SIGNING_SECRET
  );
}

export function verifySignedVideoToken(token: string) {
  return verifySignedToken(token, env.VIDEO_SIGNING_SECRET);
}
