import { BetterAuthError } from "better-auth";

export interface ThemeOptions {
  /**
   * Hex color of charts, links, focus outlines and primary buttons, such as
   * `#7c3aed`.
   */
  accent?: string;
  /** Image shown next to the title: a path in your app or an https URL. */
  logo?: string;
  /**
   * Corner radius in pixels, from 0 to 12.
   * @default 0
   */
  radius?: number;
  /**
   * Color mode on the first visit. Each admin can switch it.
   * @default "system"
   */
  defaultMode?: "light" | "dark" | "system";
}

const MODES = ["light", "dark", "system"];

export function validateTheme(theme: ThemeOptions | undefined) {
  if (theme === undefined) return;
  const fail = (message: string) => {
    throw new BetterAuthError(`adminDashboard: ${message}`);
  };
  if (typeof theme !== "object" || theme === null) {
    fail("theme must be an object");
  }
  const { accent, logo, radius, defaultMode } = theme;
  if (
    accent !== undefined &&
    !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(accent))
  ) {
    fail('theme.accent must be a hex color such as "#7c3aed"');
  }
  if (
    logo !== undefined &&
    !/^(https:\/\/|\/(?![/\\]))/.test(String(logo))
  ) {
    fail('theme.logo must be a path such as "/logo.svg" or an https URL');
  }
  if (
    radius !== undefined &&
    !(typeof radius === "number" && radius >= 0 && radius <= 12)
  ) {
    fail("theme.radius must be a number from 0 to 12");
  }
  if (defaultMode !== undefined && !MODES.includes(defaultMode)) {
    fail('theme.defaultMode must be "light", "dark" or "system"');
  }
}
