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

/** Carpeta del sitio dentro del bucket; no se sirve al público. */
export const POPUP_ROOT = isDev ? "ruben-manassero/dev/" : "ruben-manassero/";
const PUBLISHED_PATH = POPUP_ROOT + "home-popup.json";
const REVISIONS_PREFIX = POPUP_ROOT + "home-popup-revisions/";
const REVISION_FILE = /^(\d{10})\.json$/;
const KEPT_REVISIONS = 20;

type PopupEvent = Pick<RequestEventBase, "env">;
type RevisionObject = { revision: number; key: string };

export type SavePopupResult = "saved" | "conflict" | "publish_failed";

export const logError = (message: string, error: unknown): void => {
  console.error(
    JSON.stringify({
      message,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
};

export const popupBucketFrom = (event: PopupEvent): R2Bucket | null => {
  const bucket: unknown = event.env.get("POPUP_BUCKET");
  return bucket && typeof bucket === "object" && "get" in bucket
    ? (bucket as R2Bucket)
    : null;
};

export const popupAssetUrl = (key: string): string =>
  "/api/popup/assets/?key=" + encodeURIComponent(key);

const revisionPath = (revision: number): string =>
  REVISIONS_PREFIX + String(revision).padStart(10, "0") + ".json";

const revisionNumber = (value: unknown): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

export const readJson = async (
  bucket: R2Bucket,
  key: string,
): Promise<unknown> => {
  const object = await bucket.get(key);
  if (!object || !("body" in object) || !object.body) return null;
  return new Response(object.body).json();
};

const listRevisions = async (
  bucket: R2Bucket,
): Promise<RevisionObject[]> => {
  const revisions: RevisionObject[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: REVISIONS_PREFIX, cursor });
    for (const object of page.objects) {
      const match = REVISION_FILE.exec(
        object.key.slice(REVISIONS_PREFIX.length),
      );
      if (match) {
        revisions.push({ revision: Number(match[1]), key: object.key });
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return revisions.sort((left, right) => right.revision - left.revision);
};

const readPublished = async (
  bucket: R2Bucket,
): Promise<{ config: HomePopupConfig | null; revision: number }> => {
  const input = asRecord(await readJson(bucket, PUBLISHED_PATH));
  return {
    config: parseHomePopup(input.published),
    revision: revisionNumber(input.publishedRevision),
  };
};

const loadLatest = async (
  bucket: R2Bucket,
): Promise<{ revisions: RevisionObject[]; snapshot: PopupSnapshot }> => {
  const revisions = await listRevisions(bucket);
  const [latest] = revisions;
  if (!latest) {
    const { config, revision } = await readPublished(bucket);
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

  const input = asRecord(await readJson(bucket, latest.key));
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
  const bucket = popupBucketFrom(event);
  return bucket ? (await loadLatest(bucket)).snapshot : emptyPopupSnapshot();
};

export const savePopup = async (
  event: PopupEvent,
  input: {
    config: HomePopupConfig;
    revision: number;
    publish: boolean;
  },
): Promise<SavePopupResult> => {
  const bucket = popupBucketFrom(event);
  if (!bucket) throw new Error("popup_storage_not_configured");

  const { revisions, snapshot: current } = await loadLatest(bucket);
  if (current.revision !== input.revision) return "conflict";
  const revision = current.revision + 1;
  const next: PopupSnapshot = {
    draft: input.config,
    published: input.publish ? input.config : current.published,
    revision,
    publishedRevision: input.publish ? revision : current.publishedRevision,
  };

  const jsonMetadata = {
    contentType: "application/json; charset=utf-8",
    cacheControl: "public, max-age=31536000, immutable",
  };
  const revisionObject = await bucket.put(
    revisionPath(revision),
    JSON.stringify(next),
    {
      onlyIf: new Headers({ "If-None-Match": "*" }),
      httpMetadata: jsonMetadata,
    },
  );
  if (!revisionObject) return "conflict";

  const expired = revisions
    .slice(KEPT_REVISIONS - 1)
    .map((object) => object.key);
  if (expired.length) {
    await bucket.delete(expired).catch((error) =>
      logError("popup_revision_cleanup_failed", error),
    );
  }
  if (!input.publish) return "saved";

  try {
    await bucket.put(
      PUBLISHED_PATH,
      JSON.stringify({ published: next.published, publishedRevision: revision }),
      {
        httpMetadata: {
          ...jsonMetadata,
          cacheControl: "public, max-age=60, s-maxage=60",
        },
      },
    );
    return "saved";
  } catch (error) {
    logError("popup_publish_failed", error);
    return "publish_failed";
  }
};

export const loadPublicPopup = async (
  event: PopupEvent,
): Promise<{ config: HomePopupConfig | null; revision: number }> => {
  const bucket = popupBucketFrom(event);
  if (!bucket) return { config: null, revision: 0 };
  try {
    const { config, revision } = await readPublished(bucket);
    return {
      config: config && isPopupScheduledNow(config) ? config : null,
      revision,
    };
  } catch (error) {
    logError("popup_public_load_failed", error);
    return { config: null, revision: 0 };
  }
};
