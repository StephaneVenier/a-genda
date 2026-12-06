import { getFirebaseAdmin } from "../../../src/lib/firebaseAdmin";
import { InvitationError, manageInvitations, redeemInvitation } from "../../../src/services/invitations";

export const runtime = "nodejs";
const response = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return response({ code: "unauthenticated" }, 401);
  try {
    const { auth, db } = getFirebaseAdmin();
    const actor = await auth.verifyIdToken(token, true);
    const body = await request.json().catch(() => null);
    if (body?.action === "inspect" || body?.action === "accept") {
      if (typeof body.secret !== "string" || body.secret.length > 128) return response({ code: "invalid" }, 400);
      return response(await redeemInvitation(db, actor, body.secret.trim(), body.action === "accept"));
    }
    if (!["list", "create", "revoke"].includes(body?.action) ||
        typeof body.groupId !== "string" || !/^[A-Za-z0-9]{20}$/.test(body.groupId) ||
        (body.action === "revoke" && (typeof body.id !== "string" || !/^[A-Za-z0-9]{20}$/.test(body.id)))) {
      return response({ code: "invalid" }, 400);
    }
    return response(await manageInvitations(db, actor, body.groupId, body.action, body.id));
  } catch (error) {
    if (error instanceof InvitationError) return response({ code: error.code }, error.status);
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found"].includes(code)) {
      return response({ code: "unauthenticated" }, 401);
    }
    return response({ code: "unavailable" }, 503);
  }
}
