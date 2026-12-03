/**
 * Public Web Push configuration. The VAPID public key is safe to send to the
 * browser; the private key lives only in server environment variables.
 */
const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();

export const VAPID_PUBLIC_KEY = publicKey;
export const isPushPublicConfigured = publicKey.length > 20;
