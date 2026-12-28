import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import {
  retryAfterSeconds,
  toLocalDateTime,
  validateContent,
} from "~/lib/maintenance";
import {
  ADMIN_SESSION_COOKIE,
  createAdminSession,
  getAdminSession,
} from "~/lib/server/admin-auth";
import { withMaintenanceGate } from "~/lib/server/maintenance/gate";
import { renderMaintenancePage } from "~/lib/server/maintenance/page";
import {
  getCachedMaintenanceConfig,
  readMaintenanceConfig,
  saveMaintenanceContent,
  setMaintenanceEnabled,
} from "~/lib/server/maintenance/store";
import { onGet as getPopupAsset } from "~/routes/api/popup/assets/index";

const NOW = Date.parse("2026-12-20T12:00:00.000Z");
const content = {
  title: "Obras",
  message: "Volvemos pronto",
  ctaLabel: null,
  ctaUrl: null,
  returnAt: null,
};

/** Lo que se usa de R2, en memoria. */
const objects = new Map();
let failing = false;
const bucket = {
  async get(key) {
    if (failing) throw new Error("R2 caído");
    return objects.has(key) ? { body: objects.get(key) } : null;
  },
  async put(key, value) {
    objects.set(key, value);
    return {};
  },
};
const values = {
  POPUP_BUCKET: bucket,
  ADMIN_USERNAME: "ana",
  ADMIN_PASSWORD: "solo-para-el-test",
  ADMIN_SESSION_SECRET: "s".repeat(32),
};
const event = { env: { get: (name) => values[name] } };

const cookies = new Map();
const cookieEvent = {
  ...event,
  url: new URL("https://test.invalid/"),
  cookie: {
    get: (name) => (cookies.has(name) ? { value: cookies.get(name) } : null),
    set: (name, value) => cookies.set(name, value),
    delete: (name) => cookies.delete(name),
  },
};
await createAdminSession(cookieEvent, "ana");
const session = cookies.get(ADMIN_SESSION_COOKIE);

const visit = (pathname, { token, method = "GET" } = {}) =>
  withMaintenanceGate(
    new Request(`https://test.invalid${pathname}`, {
      method,
      headers: token
        ? {
            Cookie: `otra=1; ${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}`,
          }
        : {},
    }),
    event,
    () =>
      new Response("<html><body><p>sitio</p></body></html>", {
        headers: { "Content-Type": "text/html", "Cache-Control": "no-cache" },
      }),
  );

beforeEach(async () => {
  failing = false;
  objects.clear();
  await setMaintenanceEnabled(event, true);
});

test("la validación acepta lo mínimo y normaliza los opcionales", () => {
  assert.equal(validateContent(content, NOW).ok, true);
  const result = validateContent(
    {
      title: "  Obras ",
      message: "uno\r\ndos",
      ctaLabel: "WhatsApp",
      ctaUrl: "wa.me/5490000000000",
      returnAt: "2026-12-30T10:00",
    },
    NOW,
  );
  assert.ok(result.ok);
  assert.deepEqual(result.content, {
    title: "Obras",
    message: "uno\ndos",
    ctaLabel: "WhatsApp",
    ctaUrl: "https://wa.me/5490000000000",
    returnAt: "2026-12-30T13:00:00.000Z",
  });
  assert.equal(toLocalDateTime(result.content.returnAt), "2026-12-30T10:00");
});

test("la validación rechaza cada campo inválido", () => {
  const cases = [
    [{ title: "  " }, ["title"]],
    [{ title: "x".repeat(121) }, ["title"]],
    [{ message: undefined }, ["message"]],
    [{ message: "x".repeat(1001) }, ["message"]],
    [{ ctaLabel: "Ver" }, ["ctaUrl"]],
    [{ ctaUrl: "https://test.invalid" }, ["ctaLabel"]],
    [{ ctaLabel: "Ver", ctaUrl: "javascript:alert(1)" }, ["ctaUrl"]],
    [{ ctaLabel: "Ver", ctaUrl: "/admin" }, ["ctaUrl"]],
    [{ ctaLabel: "Ver", ctaUrl: "mailto:" }, ["ctaUrl"]],
    [{ returnAt: "mañana" }, ["returnAt"]],
    [{ returnAt: "2027-02-31T10:00" }, ["returnAt"]],
    [{ returnAt: "2026-12-20T08:59" }, ["returnAt"]],
  ];
  for (const [data, expected] of cases) {
    const result = validateContent({ ...content, ...data }, NOW);
    assert.ok(!result.ok, JSON.stringify(data));
    assert.deepEqual(Object.keys(result.errors), expected);
  }
});

test("Retry-After sigue la fecha de regreso; si no hay o ya pasó, una hora", () => {
  const seconds = (returnAt) => retryAfterSeconds({ returnAt }, NOW);
  assert.equal(seconds("2026-12-20T12:10:00.000Z"), 600);
  assert.equal(seconds("2026-12-20T11:00:00.000Z"), 3600);
  assert.equal(seconds(null), 3600);
});

