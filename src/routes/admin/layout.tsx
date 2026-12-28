import { component$, Slot } from "@builder.io/qwik";
import {
  Form,
  routeAction$,
  routeLoader$,
  type DocumentHead,
  type RequestHandler,
} from "@builder.io/qwik-city";
import { getAdminSession, logoutAdmin } from "~/lib/server/admin-auth";

export const onRequest: RequestHandler = async (event) => {
  event.cacheControl("private");
  const auth = await getAdminSession(event);
  if (!auth.session) throw event.redirect(302, "/login/");
};

export const useAdmin = routeLoader$(async (event) => {
  const auth = await getAdminSession(event);
  if (!auth.session) throw event.redirect(302, "/login/");
  return auth.session;
});

export const useLogout = routeAction$(
  async (_input: Record<string, unknown>, event) => {
    logoutAdmin(event);
    throw event.redirect(303, "/login/");
  },
);

export default component$(() => {
  const admin = useAdmin();
  const logout = useLogout();

  return (
    <div class="admin-layout">
      <header class="admin-topbar">
        <a href="/admin/popup/" class="admin-brand">
          <img
            src="/logos/logo-rubben-negro.png"
            alt="Dr. Rubén Manassero"
            width={220}
            height={55}
          />
          <span>Panel de administración</span>
        </a>
        <nav class="admin-nav" aria-label="Navegación del panel">
          <a href="/admin/popup/">Popup de inicio</a>
          <a href="/admin/mantenimiento/">Mantenimiento</a>
          <a href="/" target="_blank" rel="noreferrer">
            Ver sitio
          </a>
          <Form action={logout} reloadDocument>
            <button type="submit" class="admin-logout">
              Cerrar sesión
            </button>
          </Form>
        </nav>
      </header>
      <main class="admin-main">
        <div class="admin-user">
          Sesión iniciada como {admin.value.username}
        </div>
        <Slot />
      </main>
    </div>
  );
});

export const head: DocumentHead = {
  meta: [{ name: "robots", content: "noindex,nofollow" }],
};
