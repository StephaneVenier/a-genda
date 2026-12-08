import { getFirebaseAdmin } from "../../../../../src/lib/firebaseAdmin";
import { writeShopping } from "../../../../../src/services/sharedShopping";
import { importMenuShopping } from "../../../../../src/services/menuShopping";
import { GroupDeletionError } from "../../../../../src/services/deleteFamilyGroup";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return Response.json({ code: "unauthenticated" }, { status: 401 });
  try {
    const { auth, db } = getFirebaseAdmin();
    const actor = await auth.verifyIdToken(token, true);
    const { groupId } = await params;
    const body: unknown = await request.json().catch(() => null);
    if (body && typeof body === "object" && "action" in body && (body.action === "menu-preview" || body.action === "menu-confirm")) {
      return Response.json(await importMenuShopping(db, actor, groupId, body));
    }
    return Response.json(await writeShopping(db, actor, groupId, body));
  } catch (error) {
    if (error instanceof GroupDeletionError) return Response.json({ code: error.code }, { status: error.status });
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found"].includes(code)) {
      return Response.json({ code: "unauthenticated" }, { status: 401 });
    }
    return Response.json({ code: "unavailable" }, { status: 503 });
  }
}
