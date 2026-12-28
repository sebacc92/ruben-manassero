import type {
  CookieOptions,
  RequestEventBase,
} from "@builder.io/qwik-city";

export const ADMIN_SESSION_COOKIE = "ruben_manassero_admin";
const SESSION_DAYS = 7;
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,64}$/;
const encoder = new TextEncoder();

type AuthEvent = Pick<RequestEventBase, "cookie" | "env" | "url">;

export type AdminSession = {
  username: string;
};

export type AdminAuthState = {
  configured: boolean;
  session: AdminSession | null;
};

const readAdminConfig = (event: Pick<RequestEventBase, "env">) => ({
  username: event.env.get("ADMIN_USERNAME")?.trim() ?? "",
  password: event.env.get("ADMIN_PASSWORD") ?? "",
  secret: event.env.get("ADMIN_SESSION_SECRET") ?? "",
});

const bytesToBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
};

const base64UrlToBytes = (value: string): Uint8Array | null => {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
};

const importSecret = (secret: string) =>
  crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

const sign = async (payload: string, secret: string): Promise<string> =>
  bytesToBase64Url(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        await importSecret(secret),
        encoder.encode(payload),
      ),
    ),
  );

const sessionOptions = (secure: boolean, expires: Date): CookieOptions => ({
  path: "/",
  httpOnly: true,
  sameSite: "lax",
  secure,
  expires,
  maxAge: [SESSION_DAYS, "days"],
});

const deleteSessionCookie = (event: Pick<AuthEvent, "cookie">) => {
  event.cookie.delete(ADMIN_SESSION_COOKIE, {
    path: "/",
    sameSite: "lax",
  });
};

const safeEqual = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.length !== right.length) return false;
  let result = 0;
  for (let index = 0; index < left.length; index++) {
    result |= left[index] ^ right[index];
  }
  return result === 0;
};

export const isAdminConfigured = (
  event: Pick<RequestEventBase, "env">,
): boolean => {
  const config = readAdminConfig(event);
  return Boolean(
    config.username &&
      config.password.length >= 8 &&
      config.secret.length >= 32 &&
      USERNAME_PATTERN.test(config.username),
  );
};

export const authenticateAdmin = async (
  event: Pick<RequestEventBase, "env">,
  username: string,
  password: string,
): Promise<boolean> => {
  const config = readAdminConfig(event);
  if (!isAdminConfigured(event)) return false;
  const providedUsername = username.trim();
  const hashes = await Promise.all(
    [config.username, providedUsername, config.password, password].map(
      async (value) =>
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", encoder.encode(value)),
        ),
    ),
  );
  return (
    safeEqual(hashes[0], hashes[1]) && safeEqual(hashes[2], hashes[3])
  );
};

export const createAdminSession = async (
  event: AuthEvent,
  username: string,
): Promise<void> => {
  const config = readAdminConfig(event);
  if (!isAdminConfigured(event)) throw new Error("admin_not_configured");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  const payload = username.trim() + "|" + expires.getTime();
  const token = payload + "|" + (await sign(payload, config.secret));
  event.cookie.set(
    ADMIN_SESSION_COOKIE,
    token,
    sessionOptions(event.url.protocol === "https:", expires),
  );
};

/** Valida el valor de la cookie de sesión sin depender del pedido de Qwik. */
export const verifyAdminSession = async (
  event: Pick<RequestEventBase, "env">,
  token: string,
): Promise<AdminSession | null> => {
  if (!isAdminConfigured(event)) return null;
  const parts = token.split("|");
  if (parts.length !== 3) return null;
  const [username, expiresAt, signature] = parts;
  const expires = Number(expiresAt);
  const config = readAdminConfig(event);
  if (
    !USERNAME_PATTERN.test(username) ||
    !Number.isSafeInteger(expires) ||
    expires <= Date.now() ||
    username !== config.username
  ) {
    return null;
  }
  const expected = await sign(username + "|" + expiresAt, config.secret);
  const expectedBytes = base64UrlToBytes(expected);
  const actualBytes = base64UrlToBytes(signature);
  return expectedBytes && actualBytes && safeEqual(expectedBytes, actualBytes)
    ? { username }
    : null;
};

export const getAdminSession = async (
  event: AuthEvent,
): Promise<AdminAuthState> => {
  if (!isAdminConfigured(event)) return { configured: false, session: null };

  const token = event.cookie.get(ADMIN_SESSION_COOKIE)?.value;
  if (!token) return { configured: true, session: null };
  const session = await verifyAdminSession(event, token);
  if (!session) deleteSessionCookie(event);
  return { configured: true, session };
};

export const logoutAdmin = (event: Pick<AuthEvent, "cookie">): void => {
  deleteSessionCookie(event);
};
