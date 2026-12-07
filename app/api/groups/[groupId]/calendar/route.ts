import { getFirebaseAdmin } from "../../../../../src/lib/firebaseAdmin";
import { writeCalendar } from "../../../../../src/services/sharedCalendar";
import { GroupDeletionError } from "../../../../../src/services/deleteFamilyGroup";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return Response.json({ code: "unauthenticated" }, { status: 401 });
  try {
    const { auth, db } = getFirebaseAdmin();
    const actor = await auth.verifyIdToken(token, true);
    const body = await request.json().catch(() => null);
    if (!body || !body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
      return Response.json({ code: "invalid-fields" }, { status: 400 });
    }
    const { groupId } = await params;
    const id = await writeCalendar(db, actor, groupId, body.resource, body.action, body.id, body.data);
    if (body.resource === "events" && body.action === "delete" && body.data.scope) {
      console.info("calendar.series.delete", { groupId, id, scope: body.data.scope, actor: actor.uid });
    }
    return Response.json({ id });
  } catch (error) {
    if (error instanceof GroupDeletionError) return Response.json({ code: error.code }, { status: error.status });
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found"].includes(code)) {
      return Response.json({ code: "unauthenticated" }, { status: 401 });
    }
    return Response.json({ code: "unavailable" }, { status: 503 });
  }
}
