import { getFirebaseAdmin } from "../../../../src/lib/firebaseAdmin";
import { deleteFamilyGroup, GroupDeletionError } from "../../../../src/services/deleteFamilyGroup";
import { administerMember, memberActions } from "../../../../src/services/groupAdministration";

export const runtime = "nodejs";

async function handle(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return Response.json({ code: "unauthenticated" }, { status: 401 });

  try {
    const { auth, db } = getFirebaseAdmin();
    const actor = await auth.verifyIdToken(token, true);
    const { groupId } = await params;
    const body = await request.json().catch(() => null);
    if (request.method === "DELETE") {
      if (typeof body?.name !== "string") return Response.json({ code: "name-mismatch" }, { status: 400 });
      await deleteFamilyGroup(db, actor, groupId, body.name);
    } else {
      if (!memberActions.includes(body?.action) || typeof body?.memberId !== "string") {
        return Response.json({ code: "invalid-request" }, { status: 400 });
      }
      await administerMember(db, actor, groupId, body.action, body.memberId);
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof GroupDeletionError) {
      return Response.json({ code: error.code }, { status: error.status });
    }
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found"].includes(String(code))) {
      return Response.json({ code: "unauthenticated" }, { status: 401 });
    }
    console.error("Group administration failed", typeof code === "string" ? code : "unknown");
    return Response.json({ code: "unavailable" }, { status: 503 });
  }
}

export const DELETE = handle;
export const PATCH = handle;
