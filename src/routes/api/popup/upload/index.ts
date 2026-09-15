import type { RequestHandler } from "@builder.io/qwik-city";
import type { HandleUploadBody } from "@vercel/blob/client";
import { getAdminSession } from "~/lib/server/admin-auth";
import { MAX_POPUP_IMAGE_BYTES, POPUP_IMAGE_TYPES } from "~/lib/popup";

const POPUP_UPLOAD_PATTERN =
  /^ruben-manassero-popup\/[a-f0-9-]{36}\.(jpg|png|webp|avif)$/;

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
  const token = event.env.get("BLOB_READ_WRITE_TOKEN");
  if (!token) {
    event.json(503, {
      error: "La carga de imágenes todavía no está configurada.",
    });
    return;
  }

  try {
    const raw = await event.request.text();
    if (raw.length > 8_000) {
      event.json(413, { error: "Solicitud demasiado extensa." });
      return;
    }
    const body = JSON.parse(raw) as HandleUploadBody;
    if (body.type !== "blob.generate-client-token") {
      event.json(400, { error: "Solicitud no válida." });
      return;
    }
    const { handleUpload } = await import("@vercel/blob/client");
    const result = await handleUpload({
      body,
      request: event.request,
      token,
      onBeforeGenerateToken: async (pathname) => {
        if (!POPUP_UPLOAD_PATTERN.test(pathname)) {
          throw new Error("invalid_upload_path");
        }
        return {
          allowedContentTypes: [...POPUP_IMAGE_TYPES],
          maximumSizeInBytes: MAX_POPUP_IMAGE_BYTES,
          validUntil: Date.now() + 15 * 60_000,
          addRandomSuffix: true,
          allowOverwrite: false,
          cacheControlMaxAge: 31_536_000,
        };
      },
    });
    event.json(200, result);
    return;
  } catch {
    event.json(400, {
      error: "No pudimos autorizar la carga de la imagen.",
    });
    return;
  }
};
