import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

// Opti's accounts: each person logs in with their own email and password.
// The browser keeps a signed cookie that says which email is logged in.

export const AUTH_COOKIE = "opti_session";
const DAYS = 365;
export const SESSION_MAX_AGE = 60 * 60 * 24 * DAYS;

// Signs the login cookie. AUTH_SECRET if it's set, otherwise a key made from NOTION_TOKEN,
// so Opti needs no extra setting. Changing either logs every device out.
function secret() {
  const s = (process.env.AUTH_SECRET || "").trim() || (process.env.NOTION_TOKEN || "").trim();
  return s ? createHmac("sha256", s).update("opti-session-v1").digest() : null;
}

// Lower case, without spaces or quotes pasted along with it.
export const cleanEmail = (s: unknown) => String(s || "").trim().replace(/^["'<\s]+|["'>\s]+$/g, "").toLowerCase();
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The owner's account (OPTI_OWNER_EMAIL) also sees everything saved before accounts existed.
export const ownerEmail = () => cleanEmail(process.env.OPTI_OWNER_EMAIL);

// The chosen emails that may use Opti: the owner plus OPTI_SIGNUP (emails split by commas,
// or "open" for anyone).
const signupRule = () => (process.env.OPTI_SIGNUP || "").trim().replace(/^["']|["']$/g, "");
export const invited = () => [ownerEmail(), ...signupRule().split(/[,\s;]+/).map(cleanEmail)].filter((e) => EMAIL_RE.test(e));
export const nobodyInvited = () => signupRule().toLowerCase() !== "open" && invited().length === 0;

export function mayJoin(email: string) {
  if (signupRule().toLowerCase() === "open") return true;
  return !!email && invited().includes(email);
}

// One shared password for every chosen email (OPTI_PASSWORD). When it's set, Opti
// checks only that, and keeps no password per account.
export const sharedPassword = () => (process.env.OPTI_PASSWORD || "").trim();

const sign = (key: Buffer, data: string) => createHmac("sha256", key).update(data).digest("base64url");

export function sessionToken(email: string): string | null {
  const key = secret();
  if (!key) return null;
  const data = Buffer.from(email).toString("base64url") + "." + (Date.now() + SESSION_MAX_AGE * 1000).toString(36);
  return data + "." + sign(key, data);
}

// The email in a login cookie, or null when the cookie is missing, changed or too old.
export function sessionEmail(token: string | undefined | null): string | null {
  const key = secret();
  if (!key || !token) return null;
  const [e, exp, sig] = token.split(".");
  if (!e || !exp || !sig || !sameText(sig, sign(key, e + "." + exp))) return null;
  if (parseInt(exp, 36) < Date.now()) return null;
  const email = Buffer.from(e, "base64url").toString();
  return EMAIL_RE.test(email) ? email : null;
}

export function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Passwords are stored only as a salted scrypt hash: "scrypt$salt$hash".
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function checkPassword(pw: string, stored: string) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const got = await scrypt(pw, Buffer.from(salt, "base64url"), 32);
  return sameText(got.toString("base64url"), hash);
}

export const cookieOptions = (url: URL) => ({
  httpOnly: true,
  secure: url.protocol === "https:",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE,
});
