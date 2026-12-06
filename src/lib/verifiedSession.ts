import type { User } from "firebase/auth";

export type VerificationStatus = "signed-out" | "unverified" | "stale" | "verified";

export async function verifySession(
  user: Pick<User, "emailVerified" | "reload" | "getIdTokenResult">,
  refresh = false,
): Promise<VerificationStatus> {
  try {
    if (refresh) await user.reload();
    if (!user.emailVerified) return "unverified";
    let result = await user.getIdTokenResult(refresh);
    if (!refresh && result.claims.email_verified !== true) {
      result = await user.getIdTokenResult(true);
    }
    return result.claims.email_verified === true ? "verified" : "stale";
  } catch {
    return "stale";
  }
}
