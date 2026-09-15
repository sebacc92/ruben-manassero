import { $, component$, useSignal, useTask$ } from "@builder.io/qwik";
import {
  Form,
  routeAction$,
  routeLoader$,
  type DocumentHead,
} from "@builder.io/qwik-city";
import {
  MAX_POPUP_IMAGE_BYTES,
  parseHomePopup,
  popupImageExtension,
  type HomePopupConfig,
} from "~/lib/popup";
import { getAdminSession } from "~/lib/server/admin-auth";
import { loadPopupSnapshot, savePopup } from "~/lib/server/popup.server";

const argentinaDate = (value: unknown): string => {
  if (typeof value !== "string" || !value) return "";
  const parsed = new Date(value + ":00-03:00");
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : "";
};

const toArgentinaInput = (value: string): string =>
  value
    ? new Date(Date.parse(value) - 3 * 60 * 60_000).toISOString().slice(0, 16)
    : "";

const parseRevision = (value: unknown): number | null => {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^\d+$/.test(value))
  )
    return null;
  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : null;
};

export const usePopup = routeLoader$(async (event) => {
  event.cacheControl("private");
  const snapshot = await loadPopupSnapshot(event);
  return {
    ...snapshot,
    storageConfigured: Boolean(event.env.get("BLOB_READ_WRITE_TOKEN")),
  };
});

export const useSavePopup = routeAction$(
  async (input: Record<string, unknown>, event) => {
    const auth = await getAdminSession(event);
    if (!auth.session) {
      return event.fail(401, { ok: false, message: "Tu sesión expiró." });
    }
    const revision = parseRevision(input.revision);
    const config = parseHomePopup({
      ...input,
      enabled: input.enabled === "yes",
      startsAt: argentinaDate(input.startsAt),
      endsAt: argentinaDate(input.endsAt),
    });
    const intent = String(input.intent);

    if (
      !config ||
      revision === null ||
      !["draft", "publish"].includes(intent)
    ) {
      return event.fail(400, {
        ok: false,
        message:
          "Revisá el título, la imagen y los enlaces. Si usás fechas, la fecha final debe ser posterior a la inicial.",
      });
    }
    if (!event.env.get("BLOB_READ_WRITE_TOKEN")) {
      return event.fail(503, {
        ok: false,
        message:
          "Falta configurar BLOB_READ_WRITE_TOKEN para guardar el popup.",
      });
    }

    try {
      const saved = await savePopup(event, {
        config,
        revision,
        publish: intent === "publish",
      });
      if (!saved) {
        return event.fail(409, {
          ok: false,
          message:
            "Otra sesión modificó el popup. Recargá la página antes de guardar.",
        });
      }
      return {
        ok: true,
        message:
          intent === "publish"
            ? "Popup publicado correctamente."
            : "Borrador guardado. La versión pública no cambió.",
      };
    } catch {
      return event.fail(503, {
        ok: false,
        message: "No pudimos guardar el popup. Intentá nuevamente.",
      });
    }
  },
);

const PopupPreview = component$<{ config: HomePopupConfig }>(({ config }) => (
  <article class="popup-preview">
    {config.imageUrl && (
      <img
        src={config.imageUrl}
        alt={config.imageAlt}
        width={640}
        height={400}
      />
    )}
    <div>
      <p class="admin-eyebrow">Dr. Rubén Manassero</p>
      <h3>{config.title}</h3>
      <p class="popup-preview__body">{config.body}</p>
      {config.buttonLabel && (
        <span class="admin-button admin-button--primary">
          {config.buttonLabel}
        </span>
      )}
    </div>
  </article>
));

