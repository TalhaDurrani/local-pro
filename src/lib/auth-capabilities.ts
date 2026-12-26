export type AuthCapabilities = {
  available: boolean;
  phoneVerification: boolean;
  emailConfirmation: boolean;
};

// Only capability flags are returned. Never expose an Auth provider's response.
export async function readAuthCapabilities(): Promise<AuthCapabilities> {
  const unavailable = { available: false, phoneVerification: false, emailConfirmation: false };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return unavailable;
  try {
    const response = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: key }, redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return unavailable;
    const settings = await response.json();
    return {
      available: true,
      phoneVerification: settings.external?.phone === true && settings.phone_autoconfirm !== true,
      emailConfirmation: settings.external?.email === true && settings.mailer_autoconfirm === false,
    };
  } catch { return unavailable; }
}
