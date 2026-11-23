"use client";

import dynamic from "next/dynamic";
import { claimDevice } from "@/lib/storage";

// Opti keeps its state in this browser's storage, so it renders client-side only.
// Before it reads that storage, the device is handed to whoever is logged in now.
const Opti = dynamic(() => import("./Opti"), { ssr: false });

// email: the account logged in ("" locally without accounts). owner: it's the owner's
// account, which also sees the Dev log.
export default function OptiClient({ email, owner }: { email: string; owner: boolean }) {
  if (typeof window !== "undefined") claimDevice(email);
  return <Opti email={email} owner={owner} />;
}
