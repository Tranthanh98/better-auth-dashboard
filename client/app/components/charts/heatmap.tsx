import { useState } from "react";
import { plural } from "@/lib/format";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function formatHour(hour: number) {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** Sign-ups by weekday and hour. */
export function Heatmap({ values }: { values: number[][] }) {
  const [hovered, setHovered] = useState<[day: number, hour: number] | null>(null);
  const cells = values.flatMap((hours, day) =>
    hours.map((count, hour) => ({ count, day, hour }))
  );
  const busiest = cells.reduce((a, b) => (b.count > a.count ? b : a));
  const describe = (day: number, hour: number) =>
    `${DAY_NAMES[day]} ${formatHour(hour)}, ${plural(values[day][hour], "sign-up")}`;
  const summary =
    busiest.count > 0
      ? `Busiest: ${describe(busiest.day, busiest.hour)}`
      : "No sign-ups yet";

  return (
    <div className="px-4 pt-4 pb-3">
      <div
        role="img"
        aria-label={`Sign-ups by weekday and hour, UTC. ${summary}.`}
        className="grid gap-0.5"
        onPointerLeave={() => setHovered(null)}
      >
        {values.map((hours, day) => (
          <div key={day} className="flex h-5.5 gap-0.5">
            <span className="text-muted-foreground w-9 shrink-0 font-mono text-xs leading-5.5">
              {DAYS[day]}
            </span>
            {hours.map((count, hour) => (
              <div
                key={hour}
                onPointerEnter={() => setHovered([day, hour])}
                className="flex-1"
                style={{
                  background: count
                    ? `color-mix(in srgb, var(--brand) ${Math.round(12 + (count / busiest.count) * 88)}%, var(--background))`
                    : "var(--accent)",
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div
        aria-hidden
        className="text-muted-foreground flex justify-between pt-1.5 pl-9.5 font-mono text-xs"
      >
        {[0, 6, 12, 18, 23].map((hour) => (
          <span key={hour}>{formatHour(hour)}</span>
        ))}
      </div>
      <p className="text-muted-foreground mt-3 text-[13px]">
        {hovered ? describe(...hovered) : summary}
      </p>
    </div>
  );
}
