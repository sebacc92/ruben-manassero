# Sitio del Dr. Rubén Manassero

Sitio Qwik City con renderizado server-side, panel de administración y popup
editable para la página de inicio.

## Desarrollo

```shell
pnpm install
pnpm dev
```

Para probar el build completo con el runtime de Cloudflare:

```shell
pnpm build
pnpm serve
```

## Cloudflare Workers

El proyecto se despliega como un Worker con Workers Static Assets y usa R2 para
el contenido editable del popup y sus imágenes. La configuración está en
`wrangler.jsonc` y apunta explícitamente a la cuenta INDESIGN.

```shell
pnpm build
pnpm run deploy
```

Después de modificar bindings, regenerá los tipos con:

```shell
pnpm cf-typegen
```

## Estado de la migración (4 de octubre de 2026)

El Worker está desplegado en la cuenta INDESIGN (`bcbac71e966ee9b5a273922d06ac70f5`):
<https://ruben-manassero.indesign-bcb.workers.dev/>. Se verificaron el inicio,
el acceso al panel, la imagen publicada y la carga y lectura de imágenes en R2.
Los 18 objetos de Vercel Blob coinciden con R2, con las URL de imágenes adaptadas
a `/api/popup/assets/`.

**Todavía no se puede borrar el proyecto de Vercel.** El dominio
`manasseroruben.com.ar` sigue delegado a `ns1.vercel-dns.com` y
`ns2.vercel-dns.com`; la zona de Cloudflare está pendiente de activación.
Los dos Custom Domains están declarados en `wrangler.jsonc`, pero Cloudflare
rechaza asociarlos mientras existen los registros externos del proveedor DNS.

Para completar el cambio:

1. Revisar/importar en Cloudflare los 12 registros de correo y certificados de
   [`docs/manasseroruben.com.ar.zone`](docs/manasseroruben.com.ar.zone).
   Conservan Zoho y Resend. Los accesos disponibles no permiten leer ni editar
   los registros DNS de esta zona; este paso requiere acceso a su DNS en INDESIGN.
2. Cambiar la delegación en el registrador a `jobs.ns.cloudflare.com` y
   `maleah.ns.cloudflare.com`.
3. Cuando la zona esté activa, ejecutar `pnpm run deploy` para asociar ambos
   dominios al Worker y verificar HTTPS, login, popup y correo.
4. Comparar nuevamente Vercel Blob con R2 si hubo cambios en el panel durante
   la transición. Borrar Vercel sólo después de confirmar el cambio de tráfico.

## Panel de administración y popup

El panel está disponible en `/login/` y protege `/admin/`. Antes de desplegar,
configurá como secretos del Worker:

```bash
ADMIN_USERNAME=un-usuario
ADMIN_PASSWORD=una-clave-larga
ADMIN_SESSION_SECRET=un-secreto-aleatorio-de-al-menos-32-caracteres
```

El bucket R2 se declara como `POPUP_BUCKET` en `wrangler.jsonc`. Cada guardado
crea una revisión inmutable en R2 (`ruben-manassero/home-popup-revisions/`) y
el panel siempre lee la última. Las imágenes se sirven desde una ruta del
Worker que sólo permite las claves del popup.

En local, `wrangler dev` usa el almacenamiento local de Wrangler para R2. Para
probar la integración completa de Workers y R2 usá `pnpm build && pnpm serve`.

## Modo mantenimiento

En `/admin/mantenimiento/` se apaga y se enciende el sitio público. Con el modo
activo, las visitas reciben un 503 con el aviso; el panel, `/login/`,
`/api/popup/` y los archivos estáticos siguen abiertos, y quien tiene sesión ve
el sitio con una barra arriba. Un cambio tarda hasta 30 segundos en verse. Si R2
no responde, el sitio queda abierto.

El estado y los textos son dos objetos del mismo bucket
(`ruben-manassero/maintenance-status.json` y `maintenance-content.json`), que se
crean al guardar por primera vez. El control está en
`src/entry.cloudflare-pages.tsx`, así que no actúa en `pnpm dev`: para probarlo,
usá `pnpm build && pnpm serve --host localhost:8787`. Sin `--host`, el servidor
local toma el dominio de `wrangler.jsonc` y redirige al sitio real. Los tests corren con `pnpm test`.
