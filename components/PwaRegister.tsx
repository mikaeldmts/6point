"use client";

import { useEffect } from "react";

export default function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    const timer = setTimeout(() => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // instalação manual continua funcionando sem SW
      });
    }, 1200);

    return () => clearTimeout(timer);
  }, []);

  return null;
}
