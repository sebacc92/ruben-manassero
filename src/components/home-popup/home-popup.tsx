import { $, component$, useSignal, useVisibleTask$ } from "@builder.io/qwik";
import {
  isPopupScheduledNow,
  shouldShowPopup,
  type HomePopupConfig,
  type PopupVisitState,
} from "~/lib/popup";

const seenKey = (revision: number) => "ruben-manassero-home-popup:" + revision;

const readVisit = (revision: number): PopupVisitState => {
  try {
    return {
      seenThisSession: Boolean(sessionStorage.getItem(seenKey(revision))),
      lastSeenAt: Number(localStorage.getItem(seenKey(revision)) || 0),
    };
  } catch {
    return { seenThisSession: false, lastSeenAt: 0 };
  }
};

export const HomePopup = component$<{
  config: HomePopupConfig | null;
  revision: number;
}>(({ config, revision }) => {
  const dialog = useSignal<HTMLDialogElement>();
  const close = $(() => dialog.value?.close());

  // The popup uses browser storage and the native dialog API, so it starts
  // after hydration and never blocks the server-rendered page.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup, track }) => {
      const settings = track(() => config);
      const publication = track(() => revision);
      if (!settings || !shouldShowPopup(settings, readVisit(publication)))
        return;

      // The image is lazy, so a popup that stays hidden never downloads it.
      // Once it will open, load it during the delay so it opens at full size.
      const image = dialog.value?.querySelector("img");
      if (image) image.loading = "eager";

      const key = seenKey(publication);
      const timer = window.setTimeout(() => {
        if (!dialog.value?.isConnected || !isPopupScheduledNow(settings))
          return;
        dialog.value.showModal();
        dialog.value.focus();
        try {
          if (settings.frequency === "session") {
            sessionStorage.setItem(key, String(Date.now()));
          } else if (settings.frequency === "daily") {
            localStorage.setItem(key, String(Date.now()));
          }
        } catch {
          // If storage is blocked, the popup still works for this visit.
        }
      }, settings.delaySeconds * 1000);

      cleanup(() => {
        window.clearTimeout(timer);
        dialog.value?.close();
      });
    },
    { strategy: "document-ready" },
  );

  if (!config) return null;
  return (
    <dialog
      ref={dialog}
      class="home-popup"
      tabIndex={-1}
      aria-labelledby="home-popup-title"
      aria-describedby="home-popup-body"
      onClick$={(event, element) => {
        if (event.target !== element) return;
        const bounds = element.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        ) {
          element.close();
        }
      }}
    >
      {config.imageUrl && (
        <img
          class="home-popup__image"
          src={config.imageUrl}
          alt={config.imageAlt}
          width={640}
          height={400}
          loading="lazy"
          decoding="async"
        />
      )}
      <div class="home-popup__body">
        <button
          class="home-popup__close"
          type="button"
          aria-label="Cerrar anuncio"
          onClick$={close}
        >
          ×
        </button>
        <p class="home-popup__eyebrow">Dr. Rubén Manassero</p>
        <h2 id="home-popup-title">{config.title}</h2>
        <p id="home-popup-body">{config.body}</p>
        {config.buttonLabel && (
          <a
            class="home-popup__button"
            href={config.buttonUrl}
            onClick$={close}
            target={config.buttonUrl.startsWith("http") ? "_blank" : undefined}
            rel={config.buttonUrl.startsWith("http") ? "noreferrer" : undefined}
          >
            {config.buttonLabel}
          </a>
        )}
        <button class="home-popup__dismiss" type="button" onClick$={close}>
          Cerrar
        </button>
      </div>
    </dialog>
  );
});
