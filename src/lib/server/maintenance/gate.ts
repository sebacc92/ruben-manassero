import type { RequestEventBase } from "@builder.io/qwik-city";
import {
  ADMIN_SESSION_COOKIE,
  verifyAdminSession,
} from "~/lib/server/admin-auth";
import { maintenanceResponse } from "./page";
import { getCachedMaintenanceConfig } from "./store";

type RequestEnv = Pick<RequestEventBase, "env">;

// /api/popup: las imágenes que muestra el panel y su carga, que exige sesión.
const OPEN_PREFIXES = [
  "/admin",
  "/login",
  "/api/popup",
  "/assets",
  "/build",
  "/logos",
  "/~partytown",
];
/** Archivos de public/ (robots.txt, favicon, manifest). */
const ROOT_FILE =
  /^\/(?:robots\.txt|[\w.-]+\.(?:js|json|css|png|jpe?g|webp|avif|svg|ico|woff2?|webmanifest))$/i;

export function isAlwaysOpen(pathname: string): boolean {
  if (pathname.startsWith("/q-")) return false; // Datos de la portada, no un archivo.
  return (
    ROOT_FILE.test(pathname) ||
    OPEN_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  );
}

/** Qwik guarda la cookie codificada: su valor lleva "|". */
function readSessionToken(request: Request): string {
  const value = new RegExp(`(?:^|;\\s*)${ADMIN_SESSION_COOKIE}=([^;]*)`).exec(
    request.headers.get("Cookie") ?? "",
  )?.[1];
  try {
    return decodeURIComponent(value ?? "");
  } catch {
    return "";
  }
}

const BAR_HEIGHT = "2.5rem";
const ADMIN_BAR = `<style>body{padding-top:${BAR_HEIGHT}}header.fixed{top:${BAR_HEIGHT}!important}</style><div role="status" style="position:fixed;inset:0 0 auto;z-index:60;height:${BAR_HEIGHT};display:flex;align-items:center;justify-content:center;gap:.75rem;padding:0 1rem;background:#b45309;color:#fff;font:600 .875rem system-ui,sans-serif"><span>Modo mantenimiento activo</span><a href="/admin/mantenimiento/" style="color:#fff;text-decoration:underline">Administrar</a></div>`;

/**
 * Se agrega sobre la respuesta ya armada: así la barra nunca queda en la
 * caché pública de Qwik y también aparece en las páginas que salen de ahí.
 */
async function withAdminBar(response: Response): Promise<Response> {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  const init = { status: response.status, headers };
  if (!headers.get("Content-Type")?.includes("text/html")) {
    return new Response(response.body, init);
  }
  const html = await response.text();
  const end = html.lastIndexOf("</body>");
  headers.delete("Content-Length");
  return new Response(
    end === -1 ? html : html.slice(0, end) + ADMIN_BAR + html.slice(end),
    init,
  );
}

/**
 * Corre en la entrada del Worker y no en un plugin de Qwik: su adaptador puede
 * responder desde la Cache API antes de llegar a los plugins, y esas páginas se
 * seguirían viendo.
 */
export async function withMaintenanceGate(
  request: Request,
  requestEnv: RequestEnv,
  next: () => Response | Promise<Response>,
): Promise<Response> {
  if (isAlwaysOpen(new URL(request.url).pathname)) return next();
  const config = await getCachedMaintenanceConfig(requestEnv);
  if (!config.enabled) return next();
  if (await verifyAdminSession(requestEnv, readSessionToken(request))) {
    return withAdminBar(await next());
  }
  return maintenanceResponse(config, request, Date.now());
}
