"use client";

import dynamic from "next/dynamic";

// Opti keeps its state in this browser's storage, so it renders client-side only.
const Opti = dynamic(() => import("./Opti"), { ssr: false });

export default function OptiClient() {
  return <Opti />;
}
