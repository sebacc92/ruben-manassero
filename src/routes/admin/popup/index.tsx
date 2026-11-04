import { $, component$, useSignal } from "@builder.io/qwik";
import {
  Form,
  routeAction$,
  routeLoader$,
  type DocumentHead,
} from "@builder.io/qwik-city";
import {
  emptyPopupSnapshot,
  MAX_POPUP_IMAGE_BYTES,
  popupImageExtension,
  validateHomePopup,
  type HomePopupConfig,
} from "~/lib/popup";
import { getAdminSession } from "~/lib/server/admin-auth";
import {
  loadPopupSnapshot,
  popupBucketFrom,
  savePopup,
} from "~/lib/server/popup.server";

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

const publicationStatus = (config: HomePopupConfig, now = Date.now()) => {
  if (!config.enabled) return "Desactivado";
  if (config.startsAt && Date.parse(config.startsAt) > now) return "Programado";
  if (config.endsAt && Date.parse(config.endsAt) <= now) return "Finalizado";
  return "Publicado";
};

export const usePopup = routeLoader$(async (event) => {
  event.cacheControl("private");
  let snapshot = emptyPopupSnapshot();
  let loadFailed = false;
  try {
    snapshot = await loadPopupSnapshot(event);
  } catch (error) {
    console.error("popup_admin_load_failed", error);
    loadFailed = true;
  }
  return {
    ...snapshot,
    loadFailed,
    status: publicationStatus(snapshot.published),
    unpublishedChanges:
      JSON.stringify(snapshot.draft) !== JSON.stringify(snapshot.published),
    storageConfigured: Boolean(popupBucketFrom(event)),
  };
});

