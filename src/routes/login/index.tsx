import { component$ } from "@builder.io/qwik";
import {
  Form,
  routeAction$,
  routeLoader$,
  type DocumentHead,
} from "@builder.io/qwik-city";
import {
  authenticateAdmin,
  createAdminSession,
  getAdminSession,
} from "~/lib/server/admin-auth";

export const useLoginState = routeLoader$(async (event) => {
  event.cacheControl("private");
  const auth = await getAdminSession(event);
  if (auth.session) throw event.redirect(302, "/admin/popup/");
  return {
    configured: auth.configured,
    error:
      event.query.get("error") === "invalid"
        ? "El usuario o la contraseña no son correctos."
        : event.query.get("error") === "unavailable"
          ? "El acceso todavía no está configurado en este entorno."
          : null,
  };
});

export const useLogin = routeAction$(
  async (input: Record<string, unknown>, event) => {
    const username =
      typeof input.username === "string" ? input.username.slice(0, 64) : "";
    const password =
      typeof input.password === "string" ? input.password.slice(0, 256) : "";

    if (!username || !password) {
      return event.fail(400, {
        ok: false,
        error: "Completá tu usuario y contraseña.",
      });
    }

    if (!(await authenticateAdmin(event, username, password))) {
      return event.fail(401, {
        ok: false,
        error: "El usuario o la contraseña no son correctos.",
      });
    }

    try {
      await createAdminSession(event, username);
    } catch {
      return event.fail(503, {
        ok: false,
        error: "El acceso todavía no está configurado en este entorno.",
      });
    }
    throw event.redirect(303, "/admin/popup/");
  },
);

export default component$(() => {
  const state = useLoginState();
  const action = useLogin();
  const actionError = action.value?.error;

  return (
    <main class="admin-auth-page">
      <section class="admin-auth-card" aria-labelledby="login-title">
        <img
          src="/logos/logo-rubben-negro.png"
          alt="Dr. Rubén Manassero"
          width={260}
          height={65}
          class="admin-auth-logo"
        />
        <p class="admin-eyebrow">Gestión interna</p>
        <h1 id="login-title">Ingresar al panel</h1>
        <p class="admin-muted">
          Administrá el popup que aparece en el inicio del sitio.
        </p>

        {!state.value.configured && (
          <p class="admin-alert admin-alert--warning" role="status">
            Configurá ADMIN_USERNAME, ADMIN_PASSWORD y ADMIN_SESSION_SECRET para
            habilitar el acceso.
          </p>
        )}
        {(actionError || state.value.error) && (
          <p class="admin-alert admin-alert--danger" role="alert">
            {actionError ?? state.value.error}
          </p>
        )}

        <Form action={action} class="admin-form" reloadDocument>
          <label>
            <span>Usuario</span>
            <input
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellcheck={false}
              required
              minLength={3}
              maxLength={64}
            />
          </label>
          <label>
            <span>Contraseña</span>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              minLength={8}
              maxLength={256}
            />
          </label>
          <button type="submit" class="admin-button admin-button--primary">
            {action.isRunning ? "Ingresando…" : "Ingresar"}
          </button>
        </Form>
        <a class="admin-back-link" href="/">
          Volver al sitio
        </a>
      </section>
    </main>
  );
});

export const head: DocumentHead = {
  title: "Ingresar | Dr. Rubén Manassero",
  meta: [{ name: "robots", content: "noindex,nofollow" }],
};
