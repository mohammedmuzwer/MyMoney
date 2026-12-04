import { useSyncExternalStore } from "react";

/**
 * Light or dark. "system" follows the phone or computer's own setting; light
 * and dark are a choice saved on this device (Settings → Appearance, or the
 * sun/moon button in the sidebar). The colours themselves are in index.css
 * under :root and :root[data-theme="dark"]. index.html applies the saved
 * choice before anything draws, so the page never flashes the other theme.
 */
export type ThemeChoice = "system" | "light" | "dark";

const KEY = "mm-theme"; // same key as the script in index.html
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

const readSaved = (): ThemeChoice => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system"; // storage blocked (private window): just follow the device
  }
};

let choice: ThemeChoice = readSaved();

const resolve = (c: ThemeChoice) => c === "dark" || (c === "system" && darkQuery.matches);

/** Put the theme on the page, and on the browser's bar and built-in controls. */
function apply() {
  const dark = resolve(choice);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b0d12" : "#f6f2ea");
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", dark ? "dark" : "light");
  listeners.forEach((l) => l());
}

export function setThemeChoice(next: ThemeChoice) {
  choice = next;
  try {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // Not saved, but still applies until the page is closed.
  }
  apply();
}

// Follow the device when it switches (on "system"), and other open tabs.
darkQuery.addEventListener("change", apply);
window.addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  choice = readSaved();
  apply();
});
apply();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => `${choice}|${resolve(choice) ? "dark" : "light"}`;

/** The saved choice and the theme showing now, kept up to date. */
export function useTheme() {
  const [current, showing] = useSyncExternalStore(subscribe, snapshot).split("|") as [ThemeChoice, "light" | "dark"];
  return { choice: current, dark: showing === "dark", setChoice: setThemeChoice };
}
