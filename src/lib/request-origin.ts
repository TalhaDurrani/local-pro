// Same-origin CSRF guard using the routed Host header, rather than Next's
// internal standalone/proxy URL (which can normalize localhost differently).
// No trust in client-supplied X-Forwarded-Host or X-Forwarded-Proto.
export function publicRequestOrigin(request: Request): string | null {
 try {
  const internal = new URL(request.url);
  const host = request.headers.get("host") || internal.host;
  if (!/^(?:\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::[0-9]{1,5})?$/i.test(host)) return null;
  const parsed = new URL("https://" + host);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  return local && internal.protocol === "http:" ? new URL("http://" + host).origin : parsed.origin;
 } catch { return null; }
}
export function isSameOriginMutation(request: Request): boolean {
 const expected = publicRequestOrigin(request);
 return !!expected && request.headers.get("origin") === expected;
}
