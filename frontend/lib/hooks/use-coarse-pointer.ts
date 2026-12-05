"use client";

import { useSyncExternalStore } from "react";

function subscribeCoarsePointer(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia("(pointer: coarse)");
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getCoarsePointerSnapshot() {
  if (typeof window === "undefined") return false;
  // Primary pointer only: touch-capable laptops (primary pointer = mouse/trackpad)
  // should get the desktop "Browse Files" flow, not the phone camera flow.
  return window.matchMedia("(pointer: coarse)").matches;
}

function getCoarsePointerServerSnapshot() {
  return false;
}

/**
 * Returns true when the device's primary pointer is coarse (touchscreen phone/tablet),
 * keeping touch-capable laptops on the desktop file/camera flow.
 */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribeCoarsePointer,
    getCoarsePointerSnapshot,
    getCoarsePointerServerSnapshot
  );
}
