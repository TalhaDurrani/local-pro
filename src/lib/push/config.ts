import "server-only";
export function pushConfig() {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY?.trim();
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY?.trim();
  const subject = process.env.WEB_PUSH_SUBJECT?.trim();
  // Require scheduler credential too: never advertise background delivery without dispatcher access configured.
  const schedulerSecret = process.env.CRON_SECRET?.trim();
  if (!publicKey || !privateKey || !subject || !schedulerSecret || schedulerSecret.length < 32) return null;
  if (!/^mailto:[^\s@]+@[^\s@]+$|^https:\/\//.test(subject)) return null;
  if (!/^[A-Za-z0-9_-]{87}$/.test(publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return null;
  return { publicKey,privateKey,subject,schedulerSecret };
}
