import { isDev } from "@builder.io/qwik/build";
import type { RequestEventBase } from "@builder.io/qwik-city";
import {
  defaultHomePopup,
  emptyPopupSnapshot,
  isPopupScheduledNow,
  parseHomePopup,
  type HomePopupConfig,
  type PopupSnapshot,
} from "~/lib/popup";

// Vercel Blob keeps serving an overwritten public file from its CDN cache for
// up to a minute, so the panel never reads a file that gets overwritten: every
// save creates a new immutable revision, and `list` (always fresh) finds the
// latest one. The home page reads a separate published copy, where that delay
// is harmless. Local development uses its own folder so that trying the panel
// never changes the live popup.
const POPUP_ROOT = isDev ? "ruben-manassero/dev/" : "ruben-manassero/";
const PUBLISHED_PATH = POPUP_ROOT + "home-popup.json";
const REVISIONS_PREFIX = POPUP_ROOT + "home-popup-revisions/";
const REVISION_FILE = /^(\d{10})\.json$/;
const KEPT_REVISIONS = 20;

type PopupEvent = Pick<RequestEventBase, "env">;
type RevisionBlob = { revision: number; url: string };

export type SavePopupResult = "saved" | "conflict" | "publish_failed";

const tokenFrom = (event: PopupEvent): string | null =>
  event.env.get("BLOB_READ_WRITE_TOKEN")?.trim() || null;

const revisionPath = (revision: number): string =>
  REVISIONS_PREFIX + String(revision).padStart(10, "0") + ".json";

const revisionNumber = (value: unknown): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

const readJson = async (
  urlOrPathname: string,
  token: string,
): Promise<unknown> => {
  const { get } = await import("@vercel/blob");
  const blob = await get(urlOrPathname, { access: "public", token });
  return blob?.statusCode === 200 ? new Response(blob.stream).json() : null;
};

const listRevisions = async (token: string): Promise<RevisionBlob[]> => {
  const { list } = await import("@vercel/blob");
  const revisions: RevisionBlob[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: REVISIONS_PREFIX, cursor, token });
    for (const blob of page.blobs) {
      const match = REVISION_FILE.exec(
        blob.pathname.slice(REVISIONS_PREFIX.length),
      );
      if (match) revisions.push({ revision: Number(match[1]), url: blob.url });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return revisions.sort((left, right) => right.revision - left.revision);
};

const readPublished = async (
  token: string,
): Promise<{ config: HomePopupConfig | null; revision: number }> => {
  const input = asRecord(await readJson(PUBLISHED_PATH, token));
  return {
    config: parseHomePopup(input.published),
    revision: revisionNumber(input.publishedRevision),
  };
};

const loadLatest = async (
  token: string,
): Promise<{ revisions: RevisionBlob[]; snapshot: PopupSnapshot }> => {
  const revisions = await listRevisions(token);
  const [latest] = revisions;
  if (!latest) {
    // No revision saved yet: start from what the site currently shows.
    const { config, revision } = await readPublished(token);
    const published = config ?? defaultHomePopup();
    return {
      revisions,
      snapshot: {
        draft: published,
        published,
        revision,
        publishedRevision: revision,
      },
    };
  }

  const input = asRecord(await readJson(latest.url, token));
  const draft = parseHomePopup(input.draft);
  const published = parseHomePopup(input.published);
  if (!draft || !published) throw new Error("popup_revision_unreadable");
  return {
    revisions,
    snapshot: {
      draft,
      published,
      revision: latest.revision,
      publishedRevision: revisionNumber(input.publishedRevision),
    },
  };
};

export const loadPopupSnapshot = async (
  event: PopupEvent,
): Promise<PopupSnapshot> => {
  const token = tokenFrom(event);
  return token ? (await loadLatest(token)).snapshot : emptyPopupSnapshot();
};

export const savePopup = async (
  event: PopupEvent,
  input: {
    config: HomePopupConfig;
    revision: number;
    publish: boolean;
  },
): Promise<SavePopupResult> => {
  const token = tokenFrom(event);
  if (!token) throw new Error("popup_storage_not_configured");

  const { revisions, snapshot: current } = await loadLatest(token);
  if (current.revision !== input.revision) return "conflict";
  const revision = current.revision + 1;
  const next: PopupSnapshot = {
    draft: input.config,
    published: input.publish ? input.config : current.published,
    revision,
    publishedRevision: input.publish ? revision : current.publishedRevision,
  };

  const { del, head, put } = await import("@vercel/blob");
  const jsonOptions = {
    access: "public",
    addRandomSuffix: false,
    contentType: "application/json; charset=utf-8",
    token,
  } as const;
  try {
    await put(revisionPath(revision), JSON.stringify(next), {
      ...jsonOptions,
      allowOverwrite: false,
      cacheControlMaxAge: 31_536_000,
    });
  } catch (error) {
    // Revisions are never overwritten, so when two sessions save at once the
    // second one fails here instead of silently replacing the first.
    const taken = await head(revisionPath(revision), { token }).then(
      () => true,
      () => false,
    );
    if (taken) return "conflict";
    throw error;
  }

  const expired = revisions.slice(KEPT_REVISIONS - 1).map((blob) => blob.url);
  if (expired.length) {
    await del(expired, { token }).catch((error) =>
      console.error("popup_revision_cleanup_failed", error),
    );
  }
  if (!input.publish) return "saved";

  try {
    await put(
      PUBLISHED_PATH,
      JSON.stringify({ published: next.published, publishedRevision: revision }),
      { ...jsonOptions, allowOverwrite: true, cacheControlMaxAge: 60 },
    );
    return "saved";
  } catch (error) {
    console.error("popup_publish_failed", error);
    return "publish_failed";
  }
};

export const loadPublicPopup = async (
  event: PopupEvent,
): Promise<{ config: HomePopupConfig | null; revision: number }> => {
  const token = tokenFrom(event);
  if (!token) return { config: null, revision: 0 };
  try {
    const { config, revision } = await readPublished(token);
    return {
      config: config && isPopupScheduledNow(config) ? config : null,
      revision,
    };
  } catch (error) {
    console.error("popup_public_load_failed", error);
    return { config: null, revision: 0 };
  }
};
