import { useSyncExternalStore } from "react";
import { config } from "./config";

export type Mode = "light" | "dark" | "system";

const STORAGE_KEY = "better-auth-admin-mode";
const LIGHT_BACKGROUND = "#ffffff";
const DARK_BACKGROUND = "#0a0a0a";
/** WCAG minimum for charts, icons and outlines. */
const MIN_CONTRAST = 3;

function toRgb(hex: string) {
  const digits = hex.slice(1);
  const full = digits.length === 3 ? digits.replace(/./g, "$&$&") : digits;
  return [0, 2, 4].map((start) => parseInt(full.slice(start, start + 2), 16));
}

function toHex(rgb: number[]) {
  return `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
}

function getLuminance(hex: string) {
  const [red, green, blue] = toRgb(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function getContrast(a: string, b: string) {
  const [low, high] = [getLuminance(a), getLuminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Moves a color toward black or white until it stands out from the page. */
function makeVisible(accent: string, background: string) {
  const target = background === LIGHT_BACKGROUND ? 0 : 255;
  let color = accent;
  for (let step = 1; getContrast(color, background) < MIN_CONTRAST; step++) {
    color = toHex(
      toRgb(accent).map((value) => value + (target - value) * step * 0.05)
    );
  }
  return color;
}

function getTextColor(background: string) {
  return getContrast(background, "#ffffff") >= getContrast(background, "#000000")
    ? "#ffffff"
    : "#000000";
}

function readMode(): Mode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      return stored;
    }
  } catch {
    // Storage can be blocked; the choice then lasts until a reload.
  }
  return config.theme?.defaultMode ?? "system";
}

let mode = readMode();
const listeners = new Set<() => void>();

function applyMode() {
  document.documentElement.dataset.mode = mode;
}

export function setMode(next: Mode) {
  mode = next;
  applyMode();
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // See readMode.
  }
  for (const listener of listeners) listener();
}

export function useMode() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => mode
  );
}

/** Runs once, before the first render. */
export function applyTheme() {
  applyMode();
  const { accent, radius } = config.theme ?? {};
  const root = document.documentElement;
  if (radius !== undefined) root.style.setProperty("--radius", `${radius}px`);
  if (!accent) return;
  const light = makeVisible(accent, LIGHT_BACKGROUND);
  const dark = makeVisible(accent, DARK_BACKGROUND);
  root.dataset.accent = "";
  root.style.setProperty("--brand-light", light);
  root.style.setProperty("--brand-dark", dark);
  root.style.setProperty("--on-brand-light", getTextColor(light));
  root.style.setProperty("--on-brand-dark", getTextColor(dark));
}
