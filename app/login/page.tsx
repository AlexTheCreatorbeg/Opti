import type { Metadata } from "next";

export const metadata: Metadata = { title: "Opti · Log in" };

// A plain form, so logging in works even before any script has loaded.
export default async function Login({ searchParams }: PageProps<"/login">) {
  const { wrong } = await searchParams;
  return (
    <div className="wrap">
      <form className="card login" method="post" action="/api/login">
        <div className="brand"><div className="logo" aria-hidden="true">O</div><b>Opti</b></div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="lbl" htmlFor="pw">Password</label>
          <input className="field" id="pw" name="password" type="password" autoComplete="current-password" required autoFocus />
        </div>
        {wrong && <div className="msg bad" role="alert">Wrong password. Try again.</div>}
        <button className="btn" type="submit">Log in</button>
      </form>
    </div>
  );
}
