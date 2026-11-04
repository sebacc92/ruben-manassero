import type { RequestHandler } from "@builder.io/qwik-city";
import {
  MAX_POPUP_IMAGE_BYTES,
  POPUP_IMAGE_TYPES,
  popupImageExtension,
} from "~/lib/popup";
import { getAdminSession } from "~/lib/server/admin-auth";
import { popupAssetUrl, popupBucketFrom } from "~/lib/server/popup.server";

const POPUP_UPLOAD_PREFIX = "ruben-manassero-popup/";

export const onPost: RequestHandler = async (event) => {
  event.headers.set("Cache-Control", "private, no-store");
  if (event.request.headers.get("origin") !== event.url.origin) {
    event.json(403, { error: "Solicitud no permitida." });
    return;
  }
  const auth = await getAdminSession(event);
  if (!auth.session) {
    event.json(401, { error: "No autorizado." });
    return;
  }
  const bucket = popupBucketFrom(event);
  if (!bucket) {
    event.json(503, {
      error: "La carga de imágenes todavía no está configurada.",
    });
    return;
  }

  try {
    const contentLength = Number(event.request.headers.get("content-length"));
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_POPUP_IMAGE_BYTES + 64_000
    ) {
      event.json(413, { error: "La imagen supera el tamaño permitido." });
      return;
    }

    const form = await event.request.formData();
    const file = form.get("image");
    const extension =
      file instanceof File ? popupImageExtension(file.type) : null;
    if (
      !(file instanceof File) ||
      !extension ||
      !POPUP_IMAGE_TYPES.includes(
        file.type as (typeof POPUP_IMAGE_TYPES)[number],
      ) ||
      file.size <= 0 ||
      file.size > MAX_POPUP_IMAGE_BYTES
    ) {
      event.json(400, {
        error: "Elegí una imagen JPG, PNG, WebP o AVIF de hasta 8 MB.",
      });
      return;
    }

    const key = POPUP_UPLOAD_PREFIX + crypto.randomUUID() + "." + extension;
    await bucket.put(key, file.stream(), {
      httpMetadata: {
        contentType: file.type,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
    event.json(200, { pathname: key, url: popupAssetUrl(key) });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "popup_image_upload_failed",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    event.json(400, {
      error:
        "No pudimos subir la imagen. Revisá el archivo e intentá nuevamente.",
    });
  }
};
