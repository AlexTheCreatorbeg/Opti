import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import OptiClient from "@/components/OptiClient";
import { AUTH_COOKIE, mayJoin, ownerEmail, sessionEmail } from "@/lib/auth";
import { findUser } from "@/lib/notion";

export default async function Home() {
  const email = sessionEmail((await cookies()).get(AUTH_COOKIE)?.value) || "";
  // Someone the owner took off the invite list is sent back to the login screen.
  if (email && !mayJoin(email)) {
    const still = await findUser(email).then((u) => !!u, () => true);
    if (!still) redirect("/login?err=invite&gone=1");
  }
  return <OptiClient email={email} owner={!email || email === ownerEmail()} />;
}
