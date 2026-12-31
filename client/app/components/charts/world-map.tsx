import map from "virtual:world-map";
import { useState } from "react";
import { getCountryName, plural } from "@/lib/format";

/**
 * Users by country. It is loaded on demand because the borders are large. The
 * list next to it has the same numbers.
 */
export default function WorldMap({
  countries,
}: {
  countries: { code: string; count: number }[];
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const counts = new Map(countries.map(({ code, count }) => [code, count]));
  const highest = Math.max(...counts.values(), 1);
  const getCount = (code: string | null) => (code && counts.get(code)) || 0;
  const active = hovered === null ? null : map.countries[hovered];
  const isNearTop = active !== null && active.center[1] < 110;

  return (
    <div
      className="relative m-auto w-full max-w-5xl"
      onPointerLeave={() => setHovered(null)}
    >
      <svg
        viewBox={`0 0 ${map.width} ${map.height}`}
        role="img"
        aria-label="World map of users by country. The list has the same numbers."
        className="block h-auto w-full"
      >
        <g transform={`scale(${1 / map.pathScale})`}>
          {map.countries.map(({ code, name, path }, index) => {
            const count = getCount(code);
            return (
              <path
                key={name}
                d={path}
                data-country={code}
                onPointerEnter={() => setHovered(index)}
                className="stroke-background"
                strokeWidth={0.6 * map.pathScale}
                // The square root keeps small countries visible next to big ones.
                style={{
                  fill: count
                    ? `color-mix(in srgb, var(--brand) ${Math.round(18 + 82 * Math.sqrt(count / highest))}%, var(--background))`
                    : "var(--accent)",
                }}
              />
            );
          })}
          {active && (
            <path
              d={active.path}
              className="stroke-foreground pointer-events-none fill-none"
              strokeWidth={1.6 * map.pathScale}
              strokeLinejoin="round"
            />
          )}
        </g>
      </svg>
      {active && (
        <div
          className="bg-popover pointer-events-none absolute z-10 rounded-md border px-3 py-1.5 whitespace-nowrap shadow-lg"
          style={{
            left: `${Math.min(88, Math.max(12, (active.center[0] / map.width) * 100))}%`,
            top: `${(active.center[1] / map.height) * 100}%`,
            transform: `translate(-50%, ${isNearTop ? "1rem" : "calc(-100% - 0.625rem)"})`,
          }}
        >
          <p className="text-base font-semibold">
            {plural(getCount(active.code), "user")}
          </p>
          <p className="text-muted-foreground text-[13px]">
            {active.code ? getCountryName(active.code) : active.name}
          </p>
        </div>
      )}
    </div>
  );
}
