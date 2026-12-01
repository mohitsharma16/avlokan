import { randomInt } from "node:crypto";
import PocketBase, { BaseAuthStore } from "pocketbase";
import type { ShareLink } from "../types";

export const GUEST_SESSION_TTL_SECONDS = 8 * 60 * 60;
const textEncoder = new TextEncoder();

interface GuestSession {
  revisionId: string;
  shareLinkId: string;
  email: string;
  expires: number;
  verified: true;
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
  return new PocketBase(import.meta.env.VITE_POCKETBASE_URL, new BaseAuthStore());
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

export async function verifyGuestSession(
  value: string | undefined, expected: Pick<GuestSession, "revisionId" | "shareLinkId" | "email">,
) {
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
      session.verified !== true ||
      session.email !== expected.email ||
      !Number.isFinite(session.expires) ||
      Date.now() >= session.expires
    ) return null;
    return session;
  } catch {
    return null;
  }
}

type ActiveInvitation = ShareLink & { recipientEmail: string };

let authenticatedClient: Promise<PocketBase> | undefined;

async function invitationClient() {
  if (authenticatedClient) {
    const current = await authenticatedClient;
    if (current.authStore.isValid) return current;
  }
  const pb = createServerPocketBase();
  authenticatedClient = authenticateServerPocketBase(pb).then(() => pb).catch(error => {
    authenticatedClient = undefined;
    throw error;
  });
  return authenticatedClient;
}

export async function findActiveInvitation(revisionId: string | undefined, token: string | null) {
  if (!revisionId || !token || token.length > 128) return null;
  const serverPb = await invitationClient();
  const shareLink = await serverPb.collection("share_links").getFirstListItem<ShareLink>(
    serverPb.filter("token = {:token}", { token }), { requestKey: null },
  ).catch(error => {
    if (error.status === 401 || error.status === 403) authenticatedClient = undefined;
    if (error.status === 404) return null;
    throw error;
  });
  if (!shareLink?.recipientEmail || shareLink.revoked || shareLink.revisionId !== revisionId ||
    !Number.isFinite(shareLink.expires) || shareLink.expires <= Date.now()) return null;
  return { serverPb, shareLink: shareLink as ActiveInvitation };
}

export function readVerifiedGuest(request: Request, shareLink: ActiveInvitation) {
  const { revisionId, id: shareLinkId, recipientEmail: email } = shareLink;
  return verifyGuestSession(
    readCookie(request, guestCookieName(revisionId, shareLinkId)), { revisionId, shareLinkId, email },
  );
}

export async function verifiedReview(request: Request, id: string | undefined) {
  const invitation = await findActiveInvitation(id, new URL(request.url).searchParams.get("token"));
  if (!invitation || !await readVerifiedGuest(request, invitation.shareLink)) {
    throw new Response(null, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  }
  return invitation;
}

export async function verifyInvitationEmail(serverPb: PocketBase, shareLink: ActiveInvitation, code?: string) {
  const submittedCode = code ?? String(randomInt(100_000_000)).padStart(8, "0");
  const signature = await crypto.subtle.sign(
    "HMAC", await guestSessionKey(),
    textEncoder.encode(`invite-code:${shareLink.id}:${shareLink.recipientEmail}:${submittedCode}`),
  );
  return serverPb.send<{ verified: boolean }>(`/api/avlokan/share-links/${shareLink.id}/verification`, {
    method: "POST",
    body: {
      action: code === undefined ? "send" : "verify",
      code: code === undefined ? submittedCode : undefined,
      hash: encodeBase64Url(new Uint8Array(signature)),
      email: shareLink.recipientEmail,
      revisionId: shareLink.revisionId,
      token: shareLink.token,
    },
    requestKey: null,
  });
}
