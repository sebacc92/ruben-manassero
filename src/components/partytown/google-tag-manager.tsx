import { component$, isDev } from "@builder.io/qwik";
import { useLocation } from "@builder.io/qwik-city";
import { QwikPartytown } from "./partytown";

/** Contenedor de Google Tag Manager. Es un ID público, no un secreto. */
const GTM_ID = "GTM-PR6DH3FK";

/** Rutas privadas que no se miden: el panel y su login. */
const UNTRACKED_PREFIXES = ["/admin", "/login"];

/** No se mide en desarrollo ni en las rutas privadas. */
const useShouldTrack = (): boolean => {
  const { pathname } = useLocation().url;
  return (
    !isDev && !UNTRACKED_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
};

/** Va en el <head>: carga GTM dentro del worker de Partytown. */
export const GoogleTagManager = component$(() => {
  const shouldTrack = useShouldTrack();
  if (!shouldTrack) return null;

  return (
    <>
      <QwikPartytown forward={["dataLayer.push"]} />
      <script
        type="text/partytown"
        dangerouslySetInnerHTML={`
          (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer','${GTM_ID}');
        `}
      />
    </>
  );
});

/** Va al inicio del <body>: respaldo para navegadores sin JavaScript. */
export const GoogleTagManagerNoScript = component$(() => {
  const shouldTrack = useShouldTrack();
  if (!shouldTrack) return null;

  return (
    <noscript>
      <iframe
        src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
        height="0"
        width="0"
        style="display:none;visibility:hidden"
      />
    </noscript>
  );
});
