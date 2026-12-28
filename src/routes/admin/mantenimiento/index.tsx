import { component$, useSignal } from "@builder.io/qwik";
import {
  Form,
  routeAction$,
  routeLoader$,
  type DocumentHead,
} from "@builder.io/qwik-city";
import {
  DEFAULT_CONFIG,
  LIMITS,
  toLocalDateTime,
  validateContent,
  type MaintenanceField,
} from "~/lib/maintenance";
import {
  readMaintenanceConfig,
  saveMaintenanceContent,
  setMaintenanceEnabled,
} from "~/lib/server/maintenance/store";
import { logError, popupBucketFrom } from "~/lib/server/popup.server";

const SAVE_ERROR = "No pudimos guardar el cambio. Intentá nuevamente.";

// La sesión la exige el layout del panel, también para las acciones.
export const useMaintenance = routeLoader$(async (event) => {
  event.cacheControl("private");
  let config = DEFAULT_CONFIG;
  let loadFailed = false;
  try {
    config = await readMaintenanceConfig(event);
  } catch (error) {
    logError("maintenance_admin_load_failed", error);
    loadFailed = true;
  }
  return {
    ...config,
    returnAtLocal: toLocalDateTime(config.returnAt),
    loadFailed,
    storageConfigured: Boolean(popupBucketFrom(event)),
  };
});

export const useSetEnabled = routeAction$(async (data, event) => {
  if (data.enabled !== "on" && data.enabled !== "off") {
    return event.fail(400, { message: "Estado inválido." });
  }
  try {
    await setMaintenanceEnabled(event, data.enabled === "on");
    return { success: true };
  } catch (error) {
    logError("maintenance_switch_failed", error);
    return event.fail(503, { message: SAVE_ERROR });
  }
});

export const useSaveContent = routeAction$(async (data, event) => {
  const result = validateContent(data);
  if (!result.ok) {
    return event.fail(400, {
      errors: result.errors,
      message: "No se guardó. Revisá los campos marcados.",
    });
  }
  try {
    await saveMaintenanceContent(event, result.content);
    return { success: true };
  } catch (error) {
    logError("maintenance_save_failed", error);
    return event.fail(503, { errors: undefined, message: SAVE_ERROR });
  }
});

