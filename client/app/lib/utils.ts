import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function isExternalHref(href: string) {
  try {
    return (
      new URL(href, window.location.origin).origin !== window.location.origin
    );
  } catch {
    return false;
  }
}
