import type { RequestEventBase } from "@builder.io/qwik-city";
import {
  defaultHomePopup,
  isPopupScheduledNow,
  parseHomePopup,
  type HomePopupConfig,
  type PopupSnapshot,
} from "~/lib/popup";

const POPUP_BLOB_PATH = "ruben-manassero/home-popup.json";
type PopupEvent = Pick<RequestEventBase, "env">;

const tokenFrom = (event: PopupEvent): string | null =>
  event.env.get("BLOB_READ_WRITE_TOKEN")?.trim() || null;

const emptySnapshot = (): PopupSnapshot => ({
  draft: defaultHomePopup(),
  published: defaultHomePopup(),
  revision: 0,
  publishedRevision: 0,
});

const storedSnapshot = (value: unknown): PopupSnapshot => {
  if (!value || typeof value !== "object") return emptySnapshot();
  const input = value as Record<string, unknown>;
  return {
    draft: parseHomePopup(input.draft) ?? defaultHomePopup(),
    published: parseHomePopup(input.published) ?? defaultHomePopup(),
    revision:
      typeof input.revision === "number" && Number.isSafeInteger(input.revision)
        ? Math.max(0, input.revision)
        : 0,
    publishedRevision:
      typeof input.publishedRevision === "number" &&
      Number.isSafeInteger(input.publishedRevision)
        ? Math.max(0, input.publishedRevision)
        : 0,
  };
};

export const loadPopupSnapshot = async (
  event: PopupEvent,
): Promise<PopupSnapshot> => {
  const token = tokenFrom(event);
  if (!token) return emptySnapshot();

  try {
    const { get } = await import("@vercel/blob");
    const blob = await get(POPUP_BLOB_PATH, {
      access: "public",
      token,
      useCache: false,
    });
    if (!blob || blob.statusCode !== 200) return emptySnapshot();
    return storedSnapshot(await new Response(blob.stream).json());
  } catch {
    return emptySnapshot();
  }
};

export const savePopup = async (
  event: PopupEvent,
  input: {
    config: HomePopupConfig;
    revision: number;
    publish: boolean;
  },
): Promise<boolean> => {
  const token = tokenFrom(event);
  const config = parseHomePopup(input.config);
  if (!token || !config || !Number.isSafeInteger(input.revision)) {
    throw new Error("popup_storage_not_configured");
  }

  const current = await loadPopupSnapshot(event);
  if (current.revision !== input.revision) return false;
  const revision = current.revision + 1;
  const next: PopupSnapshot = {
    draft: config,
    published: input.publish ? config : current.published,
    revision,
    publishedRevision: input.publish ? revision : current.publishedRevision,
  };

  const { put } = await import("@vercel/blob");
  await put(POPUP_BLOB_PATH, JSON.stringify(next), {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0,
    contentType: "application/json; charset=utf-8",
    token,
  });
  return true;
};

export const loadPublicPopup = async (
  event: PopupEvent,
): Promise<{ config: HomePopupConfig | null; revision: number }> => {
  const snapshot = await loadPopupSnapshot(event);
  return {
    config: isPopupScheduledNow(snapshot.published)
      ? snapshot.published
      : null,
    revision: snapshot.publishedRevision,
  };
};