export const useSavePopup = routeAction$(
  async (input: Record<string, unknown>, event) => {
    const auth = await getAdminSession(event);
    if (!auth.session) {
      return event.fail(401, {
        ok: false,
        message: "Tu sesión expiró. Volvé a ingresar para guardar.",
      });
    }
    const revision = parseRevision(input.revision);
    const intent = input.intent;
    if (revision === null || (intent !== "draft" && intent !== "publish")) {
      return event.fail(400, {
        ok: false,
        message:
          "No pudimos leer el formulario. Recargá la página e intentá nuevamente.",
      });
    }
    const validation = validateHomePopup({
      ...input,
      enabled: input.enabled === "yes",
      startsAt: argentinaDate(input.startsAt),
      endsAt: argentinaDate(input.endsAt),
    });
    if (!validation.config) {
      return event.fail(400, { ok: false, message: validation.error });
    }
    if (!popupBucketFrom(event)) {
      return event.fail(503, {
        ok: false,
        message: "Falta configurar el bucket R2 para guardar el popup.",
      });
    }

    try {
      const result = await savePopup(event, {
        config: validation.config,
        revision,
        publish: intent === "publish",
      });
      if (result === "conflict") {
        return event.fail(409, {
          ok: false,
          message:
            "Alguien guardó cambios desde otra pestaña o sesión. Te mostramos la versión más reciente: revisala y volvé a aplicar tus cambios.",
        });
      }
      if (result === "publish_failed") {
        return event.fail(503, {
          ok: false,
          message:
            "Guardamos los cambios, pero no pudimos publicarlos en el sitio. Tocá «Guardar y publicar» otra vez.",
        });
      }
      return {
        ok: true,
        message:
          intent === "draft"
            ? "Borrador guardado. La versión pública no cambió."
            : validation.config.enabled
              ? "Popup publicado. Puede tardar hasta un minuto en verse en el sitio."
              : "Cambios publicados: el popup quedó desactivado. Puede tardar hasta un minuto en dejar de verse en el sitio.",
      };
    } catch (error) {
      console.error("popup_save_failed", error);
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

// Rendered with the revision as key: the fields start from the stored draft
// after every save. They are bound to signals because Qwik reapplies `value`
// props on each render, which would otherwise wipe what was typed when a save
// fails.
const PopupEditor = component$<{
  action: ReturnType<typeof useSavePopup>;
  canSave: boolean;
  config: HomePopupConfig;
  revision: number;
}>(({ action, canSave, config, revision }) => {
  const enabled = useSignal<string>(config.enabled ? "yes" : "no");
  const title = useSignal(config.title);
  const body = useSignal(config.body);
  const imageUrl = useSignal(config.imageUrl);
  const imageAlt = useSignal(config.imageAlt);
  const buttonLabel = useSignal(config.buttonLabel);
  const buttonUrl = useSignal(config.buttonUrl);
  const delaySeconds = useSignal(String(config.delaySeconds));
  const frequency = useSignal<string>(config.frequency);
  const startsAt = useSignal(toArgentinaInput(config.startsAt));
  const endsAt = useSignal(toArgentinaInput(config.endsAt));
  const preview = useSignal(false);
  const uploadError = useSignal("");
  const uploaded = useSignal(false);
  const uploading = useSignal(false);
  const progress = useSignal(0);
  const pendingIntent = action.isRunning
    ? action.formData?.get("intent")
    : undefined;

  const uploadImage = $(async (_event: SubmitEvent, form: HTMLFormElement) => {
    if (uploading.value || !canSave) return;
    uploadError.value = "";
    uploaded.value = false;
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
      const result = await new Promise<{ url: string }>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", "/api/popup/upload/");
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            progress.value = Math.round((event.loaded / event.total) * 100);
          }
        };
        request.onload = () => {
          try {
            const payload = JSON.parse(request.responseText) as {
              url?: string;
              error?: string;
            };
            if (request.status >= 200 && request.status < 300 && payload.url) {
              resolve({ url: payload.url });
            } else {
              reject(new Error(payload.error ?? "upload_failed"));
            }
          } catch {
            reject(new Error("upload_failed"));
          }
        };
        request.onerror = () => reject(new Error("upload_failed"));
        const body = new FormData();
        body.append("image", file);
        request.send(body);
      });
      imageUrl.value = result.url;
      progress.value = 100;
      uploaded.value = true;
      form.reset();
    } catch {
      uploadError.value =
        "No pudimos subir la imagen. Revisá la conexión e intentá nuevamente.";
    } finally {
      uploading.value = false;
    }
  });

  return (
    <>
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
          {uploaded.value && (
            <p class="admin-alert admin-alert--success" role="status">
              Imagen subida. Guardá los cambios para usarla en el popup.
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
                disabled={uploading.value || !canSave}
              />
              <small>JPG, PNG, WebP o AVIF; hasta 8 MB.</small>
            </label>
            <button
              type="submit"
              class="admin-button admin-button--secondary"
              disabled={uploading.value || !canSave}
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
          <Form action={action} class="admin-form-grid">
            <input type="hidden" name="revision" value={revision} />
            <label>
              <span>Visibilidad</span>
              <select name="enabled" bind:value={enabled}>
                <option value="no" selected={enabled.value === "no"}>
                  Desactivado
                </option>
                <option value="yes" selected={enabled.value === "yes"}>
                  Mostrar en el inicio
                </option>
              </select>
            </label>
            <label>
              <span>Título</span>
              <input name="title" bind:value={title} maxLength={120} required />
            </label>
            <label class="admin-field--full">
              <span>Mensaje</span>
              <textarea
                name="body"
                bind:value={body}
                rows={5}
                maxLength={1200}
              />
            </label>
            <label class="admin-field--full">
              <span>URL de imagen</span>
              <input
                name="imageUrl"
                bind:value={imageUrl}
                maxLength={2048}
                placeholder="https://… o /hero-bg.webp"
              />
            </label>
            <label class="admin-field--full">
              <span>Descripción de la imagen</span>
              <input
                name="imageAlt"
                bind:value={imageAlt}
                maxLength={240}
                required={Boolean(imageUrl.value.trim())}
              />
            </label>
            <label>
              <span>Texto del botón</span>
              <input
                name="buttonLabel"
                bind:value={buttonLabel}
                maxLength={60}
              />
            </label>
            <label>
              <span>Destino del botón</span>
              <input
                name="buttonUrl"
                bind:value={buttonUrl}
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
                bind:value={delaySeconds}
                required
              />
            </label>
            <label>
              <span>Frecuencia</span>
              <select name="frequency" bind:value={frequency}>
                <option
                  value="session"
                  selected={frequency.value === "session"}
                >
                  Una vez por sesión
                </option>
                <option value="daily" selected={frequency.value === "daily"}>
                  Una vez cada 24 horas
                </option>
                <option value="always" selected={frequency.value === "always"}>
                  En cada visita
                </option>
              </select>
            </label>
            <label>
              <span>Desde (hora de Argentina)</span>
              <input
                name="startsAt"
                type="datetime-local"
                bind:value={startsAt}
              />
            </label>
            <label>
              <span>Hasta (hora de Argentina)</span>
              <input name="endsAt" type="datetime-local" bind:value={endsAt} />
            </label>
            {action.value?.message && (
              <p
                class={
                  "admin-alert admin-field--full " +
                  (action.value.ok
                    ? "admin-alert--success"
                    : "admin-alert--danger")
                }
                role="status"
              >
                {action.value.message}
              </p>
            )}
            <div class="admin-form-actions admin-field--full">
              <button
                type="submit"
                name="intent"
                value="draft"
                class="admin-button admin-button--secondary"
                disabled={action.isRunning || !canSave}
              >
                {pendingIntent === "draft" ? "Guardando…" : "Guardar borrador"}
              </button>
              <button
                type="submit"
                name="intent"
                value="publish"
                class="admin-button admin-button--primary"
                disabled={action.isRunning || !canSave}
              >
                {pendingIntent === "publish"
                  ? "Publicando…"
                  : "Guardar y publicar"}
              </button>
            </div>
          </Form>
        </div>
      </section>

      <section class="admin-card">
        <div class="admin-card__header">
          <div>
            <h2>Vista previa</h2>
            <p class="admin-muted">
              Así se verá con lo que cargaste en el formulario.
            </p>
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
            <PopupPreview
              config={{
                ...config,
                title: title.value,
                body: body.value,
                imageUrl: imageUrl.value,
                imageAlt: imageAlt.value,
                buttonLabel: buttonLabel.value,
              }}
            />
          </div>
        )}
      </section>
    </>
  );
});

