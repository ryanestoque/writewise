"use client";

import { useCallback, useSyncExternalStore } from "react";

const SHORTCUTS_STORAGE_KEY = "writewise.submission.keyboardShortcuts";
const SHORTCUTS_CHANGE_EVENT = "writewise:keyboard-shortcuts-change";

/**
 * Returns true when a modal dialog, confirmation alert, or dropdown menu is
 * currently open in the DOM so page-level shortcuts do not hijack overlay input.
 */
export function isBlockingOverlayOpen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]'
    )
  );
}

function getKeyboardShortcutsSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SHORTCUTS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function getKeyboardShortcutsServerSnapshot(): boolean {
  return true;
}

function subscribeKeyboardShortcuts(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SHORTCUTS_STORAGE_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(SHORTCUTS_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(SHORTCUTS_CHANGE_EVENT, onStoreChange);
  };
}

export function setKeyboardShortcutsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SHORTCUTS_STORAGE_KEY, String(enabled));
  } catch {
    // ignore storage errors in private browsing
  }
  window.dispatchEvent(new Event(SHORTCUTS_CHANGE_EVENT));
}

/**
 * Reactive toggle for single-character submission review shortcuts (WCAG 2.1.4).
 */
export function useKeyboardShortcutsEnabled(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(
    subscribeKeyboardShortcuts,
    getKeyboardShortcutsSnapshot,
    getKeyboardShortcutsServerSnapshot
  );
  const setEnabled = useCallback((next: boolean) => {
    setKeyboardShortcutsEnabled(next);
  }, []);
  return [enabled, setEnabled];
}
