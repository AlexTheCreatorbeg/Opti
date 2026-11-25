import type { Metadata } from "next";
import Logo from "@/components/Logo";
import { sharedPassword } from "@/lib/auth";

export const metadata: Metadata = { title: "Opti · Log in" };

const ERRORS: Record<string, string> = {
  wrong: "Wrong password. Try again.",
  email: "That doesn't look like an email address.",
  short: "First login: pick a password with at least 8 characters.",
  invite: "This email isn't on Opti's list. Ask the owner to add it in Settings.",
  setup: "Opti doesn't know its owner yet. In Vercel, set OPTI_OWNER_EMAIL to the owner's email, then Redeploy.",
  down: "Opti can't reach its accounts in Notion right now. Try again in a minute.",
};

// A plain form, so logging in works even before any script has loaded.
export default async function Login({ searchParams }: PageProps<"/login">) {
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";
  const err = ERRORS[one(q.err)];
  const email = one(q.email).slice(0, 200);
  const shared = !!sharedPassword();
  return (
    <div className="wrap">
      <form className="card login" method="post" action="/api/login">
        <Logo />
        <h1 className="logintitle">Log in</h1>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="lbl" htmlFor="em">Email</label>
          <input className="field" id="em" name="email" type="email" autoComplete="email" defaultValue={email} required autoFocus={!email} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="lbl" htmlFor="pw">Password</label>
          <input className="field" id="pw" name="password" type="password" autoComplete="current-password" required autoFocus={!!email} />
          {!shared && <span className="note">First time? Type the password you want to use (8+ characters). From then on only that password works.</span>}
        </div>
        {err && <div className="msg bad" role="alert">{err}</div>}
        <button className="btn" type="submit">Log in</button>
      </form>
    </div>
  );
}