export default component$(() => {
  const saved = useMaintenance();
  const setEnabled = useSetEnabled();
  const save = useSaveContent();
  const confirming = useSignal(false);

  const enabled = saved.value.enabled;
  const canSave = saved.value.storageConfigured && !saved.value.loadFailed;
  const errors = save.value?.failed ? save.value.errors : undefined;
  /** Si el servidor rechazó el formulario, se conserva lo escrito. */
  const fieldValue = (
    field: MaintenanceField,
    current: string | null,
  ): string =>
    save.value?.failed
      ? String(save.formData?.get(field) ?? "")
      : (current ?? "");
  // Las dos claves van siempre: Qwik no quita las que faltan en un spread.
  const describe = (field: MaintenanceField) => ({
    "aria-invalid": Boolean(errors?.[field]),
    "aria-describedby": errors?.[field] ? `${field}-error` : undefined,
  });
  const errorOf = (field: MaintenanceField) =>
    errors?.[field] && (
      <small id={`${field}-error`} class="admin-field-error">
        {errors[field]}
      </small>
    );

  return (
    <div class="admin-page">
      <header class="admin-page-heading">
        <div>
          <p class="admin-eyebrow">Estado del sitio</p>
          <h1>Mantenimiento</h1>
          <p class="admin-muted">
            Apagá el sitio mientras hacés cambios. El panel sigue funcionando.
          </p>
        </div>
      </header>

      {saved.value.loadFailed && (
        <p class="admin-alert admin-alert--danger" role="alert">
          No pudimos leer el estado guardado. Recargá la página en unos segundos
          para poder hacer cambios.
        </p>
      )}

      {!saved.value.storageConfigured && (
        <p class="admin-alert admin-alert--warning" role="status">
          Falta configurar el bucket R2 para guardar cambios.
        </p>
      )}

      {enabled && (
        <p class="admin-alert admin-alert--warning" role="status">
          <strong>El sitio está en mantenimiento:</strong> los visitantes no lo
          ven. Con tu sesión iniciada lo seguís viendo normal, con un aviso
          arriba.
        </p>
      )}

      <section class="admin-card">
        <div class="admin-card__body">
          <div class="maintenance-switch">
            <div>
              <h2 id="site-status">
                {enabled ? "En mantenimiento" : "Sitio activo"}
              </h2>
              <p class="admin-muted">
                {enabled
                  ? "Volvé a encenderlo cuando termines."
                  : "Todos pueden ver el sitio."}{" "}
                Un cambio puede tardar hasta 30 segundos en verse.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              class="maintenance-switch__control"
              aria-checked={!enabled}
              aria-labelledby="site-status"
              disabled={setEnabled.isRunning || !canSave}
              onClick$={async () => {
                if (saved.value.enabled) {
                  await setEnabled.submit({ enabled: "off" });
                } else {
                  confirming.value = true;
                }
              }}
            />
          </div>

          {setEnabled.value?.failed && (
            <p class="admin-alert admin-alert--danger" role="alert">
              {setEnabled.value.message}
            </p>
          )}

          {confirming.value && !enabled && (
            <div
              role="alertdialog"
              aria-labelledby="confirm-title"
              aria-describedby="confirm-text"
              class="admin-alert admin-alert--warning maintenance-confirm"
            >
              <h3 id="confirm-title">¿Poner el sitio en mantenimiento?</h3>
              <p id="confirm-text">El sitio público va a dejar de verse.</p>
              <div class="admin-form-actions">
                <button
                  type="button"
                  class="admin-button admin-button--warning"
                  disabled={setEnabled.isRunning}
                  onClick$={async () => {
                    await setEnabled.submit({ enabled: "on" });
                    confirming.value = false;
                  }}
                >
                  {setEnabled.isRunning
                    ? "Activando…"
                    : "Sí, poner en mantenimiento"}
                </button>
                <button
                  type="button"
                  class="admin-button admin-button--secondary"
                  onClick$={() => {
                    confirming.value = false;
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <section class="admin-card">
        <div class="admin-card__header">
          <div>
            <h2>Qué ven los visitantes</h2>
            <p class="admin-muted">
              Guardar estos textos no activa el mantenimiento.
            </p>
          </div>
        </div>
        <div class="admin-card__body">
          <Form action={save} class="admin-form-grid">
            <label class="admin-field--full">
              <span>Título</span>
              <input
                name="title"
                required
                maxLength={LIMITS.title}
                value={fieldValue("title", saved.value.title)}
                {...describe("title")}
              />
              {errorOf("title")}
            </label>
            <label class="admin-field--full">
              <span>Mensaje</span>
              <textarea
                name="message"
                rows={4}
                required
                maxLength={LIMITS.message}
                value={fieldValue("message", saved.value.message)}
                {...describe("message")}
              />
              {errorOf("message")}
            </label>
            <label>
              <span>Texto del botón (opcional)</span>
              <input
                name="ctaLabel"
                maxLength={LIMITS.ctaLabel}
                placeholder="Escribinos por WhatsApp"
                value={fieldValue("ctaLabel", saved.value.ctaLabel)}
                {...describe("ctaLabel")}
              />
              {errorOf("ctaLabel")}
            </label>
            <label>
              <span>Enlace del botón (opcional)</span>
              <input
                name="ctaUrl"
                inputMode="url"
                maxLength={LIMITS.ctaUrl}
                placeholder="https://, mailto: o wa.me/"
                value={fieldValue("ctaUrl", saved.value.ctaUrl)}
                {...describe("ctaUrl")}
              />
              {errorOf("ctaUrl")}
            </label>
            <label>
              <span>Fecha de regreso (opcional, hora de Argentina)</span>
              <input
                name="returnAt"
                type="datetime-local"
                value={fieldValue("returnAt", saved.value.returnAtLocal)}
                {...describe("returnAt")}
              />
              {errorOf("returnAt")}
              <small>Es solo informativa: el sitio no se enciende solo.</small>
            </label>

            {save.value && !save.isRunning && (
              <p
                class={
                  "admin-alert admin-field--full " +
                  (save.value.failed
                    ? "admin-alert--danger"
                    : "admin-alert--success")
                }
                role="status"
              >
                {save.value.failed ? save.value.message : "Cambios guardados."}
              </p>
            )}

            <div class="admin-form-actions admin-field--full">
              <button
                type="submit"
                class="admin-button admin-button--primary"
                disabled={save.isRunning || !canSave}
              >
                {save.isRunning ? "Guardando…" : "Guardar"}
              </button>
              <a
                href="/admin/mantenimiento/vista-previa/"
                target="_blank"
                rel="noopener noreferrer"
                class="admin-button admin-button--secondary"
              >
                Vista previa
              </a>
            </div>
            <small class="admin-field--full">
              La vista previa muestra lo último guardado.
            </small>
          </Form>
        </div>
      </section>
    </div>
  );
});

export const head: DocumentHead = {
  title: "Mantenimiento | Admin",
  meta: [{ name: "robots", content: "noindex,nofollow" }],
};
