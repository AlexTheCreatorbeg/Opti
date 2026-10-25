"use client";

import { useEffect, useRef, useState } from "react";

// Two-tap confirm: the first tap arms for 4 seconds, the second one acts.
export function useArmed(ms = 4000): [boolean, () => void] {
  const [armed, setArmed] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  const arm = () => {
    setArmed(true);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setArmed(false), ms);
  };
  return [armed, arm];
}
