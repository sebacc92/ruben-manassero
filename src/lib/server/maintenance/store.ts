import type { RequestEventBase } from "@builder.io/qwik-city";
import {
  DEFAULT_CONFIG,
  DEFAULT_CONTENT,
  type MaintenanceConfig,
  type MaintenanceContent,
} from "~/lib/maintenance";
import {
  logError,
  POPUP_ROOT,
  popupBucketFrom,
  readJson,
} from "~/lib/server/popup.server";

type RequestEnv = Pick<RequestEventBase, "env">;

// Dos objetos: guardar los textos nunca reescribe el estado, ni al revés.
const STATUS_PATH = POPUP_ROOT + "maintenance-status.json";
const CONTENT_PATH = POPUP_ROOT + "maintenance-content.json";
const CACHE_TTL_MS = 30_000;
const FAILURE_TTL_MS = 5_000;
const READ_TIMEOUT_MS = 2_000;

/** Lee de R2, sin caché. Lanza si la lectura falla. */
export async function readMaintenanceConfig(
  requestEnv: RequestEnv,
): Promise<MaintenanceConfig> {
  const bucket = popupBucketFrom(requestEnv);
  if (!bucket) return DEFAULT_CONFIG;
  const [status, content] = await Promise.all([
    readJson(bucket, STATUS_PATH) as Promise<{ enabled?: unknown } | null>,
    readJson(bucket, CONTENT_PATH) as Promise<MaintenanceContent | null>,
  ]);
  return {
    ...DEFAULT_CONTENT,
    ...content,
    enabled: status?.enabled === true,
  };
}

let cached: { config: MaintenanceConfig; expiresAt: number } | null = null;

async function save(
  requestEnv: RequestEnv,
  path: string,
  value: MaintenanceContent | { enabled: boolean },
): Promise<void> {
  const bucket = popupBucketFrom(requestEnv);
  if (!bucket) throw new Error("maintenance_storage_not_configured");
  await bucket.put(path, JSON.stringify(value), {
    httpMetadata: {
      contentType: "application/json; charset=utf-8",
      cacheControl: "private, no-store",
    },
  });
  // Sólo vale para esta instancia del Worker; las demás esperan a que venza la suya.
  cached = null;
}

export const saveMaintenanceContent = (
  requestEnv: RequestEnv,
  content: MaintenanceContent,
) => save(requestEnv, CONTENT_PATH, content);

export const setMaintenanceEnabled = (
  requestEnv: RequestEnv,
  enabled: boolean,
) => save(requestEnv, STATUS_PATH, { enabled });

async function readWithTimeout(
  requestEnv: RequestEnv,
): Promise<MaintenanceConfig> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      readMaintenanceConfig(requestEnv),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("R2 no respondió a tiempo")),
          READ_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Para cada visita: caché corta y, si R2 falla, el sitio sigue abierto. */
export async function getCachedMaintenanceConfig(
  requestEnv: RequestEnv,
  now: number = Date.now(),
): Promise<MaintenanceConfig> {
  if (cached && cached.expiresAt > now) return cached.config;
  try {
    const config = await readWithTimeout(requestEnv);
    cached = { config, expiresAt: now + CACHE_TTL_MS };
    return config;
  } catch (error) {
    // El sitio sigue abierto.
    logError("maintenance_load_failed", error);
    cached = { config: DEFAULT_CONFIG, expiresAt: now + FAILURE_TTL_MS };
    return DEFAULT_CONFIG;
  }
}
