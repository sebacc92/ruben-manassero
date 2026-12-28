import {
  retryAfterSeconds,
  upcomingReturn,
  type MaintenanceContent,
} from "~/lib/maintenance";

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => ESCAPES[char]);

function formatReturn(time: number): string {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("es-AR", {
      ...options,
      timeZone: "America/Argentina/Buenos_Aires",
    }).format(time);
  const day = format({ weekday: "long", day: "numeric", month: "long" });
  const hour = format({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `Volvemos el ${day} a las ${hour}`;
}

const STYLES = `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;background:#0c4a6e linear-gradient(135deg,#0c4a6e,#0e7490 60%,#164e63);color:#fff;font-family:Inter,system-ui,-apple-system,sans-serif;line-height:1.6}
.preview{padding:.6rem 1rem;background:#fde68a;color:#78350f;font-size:.875rem;font-weight:700;text-align:center}
main{flex:1;display:flex;align-items:center;justify-content:center;padding:2.5rem 1.5rem}
.content{width:100%;max-width:44rem}
.logo{display:block;width:min(17rem,75%);height:auto}
h1{margin:2.75rem 0 1rem;font-size:clamp(2.25rem,8vw,4rem);font-weight:800;letter-spacing:-.03em;line-height:1.1;overflow-wrap:anywhere}
.message{margin:0;color:#cffafe;font-size:clamp(1.0625rem,2.5vw,1.3rem);white-space:pre-line;overflow-wrap:anywhere}
.return{margin:1.75rem 0 0;font-size:1.0625rem;font-weight:700}
.cta{display:inline-block;margin-top:2.25rem;padding:.9rem 1.6rem;border-radius:.75rem;background:#fff;color:#0e7490;font-weight:750;text-decoration:none;overflow-wrap:anywhere}
.cta:hover{background:#ecfeff}
.cta:focus-visible{outline:3px solid #fff;outline-offset:3px}`;

/** Página autónoma: no depende de Qwik ni de R2 para poder mostrarse. */
export function renderMaintenancePage(
  content: MaintenanceContent,
  { now = Date.now(), preview = false }: { now?: number; preview?: boolean } = {},
): string {
  const { title, message, ctaLabel } = content;
  const returnTime = upcomingReturn(content, now);
  const parts = [
    `<img class="logo" src="/logos/logo-rubben-blanco.png" alt="Dr. Rubén Manassero" width="422" height="61">`,
    `<h1>${escapeHtml(title)}</h1>`,
    `<p class="message">${escapeHtml(message)}</p>`,
  ];
  if (returnTime !== null) {
    parts.push(
      `<p class="return">${escapeHtml(formatReturn(returnTime))}</p>`,
    );
  }
  if (ctaLabel && content.ctaUrl) {
    parts.push(
      `<a class="cta" href="${escapeHtml(content.ctaUrl)}" rel="noopener noreferrer">${escapeHtml(ctaLabel)}</a>`,
    );
  }
  const banner = preview
    ? `<div class="preview" role="note">Vista previa: esta página no cambia el estado del sitio.</div>\n`
    : "";

  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0c4a6e">
<title>${escapeHtml(title)} | Dr. Rubén Manassero</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${STYLES}
</style>
</head>
<body>
${banner}<main>
<div class="content">
${parts.join("\n")}
</div>
</main>
</body>
</html>`;
}

/** El 503 para visitantes. */
export function maintenanceResponse(
  content: MaintenanceContent,
  request: Request,
  now: number,
): Response {
  const body = renderMaintenancePage(content, { now });
  return new Response(request.method === "HEAD" ? null : body, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Retry-After": String(retryAfterSeconds(content, now)),
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
