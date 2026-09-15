export const POPUP_REVISION_KEY = "ruben-manassero-home-popup";

export type PopupFrequency = "session" | "daily" | "always";

export type HomePopupConfig = {
  enabled: boolean;
  title: string;
  body: string;
  imageUrl: string;
  imageAlt: string;
  buttonLabel: string;
  buttonUrl: string;
  delaySeconds: number;
  frequency: PopupFrequency;
  startsAt: string;
  endsAt: string;
};

export type PopupSnapshot = {
  draft: HomePopupConfig;
  published: HomePopupConfig;
  revision: number;
  publishedRevision: number;
};

export type PopupVisitState = {
  seenThisSession: boolean;
  lastSeenAt: number;
};

export type HomePopupValidation =
  | { config: HomePopupConfig; error: null }
  | { config: null; error: string };

export const defaultHomePopup = (): HomePopupConfig => ({
  enabled: false,
  title: "Una atención pensada para vos",
  body: "Conocé las novedades y modalidades de atención del Dr. Rubén Manassero.",
  imageUrl: "",
  imageAlt: "",
  buttonLabel: "Ver contacto",
  buttonUrl: "/#contacto",
  delaySeconds: 3,
  frequency: "session",
  startsAt: "",
  endsAt: "",
});

export const emptyPopupSnapshot = (): PopupSnapshot => ({
  draft: defaultHomePopup(),
  published: defaultHomePopup(),
  revision: 0,
  publishedRevision: 0,
});

const boundedText = (
  value: unknown,
  maximum: number,
  required = false,
): string | null => {
  if (typeof value !== "string") return required ? null : "";
  const text = value.trim();
  return text.length <= maximum && (!required || text.length > 0) ? text : null;
};

export const safeUrl = (value: unknown, allowRelative = false): string | null => {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text) return "";
  if (
    text.length > 2048 ||
    /[\s\\]/.test(text) ||
    Array.from(text).some((character) => character.charCodeAt(0) < 32)
  )
    return null;
  if (allowRelative && /^\/(?!\/)/.test(text)) return text;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
};

const parseDate = (value: unknown): string | null => {
  if (value === "") return "";
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(
      value,
    )
  )
    return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
};

const parseNonnegativeInteger = (value: unknown, maximum: number): number | null => {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^\d+$/.test(value))
  )
    return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 && number <= maximum
    ? number
    : null;
};

const invalidPopup = (error: string): HomePopupValidation => ({
  config: null,
  error,
});

export const validateHomePopup = (value: unknown): HomePopupValidation => {
  if (!value || typeof value !== "object")
    return invalidPopup("Los datos del popup no son válidos.");
  const input = value as Record<string, unknown>;
  const title = boundedText(input.title, 120, true);
  const body = boundedText(input.body, 1200);
  const imageUrl = safeUrl(input.imageUrl, true);
  const imageAlt = boundedText(input.imageAlt, 240);
  const buttonLabel = boundedText(input.buttonLabel, 60);
  const buttonUrl = safeUrl(input.buttonUrl, true);
  const delaySeconds = parseNonnegativeInteger(input.delaySeconds, 60);
  const startsAt = parseDate(input.startsAt);
  const endsAt = parseDate(input.endsAt);

  if (typeof input.enabled !== "boolean")
    return invalidPopup("Elegí si el popup se muestra en el inicio.");
  if (!title) return invalidPopup("Completá el título (hasta 120 caracteres).");
  if (body === null)
    return invalidPopup("El mensaje puede tener hasta 1200 caracteres.");
  if (imageUrl === null)
    return invalidPopup(
      "La URL de la imagen debe empezar con https:// o con /.",
    );
  if (imageAlt === null)
    return invalidPopup(
      "La descripción de la imagen puede tener hasta 240 caracteres.",
    );
  if (imageUrl && !imageAlt)
    return invalidPopup("Agregá una descripción de la imagen.");
  if (buttonLabel === null)
    return invalidPopup("El texto del botón puede tener hasta 60 caracteres.");
  if (buttonUrl === null)
    return invalidPopup(
      "El destino del botón debe empezar con https:// o con /.",
    );
  if (Boolean(buttonLabel) !== Boolean(buttonUrl))
    return invalidPopup(
      "Completá el texto y el destino del botón, o dejá ambos vacíos para ocultarlo.",
    );
  if (delaySeconds === null)
    return invalidPopup("La demora debe ser un número entero entre 0 y 60.");
  if (!["session", "daily", "always"].includes(String(input.frequency)))
    return invalidPopup("Elegí con qué frecuencia se muestra el popup.");
  if (startsAt === null || endsAt === null)
    return invalidPopup("Revisá las fechas de publicación.");
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt))
    return invalidPopup("La fecha «Hasta» debe ser posterior a la fecha «Desde».");

  return {
    config: {
      enabled: input.enabled,
      title,
      body,
      imageUrl,
      imageAlt,
      buttonLabel,
      buttonUrl,
      delaySeconds,
      frequency: input.frequency as PopupFrequency,
      startsAt,
      endsAt,
    },
    error: null,
  };
};

export const parseHomePopup = (value: unknown): HomePopupConfig | null =>
  validateHomePopup(value).config;

export const isPopupScheduledNow = (
  config: HomePopupConfig,
  now = Date.now(),
): boolean =>
  config.enabled &&
  (!config.startsAt || Date.parse(config.startsAt) <= now) &&
  (!config.endsAt || Date.parse(config.endsAt) > now);

export const shouldShowPopup = (
  config: HomePopupConfig,
  visit: PopupVisitState,
  now = Date.now(),
): boolean => {
  if (!isPopupScheduledNow(config, now)) return false;
  if (config.frequency === "session") return !visit.seenThisSession;
  if (config.frequency === "daily") return now - visit.lastSeenAt >= 86_400_000;
  return true;
};

export const popupImageExtension = (
  contentType: string,
): "avif" | "jpg" | "png" | "webp" | null => {
  switch (contentType) {
    case "image/avif":
      return "avif";
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
};

export const MAX_POPUP_IMAGE_BYTES = 8 * 1024 * 1024;
export const POPUP_IMAGE_TYPES = [
  "image/avif",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
