import { createHmac, timingSafeEqual } from "node:crypto";

// Opti's lock: one password from OPTI_PASSWORD, remembered per device in a cookie.

export const AUTH_COOKIE = "opti_auth";
// Trimmed, so a space or line break pasted along with it doesn't lock you out.
export const password = () => (process.env.OPTI_PASSWORD || "").trim();

// The cookie holds a hash of the password, never the password itself,
// so changing OPTI_PASSWORD logs every device out.
export const authToken = (pw: string) => createHmac("sha256", pw).update("opti-login-v1").digest("hex");

export function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
