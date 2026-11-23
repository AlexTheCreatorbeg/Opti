import type { Metadata } from "next";
import Logo from "@/components/Logo";

export const metadata: Metadata = { title: "Opti · Log in" };

const ERRORS: Record<string, string> = {
  wrong: "Wrong email or password. Try again.",
  email: "That doesn't look like an email address.",
  short: "The password needs at least 8 characters.",
  invite: "This email isn't invited to Opti yet. Ask the owner to add it.",
  taken: "There's already an account with this email. Log in instead.",
  down: "Opti can't reach its accounts right now. Try again in a minute.",
};

// Plain forms, so logging in works even before any script has loaded.
// ?new=1 shows Create account instead of Log in.
export default async function Login({ searchParams }: PageProps<"/login">) {
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";
  const signup = one(q.new) === "1";
  const err = ERRORS[one(q.err)];
  const email = one(q.email).slice(0, 200);
  return (
    <div className="wrap">
      <form className="card login" method="post" action={signup ? "/api/signup" : "/api/login"}>
        <Logo />
        <h1 className="logintitle">{signup ? "Create your account" : "Log in"}</h1>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="lbl" htmlFor="em">Email</label>
          <input className="field" id="em" name="email" type="email" autoComplete="email" defaultValue={email} required autoFocus={!email} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="lbl" htmlFor="pw">Password</label>
          <input className="field" id="pw" name="password" type="password" autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? 8 : undefined} required autoFocus={!!email} />
          {signup && <span className="note">At least 8 characters.</span>}
        </div>
        {err && <div className="msg bad" role="alert">{err}</div>}
        <button className="btn" type="submit">{signup ? "Create account" : "Log in"}</button>
        <p className="note" style={{ textAlign: "center", margin: 0 }}>
          {signup ? "Already have an account? " : "New to Opti? "}
          <a href={signup ? "/login" : "/login?new=1"}>{signup ? "Log in" : "Create an account"}</a>
        </p>
      </form>
    </div>
  );
}
