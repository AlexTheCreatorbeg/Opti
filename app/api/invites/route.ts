import { EMAIL_RE, cleanEmail, invited, ownerEmail } from "@/lib/auth";
import { addInvite, listInvites, notionFail, removeInvite } from "@/lib/notion";
import { me } from "@/lib/session";

// The emails that may log in. Only the owner can see or change the list.
// GET lists them, POST {email} adds one, DELETE {email} takes one off.
// Emails set in Vercel (OPTI_OWNER_EMAIL, OPTI_SIGNUP) are shown but can only be changed there.

async function ownerOnly() {
  const u = await me();
  return u.owner ? null : Response.json({ code: "forbidden", error: "Only Opti's owner can invite people." }, { status: 403 });
}

async function list() {
  const fixed = invited();
  const added = (await listInvites()).filter((e) => !fixed.includes(e));
  return { emails: [...fixed.map((email) => ({ email, fixed: true, owner: email === ownerEmail() })), ...added.map((email) => ({ email, fixed: false, owner: false }))] };
}

export async function GET() {
  try {
    return (await ownerOnly()) || Response.json(await list());
  } catch (e) {
    return notionFail(e, "Reading the invite list");
  }
}

async function emailOf(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = cleanEmail(b.email);
  return EMAIL_RE.test(email) && email.length <= 200 ? email : null;
}

export async function POST(req: Request) {
  try {
    const no = await ownerOnly();
    if (no) return no;
    const email = await emailOf(req);
    if (!email) return Response.json({ code: "bad_request", error: "That doesn't look like an email address." }, { status: 400 });
    await addInvite(email);
    return Response.json(await list());
  } catch (e) {
    return notionFail(e, "Saving the invite");
  }
}

export async function DELETE(req: Request) {
  try {
    const no = await ownerOnly();
    if (no) return no;
    const email = await emailOf(req);
    if (!email) return Response.json({ code: "bad_request" }, { status: 400 });
    if (invited().includes(email)) return Response.json({ code: "bad_request", error: "This email is set in Vercel. Change it there." }, { status: 400 });
    await removeInvite(email);
    return Response.json(await list());
  } catch (e) {
    return notionFail(e, "Removing the invite");
  }
}
