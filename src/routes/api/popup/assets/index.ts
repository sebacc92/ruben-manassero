import type { RequestHandler } from "@builder.io/qwik-city";
import { popupBucketFrom } from "~/lib/server/popup.server";

const POPUP_ASSET_PATTERN =
  /^ruben-manassero-popup\/[A-Za-z0-9._-]+\.(jpg|png|webp|avif)$/;

export const onGet: RequestHandler = async (event) => {
  const key = event.url.searchParams.get("key")?.trim() ?? "";
  if (!POPUP_ASSET_PATTERN.test(key)) {
    event.status(404);
    return;
  }

  const bucket = popupBucketFrom(event);
  if (!bucket) {
    event.status(404);
    return;
  }
  const object = await bucket.get(key);
  if (!object || !("body" in object) || !object.body) {
    event.status(404);
    return;
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("ETag", object.httpEtag);
  event.send(new Response(object.body, { headers }));
};
