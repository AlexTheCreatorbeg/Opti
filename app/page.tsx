import { cookies } from "next/headers";
import OptiClient from "@/components/OptiClient";
import { AUTH_COOKIE, ownerEmail, sessionEmail } from "@/lib/auth";

export default async function Home() {
  const email = sessionEmail((await cookies()).get(AUTH_COOKIE)?.value) || "";
  return <OptiClient email={email} owner={!email || email === ownerEmail()} />;
}
