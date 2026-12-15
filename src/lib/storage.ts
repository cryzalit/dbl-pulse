import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Storage } from "@google-cloud/storage";
import { readBundledBaseline } from "./baseline-store";

function getLocalBaseDir(): string {
  if (process.env.NODE_ENV === "production") {
    return path.join(os.tmpdir(), "dbl-pulse-data");
  }
  return path.join(process.cwd(), "data");
}

function getBucket() {
  const bucketName = process.env.GCS_BUCKET?.trim();
  if (!bucketName) return null;
  const storage = new Storage();
  return storage.bucket(bucketName);
}

export function getStorageMode(): "gcs" | "local" {
  return process.env.GCS_BUCKET?.trim() ? "gcs" : "local";
}

export async function readJsonState<T>(relPath: string): Promise<T | null> {
  const full = path.join(getLocalBaseDir(), relPath);
  const bucket = getBucket();

  if (bucket) {
    try {
      const file = bucket.file(relPath);
      const [exists] = await file.exists();
      if (exists) {
        const [buf] = await file.download();
        const parsed = JSON.parse(buf.toString("utf-8")) as T;
        await fs.mkdir(path.dirname(full), { recursive: true }).catch(() => {});
        await fs.writeFile(full, buf).catch(() => {});
        return parsed;
      }
    } catch (err) {
      console.warn(`[storage] GCS read fallback to local for ${relPath}:`, err instanceof Error ? err.message : err);
    }
  }

  try {
    const txt = await fs.readFile(full, "utf-8");
    return JSON.parse(txt) as T;
  } catch {
    return readBundledBaseline<T>(relPath);
  }
}

export async function writeJsonState(relPath: string, data: unknown): Promise<void> {
  const content = JSON.stringify(data, null, 2);
  const full = path.join(getLocalBaseDir(), relPath);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf-8");

  const bucket = getBucket();
  if (bucket) {
    try {
      await bucket.file(relPath).save(Buffer.from(content, "utf-8"), {
        contentType: "application/json; charset=utf-8",
      });
    } catch (err) {
      console.warn(`[storage] GCS write fallback (saved locally) for ${relPath}:`, err instanceof Error ? err.message : err);
    }
  }
}
