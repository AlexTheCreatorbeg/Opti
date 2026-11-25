"use client";

import { useEffect, useState } from "react";
import { getJson, postJson } from "@/lib/client";

type Invite = { email: string; fixed: boolean; owner: boolean };

// The owner's list of emails that may log in to Opti. Adding one here is all it takes:
// that person opens Opti, types their email and the password, and they're in.
export default function Invites() {
  const [list, setList] = useState<Invite[] | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  useEffect(() => {
    getJson("/api/invites").then((j) => setList(j.emails), (e) => setMsg({ text: e.message, bad: true }));
  }, []);

  async function run(method: "POST" | "DELETE", em: string, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      const j = await postJson("/api/invites", { email: em }, method);
      setList(j.emails);
      setMsg({ text: done, bad: false });
      if (method === "POST") setEmail("");
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <div>
        <h2>Who can log in</h2>
        <p className="note">Add someone&apos;s email and they can log in to Opti. Each person only sees their own homework and notes.</p>
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (email.trim()) run("POST", email.trim(), `Added ${email.trim()}.`); }}>
        <input className="field" type="email" placeholder="friend@gmail.com" aria-label="Email to invite" value={email} onChange={(e) => setEmail(e.target.value)} style={{ maxWidth: 280 }} />
        <button className="btn sm" type="submit" disabled={busy || !email.trim()}>Add</button>
      </form>
      {list === null && !msg && <p className="note">Loading…</p>}
      {!!list?.length && (
        <ul className="invites">
          {list.map((i) => (
            <li key={i.email}>
              <span>{i.email}</span>
              {i.owner ? <span className="note">you</span> : i.fixed ? <span className="note">set in Vercel</span> : (
                <button className="linkbtn danger" type="button" disabled={busy} onClick={() => run("DELETE", i.email, `Removed ${i.email}.`)}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {msg && <div className={"msg " + (msg.bad ? "bad" : "ok")} role="status">{msg.text}</div>}
    </div>
  );
}
