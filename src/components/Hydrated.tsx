"use client";
import { useEffect } from "react";

/** Marks the document once React has taken over, so scripted checks (and styles, if ever needed) can tell
 *  a server-rendered page that is not interactive yet from one that is. Renders nothing. */
export function Hydrated() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "1";
  }, []);
  return null;
}
