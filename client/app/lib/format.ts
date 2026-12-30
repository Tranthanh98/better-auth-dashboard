type DateValue = Date | string;

export function formatDate(date: DateValue) {
  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(date: DateValue) {
  return new Date(date).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** For days and weeks that the server counts in UTC. */
export function formatUtcDay(date: DateValue, withYear = false) {
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear && { year: "numeric" }),
    timeZone: "UTC",
  });
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

export function getCountryName(code: string) {
  try {
    return countryNames.of(code) ?? code;
  } catch {
    return code;
  }
}

export function formatNumber(value: number) {
  return value.toLocaleString("en-US");
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "5 minutes ago", or the date after a week. */
export function formatRelative(date: DateValue) {
  const elapsed = Date.now() - new Date(date).getTime();
  if (elapsed > 7 * 86_400_000) return formatDate(date);
  const formatter = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (elapsed >= size) return formatter.format(-Math.floor(elapsed / size), unit);
  }
  return "Just now";
}

export function plural(count: number, singular: string, many = `${singular}s`) {
  return `${formatNumber(count)} ${count === 1 ? singular : many}`;
}

const PROVIDER_NAMES: Record<string, string> = {
  credential: "Email and password",
  github: "GitHub",
  gitlab: "GitLab",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  paypal: "PayPal",
};

export function getProviderName(id: string) {
  return PROVIDER_NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

const BROWSERS: [string, RegExp][] = [
  ["Edge", /\bEdg(e|A|iOS)?\//],
  ["Opera", /\bOPR\//],
  ["Samsung Internet", /\bSamsungBrowser\//],
  ["Firefox", /\b(Firefox|FxiOS)\//],
  ["Chrome", /\b(Chrome|CriOS)\//],
  ["Safari", /\bSafari\//],
];
const SYSTEMS: [string, RegExp][] = [
  ["iPhone", /\biPhone\b/],
  ["iPad", /\biPad\b/],
  ["Android", /\bAndroid\b/],
  ["Windows", /\bWindows\b/],
  ["macOS", /\bMac(intosh| OS X)\b/],
  ["Linux", /\bLinux\b/],
];

/** "Chrome on macOS". Falls back to the raw text for apps and scripts. */
export function describeDevice(userAgent: string | null) {
  if (!userAgent) return "Unknown device";
  const find = (names: [string, RegExp][]) =>
    names.find(([, pattern]) => pattern.test(userAgent))?.[0];
  const browser = find(BROWSERS);
  const system = find(SYSTEMS);
  return browser && system ? `${browser} on ${system}` : userAgent;
}