export default component$(() => {
  const data = usePopup();
  const action = useSavePopup();
  const preview = useSignal(false);
  const imageUrl = useSignal(data.value.draft.imageUrl);
  const uploadError = useSignal("");
  const uploading = useSignal(false);
  const progress = useSignal(0);

  useTask$(({ track }) => {
    const saved = track(() => action.value?.ok);
    if (saved && typeof window !== "undefined") window.location.reload();
  });

  const uploadImage = $(async (_event: SubmitEvent, form: HTMLFormElement) => {
    if (uploading.value || !data.value.storageConfigured) return;
    uploadError.value = "";
    const file = new FormData(form).get("image");
    const extension =
      file instanceof File ? popupImageExtension(file.type) : null;
    if (
      !(file instanceof File) ||
      !extension ||
      file.size <= 0 ||
      file.size > MAX_POPUP_IMAGE_BYTES
    ) {
      uploadError.value =
        "Elegí una imagen JPG, PNG, WebP o AVIF de hasta 8 MB.";
      return;
    }

    uploading.value = true;
    progress.value = 0;
    try {
      const { upload } = await import("@vercel/blob/client");
      const result = await upload(
        "ruben-manassero-popup/" + crypto.randomUUID() + "." + extension,
        file,
        {
          access: "public",
          handleUploadUrl: "/api/popup/upload/",
          contentType: file.type,
          onUploadProgress: ({ percentage }) => {
            progress.value = Math.round(percentage);
          },
        },
      );
      imageUrl.value = result.url;
      form.reset();
    } catch {
      uploadError.value =
        "No pudimos subir la imagen. Revisá la conexión e intentá nuevamente.";
    } finally {
      uploading.value = false;
    }
  });

  const config = data.value.draft;
  return (
    <div class="admin-page">
      <header class="admin-page-heading">
        <div>
          <p class="admin-eyebrow">Contenido destacado</p>
          <h1>Popup de inicio</h1>
          <p class="admin-muted">
            Prepará un anuncio y publicalo cuando quieras mostrarlo en la página
            principal.
          </p>
        </div>
        <span
          class={
            "admin-status" +
            (data.value.published.enabled ? " admin-status--active" : "")
          }
        >
          {data.value.published.enabled ? "Publicado" : "Desactivado"}
        </span>
      </header>

      {action.value?.message && (
        <p
          class={
            "admin-alert " +
            (action.value.ok ? "admin-alert--success" : "admin-alert--danger")
          }
          role="status"
        >
          {action.value.message}
        </p>
      )}

      {!data.value.storageConfigured && (
        <p class="admin-alert admin-alert--warning" role="status">
          El panel está listo, pero falta BLOB_READ_WRITE_TOKEN. Configuralo en
          Vercel para guardar cambios e imágenes.
        </p>
      )}

      <section class="admin-card">
        <div class="admin-card__header">
          <div>
            <h2>Imagen del anuncio</h2>
            <p class="admin-muted">
              Podés subir una imagen propia o pegar una URL HTTPS.
            </p>
          </div>
        </div>
        <div class="admin-card__body">
          {uploadError.value && (
            <p class="admin-alert admin-alert--danger" role="alert">
              {uploadError.value}
            </p>
          )}
          <form
            class="admin-upload"
            preventdefault:submit
            onSubmit$={uploadImage}
          >
            <label>
              <span>Archivo</span>
              <input
                name="image"
                type="file"
                accept="image/avif,image/jpeg,image/png,image/webp"
                disabled={uploading.value || !data.value.storageConfigured}
              />
              <small>JPG, PNG, WebP o AVIF; hasta 8 MB.</small>
            </label>
            <button
              type="submit"
              class="admin-button admin-button--secondary"
              disabled={uploading.value || !data.value.storageConfigured}
            >
              {uploading.value
                ? "Subiendo " + progress.value + "%…"
                : "Subir imagen"}
            </button>
          </form>
          {imageUrl.value && (
            <img
              class="admin-image-preview"
              src={imageUrl.value}
              alt=""
              width={320}
              height={200}
            />
          )}
        </div>
      </section>

      <section class="admin-card">
        <div class="admin-card__header">
          <div>
            <h2>Contenido y publicación</h2>
            <p class="admin-muted">
              Guardá un borrador para revisarlo o publicalo de inmediato.
            </p>
          </div>
        </div>
        <div class="admin-card__body">
          <Form
            action={action}
            class="admin-form-grid"
            key={"popup-" + data.value.revision}
          >
            <input type="hidden" name="revision" value={data.value.revision} />
            <label>
              <span>Visibilidad</span>
              <select name="enabled" value={config.enabled ? "yes" : "no"}>
                <option value="no" selected={!config.enabled}>
                  Desactivado
                </option>
                <option value="yes" selected={config.enabled}>
                  Mostrar en el inicio
                </option>
              </select>
            </label>
            <label>
              <span>Título</span>
              <input
                name="title"
                value={config.title}
                maxLength={120}
                required
              />
            </label>
            <label class="admin-field--full">
              <span>Mensaje</span>
              <textarea
                name="body"
                value={config.body}
                rows={5}
                maxLength={1200}
              />
            </label>
            <label class="admin-field--full">
              <span>URL de imagen</span>
              <input
                name="imageUrl"
                value={imageUrl.value}
                maxLength={2048}
                placeholder="https://… o /hero-bg.webp"
                onInput$={(_event, element) => {
                  imageUrl.value = element.value;
                }}
              />
            </label>
            <label class="admin-field--full">
              <span>Descripción de la imagen</span>
              <input
                name="imageAlt"
                value={config.imageAlt}
                maxLength={240}
                required={Boolean(imageUrl.value)}
              />
            </label>
            <label>
              <span>Texto del botón</span>
              <input
                name="buttonLabel"
                value={config.buttonLabel}
                maxLength={60}
              />
            </label>
            <label>
              <span>Destino del botón</span>
              <input
                name="buttonUrl"
                value={config.buttonUrl}
                maxLength={2048}
                placeholder="/#contacto o https://…"
              />
              <small>Dejá ambos campos vacíos para ocultar el botón.</small>
            </label>
            <label>
              <span>Demora al entrar (segundos)</span>
              <input
                name="delaySeconds"
                type="number"
                min={0}
                max={60}
                value={config.delaySeconds}
                required
              />
            </label>
            <label>
              <span>Frecuencia</span>
              <select name="frequency" value={config.frequency}>
                <option
                  value="session"
                  selected={config.frequency === "session"}
                >
                  Una vez por sesión
                </option>
                <option value="daily" selected={config.frequency === "daily"}>
                  Una vez cada 24 horas
                </option>
                <option value="always" selected={config.frequency === "always"}>
                  En cada visita
                </option>
              </select>
            </label>
            <label>
              <span>Desde (hora de Argentina)</span>
              <input
                name="startsAt"
                type="datetime-local"
                value={toArgentinaInput(config.startsAt)}
              />
            </label>
            <label>
              <span>Hasta (hora de Argentina)</span>
              <input
                name="endsAt"
                type="datetime-local"
                value={toArgentinaInput(config.endsAt)}
              />
            </label>
            <div class="admin-form-actions admin-field--full">
              <button
                type="submit"
                name="intent"
                value="draft"
                class="admin-button admin-button--secondary"
                disabled={action.isRunning || !data.value.storageConfigured}
              >
                Guardar borrador
              </button>
              <button
                type="submit"
                name="intent"
                value="publish"
                class="admin-button admin-button--primary"
                disabled={action.isRunning || !data.value.storageConfigured}
              >
                Guardar y publicar
              </button>
            </div>
          </Form>
        </div>
      </section>

      <section class="admin-card">
        <div class="admin-card__header">
          <div>
            <h2>Vista previa</h2>
            <p class="admin-muted">Así se verá el último borrador guardado.</p>
          </div>
          <button
            type="button"
            class="admin-button admin-button--secondary"
            onClick$={() => {
              preview.value = !preview.value;
            }}
            aria-expanded={preview.value}
          >
            {preview.value ? "Ocultar" : "Ver vista previa"}
          </button>
        </div>
        {preview.value && (
          <div class="admin-card__body">
            <PopupPreview config={config} />
          </div>
        )}
      </section>
    </div>
  );
});

export const head: DocumentHead = {
  title: "Popup de inicio | Admin",
  meta: [{ name: "robots", content: "noindex,nofollow" }],
};