test("la página escapa los textos y oculta una fecha que ya pasó", () => {
  const unsafe = {
    title: "<script>x</script>",
    message: 'a "b" & <i>',
    ctaLabel: "<u>Ver</u>",
    ctaUrl: "https://test.invalid/?a=1&b='2'",
    returnAt: "2026-12-30T13:00:00.000Z",
  };
  const html = renderMaintenancePage(unsafe, { now: NOW });
  assert.doesNotMatch(html, /<script|<i>|<u>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Volvemos el miércoles, 30 de diciembre a las 10:00/);
  const later = Date.parse("2027-01-01T00:00:00.000Z");
  assert.doesNotMatch(
    renderMaintenancePage(unsafe, { now: later }),
    /Volvemos el/,
  );
});

test("sin nada guardado, el modo está apagado", async () => {
  objects.clear();
  const config = await readMaintenanceConfig(event);
  assert.equal(config.enabled, false);
  assert.equal(config.title, "Sitio en mantenimiento");
});

test("los textos y el interruptor se guardan sin pisarse", async () => {
  await saveMaintenanceContent(event, content);
  await setMaintenanceEnabled(event, false);
  assert.deepEqual(await readMaintenanceConfig(event), {
    ...content,
    enabled: false,
  });
  await setMaintenanceEnabled(event, true);
  await saveMaintenanceContent(event, { ...content, title: "Otro" });
  assert.deepEqual(await readMaintenanceConfig(event), {
    ...content,
    title: "Otro",
    enabled: true,
  });
});

test("los objetos guardados no se sirven como imágenes del popup", async () => {
  await saveMaintenanceContent(event, content);
  assert.equal(objects.size, 2);
  for (const key of objects.keys()) {
    const status = mock.fn();
    await getPopupAsset({
      ...event,
      url: new URL(
        `https://test.invalid/api/popup/assets/?key=${encodeURIComponent(key)}`,
      ),
      status,
      send: () => assert.fail(key),
    });
    assert.deepEqual(status.mock.calls[0].arguments, [404], key);
  }
});

test("las rutas públicas responden 503 con el modo activo", async () => {
  await saveMaintenanceContent(event, content);
  for (const pathname of [
    "/",
    "/q-data.json",
    "/sitemap.xml",
    "/no-existe/",
    "/administracion/",
    "/api/otra/",
  ]) {
    const response = await visit(pathname);
    assert.equal(response.status, 503, pathname);
    assert.equal(response.headers.get("Retry-After"), "3600", pathname);
    assert.equal(response.headers.get("Cache-Control"), "no-store", pathname);
    assert.match(await response.text(), /<h1>Obras<\/h1>/);
  }
  assert.equal((await visit("/", { method: "POST" })).status, 503);
  assert.equal(await (await visit("/", { method: "HEAD" })).text(), "");
});

test("el panel, el login, los assets y robots.txt nunca se bloquean", async () => {
  for (const pathname of [
    "/admin",
    "/admin/mantenimiento/",
    "/admin/popup/q-data.json",
    "/login/",
    "/login/q-data.json",
    "/api/popup/assets/",
    "/api/popup/upload/",
    "/build/q-abc.js",
    "/assets/abc.css",
    "/logos/logo-rubben-blanco.png",
    "/~partytown/partytown.js",
    "/robots.txt",
    "/favicon.svg",
    "/manifest.json",
  ]) {
    assert.equal((await visit(pathname)).status, 200, pathname);
  }
});

test("solo una sesión válida ve el sitio, con el aviso", async () => {
  const response = await visit("/", { token: session });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.match(await response.text(), /Modo mantenimiento activo/);

  const [username, expires, signature] = session.split("|");
  for (const token of [
    "ana",
    `${username}|${Number(expires) + 1}|${signature}`,
    `${username}|${expires}|${"A".repeat(43)}`,
    `${username}|1|${signature}`,
  ]) {
    assert.equal((await visit("/", { token })).status, 503, token);
  }
});

test("el panel acepta la sesión válida y borra la inválida", async () => {
  assert.deepEqual(await getAdminSession(cookieEvent), {
    configured: true,
    session: { username: "ana" },
  });
  cookies.set(ADMIN_SESSION_COOKIE, `${session}x`);
  assert.equal((await getAdminSession(cookieEvent)).session, null);
  assert.equal(cookies.has(ADMIN_SESSION_COOKIE), false);
});

test("con el modo apagado la respuesta no cambia", async () => {
  await setMaintenanceEnabled(event, false);
  const response = await visit("/", { token: session });
  assert.equal(response.headers.get("Cache-Control"), "no-cache");
  assert.doesNotMatch(await response.text(), /Modo mantenimiento activo/);
});

test("si la lectura falla, el sitio sigue abierto y queda en el log", async () => {
  const log = mock.method(console, "error", () => undefined);
  failing = true;
  try {
    assert.equal((await visit("/")).status, 200);
    assert.match(log.mock.calls[0].arguments[0], /maintenance_load_failed/);
  } finally {
    log.mock.restore();
  }
});

test("la configuración se guarda 30 segundos en memoria", async () => {
  const enabledAt = async (now) =>
    (await getCachedMaintenanceConfig(event, now)).enabled;
  assert.equal(await enabledAt(NOW), true);
  // Otra instancia del Worker apaga el modo: se escribe sin pasar por el store.
  for (const key of objects.keys()) objects.set(key, '{"enabled":false}');
  assert.equal(await enabledAt(NOW + 29_999), true);
  assert.equal(await enabledAt(NOW + 30_000), false);
});