export default component$(() => {
  const data = usePopup();
  const action = useSavePopup();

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
        <div class="admin-statuses">
          {data.value.unpublishedChanges && (
            <span class="admin-status admin-status--pending">
              Borrador sin publicar
            </span>
          )}
          <span
            class={
              "admin-status" +
              (data.value.status === "Publicado" ? " admin-status--active" : "")
            }
          >
            {data.value.status}
          </span>
        </div>
      </header>

      {data.value.loadFailed && (
        <p class="admin-alert admin-alert--danger" role="alert">
          No pudimos leer el popup guardado. Para no pisar la versión actual, el
          guardado queda bloqueado: recargá la página en unos segundos.
        </p>
      )}

      {!data.value.storageConfigured && (
        <p class="admin-alert admin-alert--warning" role="status">
          El panel está listo, pero falta configurar el bucket R2 para guardar
          cambios e imágenes.
        </p>
      )}

      <PopupEditor
        key={data.value.revision}
        action={action}
        canSave={data.value.storageConfigured && !data.value.loadFailed}
        config={data.value.draft}
        revision={data.value.revision}
      />
    </div>
  );
});

export const head: DocumentHead = {
  title: "Popup de inicio | Admin",
  meta: [{ name: "robots", content: "noindex,nofollow" }],
};
