import type { Point } from "@/components/charts/time-chart";
import type { Period } from "./dashboard-api";
import { formatUtcDay } from "./format";

/** Turns periods from the server into points of a chart. */
export function toPoints(periods: Period[]): Point[] {
  return periods.map(({ from, to, count }) => {
    const [start, end] = [formatUtcDay(from), formatUtcDay(to)];
    return {
      date: start,
      label: start === end ? start : `${start} to ${end}`,
      value: count,
    };
  });
}
