// Explicit push-service allowlist avoids turning the dispatcher into a private-network proxy.
const exactHosts = new Set(["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"]);
const allowedDomains = [".push.services.mozilla.com",".push.apple.com",".notify.windows.com"];
export function allowedPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048 || value.length < 15) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && !u.hash &&
      (exactHosts.has(u.hostname) || allowedDomains.some(s => u.hostname.endsWith(s))) &&
      u.pathname.length > 1;
  } catch { return false; }
}
export function parsePushSubscription(input: unknown) {
  if (!input || typeof input !== "object") return null;
  const x = input as {endpoint?: unknown; keys?: {p256dh?:unknown;auth?:unknown};language?:unknown};
  if (!allowedPushEndpoint(x.endpoint) || typeof x.keys?.p256dh !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(x.keys.p256dh) ||
      typeof x.keys.auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(x.keys.auth)) return null;
  // ECDH public key must encode an uncompressed point (first byte 0x04).
  if (Buffer.from(x.keys.p256dh,"base64url")[0] !== 4) return null;
  return { endpoint:x.endpoint,p256dh:x.keys.p256dh,auth:x.keys.auth,language:x.language === "ur" ? "ur" : "en" };
}
export function pushPayload(notificationId: string, language: string) {
  // Never put the service address, phone, financial details, or customer identity on a lock screen.
  return JSON.stringify({title:"ProLocal",body:language==="ur" ? "آپ کے اکاؤنٹ میں نئی اطلاع ہے۔" : "You have a new account update.",tag:"prolocal-"+notificationId,url:"/dashboard#bookings"});
}
export function deliveryOutcome(error: unknown) {
  const status = typeof error==="object" && error!==null && "statusCode" in error ? Number(error.statusCode) : null;
  if (status===404 || status===410) return "expired";
  if (status===400 || status===413) return "dropped";
  return "retry";
}
