import PocketBase from "pocketbase";

export const GUEST_SESSION_TTL_SECONDS = 8 * 60 * 60;
const textEncoder = new TextEncoder();

interface GuestSession {
  revisionId: string;
  shareLinkId: string;
  email: string;
  expires: number;
}

function getServerPocketBaseCredentials() {
  const email = process.env.POCKETBASE_SUPERUSER_EMAIL || process.env.VITE_SUPERADMIN_EMAIL;
  const password = process.env.POCKETBASE_SUPERUSER_PASSWORD || process.env.VITE_SUPERADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error("PocketBase superuser credentials are not configured on the server.");
  }
  return { email, password };
}

export function createServerPocketBase() {
  getServerPocketBaseCredentials();
  return new PocketBase(import.meta.env.VITE_POCKETBASE_URL);
}

export async function authenticateServerPocketBase(serverPb: PocketBase) {
  const { email, password } = getServerPocketBaseCredentials();
  await serverPb.admins.authWithPassword(email, password, { requestKey: null });
}

function guestSessionSecret() {
  return process.env.GUEST_SESSION_SECRET;
}

export function encodeBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export async function guestSessionKey() {
  const secret = guestSessionSecret();
  if (!secret || secret.length < 32) {
    throw new Error("GUEST_SESSION_SECRET must contain at least 32 characters and be configured on the server.");
  }
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export function guestCookieName(revisionId: string, shareLinkId: string) {
  return `avlokan_guest_${revisionId}_${shareLinkId}`;
}

export function readCookie(request: Request, name: string) {
  const entry = request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return entry?.slice(name.length + 1);
}

export async function signGuestSession(session: GuestSession) {
  const payload = encodeBase64Url(textEncoder.encode(JSON.stringify(session)));
  const signature = await crypto.subtle.sign("HMAC", await guestSessionKey(), textEncoder.encode(payload));
  return `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function verifyGuestSession(value: string | undefined, expected: Pick<GuestSession, "revisionId" | "shareLinkId">) {
  if (!value || value.length > 4096) return null;
  try {
    const [payload, encodedSignature, extra] = value.split(".");
    if (!payload || !encodedSignature || extra !== undefined) return null;
    const valid = await crypto.subtle.verify(
      "HMAC",
      await guestSessionKey(),
      decodeBase64Url(encodedSignature),
      textEncoder.encode(payload)
    );
    if (!valid) return null;

    const session = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as GuestSession;
    if (
      session.revisionId !== expected.revisionId ||
      session.shareLinkId !== expected.shareLinkId ||
      !session.email ||
      !Number.isFinite(session.expires) ||
      Date.now() >= session.expires
    ) return null;
    return session;
  } catch {
    return null;
  }
}
