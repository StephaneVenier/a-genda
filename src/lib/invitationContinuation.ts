const key = "a-genda:pending-invitation";
const lifetime = 60 * 60 * 1000;

export function rememberInvitation(secret: string, storage = sessionStorage, now = Date.now()) {
  storage.setItem(key, JSON.stringify({ secret, until: now + lifetime }));
}

export function pendingInvitation(storage?: Storage, now = Date.now()): string | null {
  try {
    const target = storage ?? sessionStorage;
    const value = JSON.parse(target.getItem(key) ?? "null");
    if (typeof value?.secret === "string" && value.secret.length <= 128 && value.until > now) return value.secret;
    target.removeItem(key);
  } catch {
    return null;
  }
  return null;
}

export function forgetInvitation(storage = sessionStorage) {
  storage.removeItem(key);
}

export function afterAuthentication(storage?: Storage) {
  return pendingInvitation(storage) ? "/invitation" : "/";
}
