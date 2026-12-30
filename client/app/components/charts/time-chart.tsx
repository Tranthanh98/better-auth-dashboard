import { useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatNumber } from "@/lib/format";

export interface Point {
  /** A short date for the axis. */
  date: string;
  /** The full period for the tooltip and the table. */
  label: string;
  /** Null when there is no data for the period. */
  value: number | null;
}

const NO_DATA = "Not collected";

/** Round axis steps. A line may start above zero; bars never do. */
export function getTicks(values: number[], startsAtZero: boolean) {
  const highest = Math.max(...values, 0);
  const lowest = startsAtZero ? 0 : Math.min(...values);
  const rough = Math.max((highest - lowest) / 4, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((size) => size * magnitude >= rough)! * magnitude;
  const start = Math.floor(lowest / step) * step;
  const end = Math.max(Math.ceil(highest / step) * step, start + step);
  const ticks: number[] = [];
  for (let tick = start; tick <= end; tick += step) ticks.push(tick);
  return ticks;
}

export function TimeChart({
  name,
  points,
  type,
  view,
}: {
  name: string;
  points: Point[];
  type: "bar" | "line";
  view: "chart" | "table";
}) {
  const [hovered, setHovered] = useState<number | null>(null);

  if (view === "table") {
    return (
      <div className="h-[21rem] overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Period (UTC)</TableHead>
              <TableHead className="text-right">{name}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {points.map((point) => (
              <TableRow key={point.label}>
                <TableCell>{point.label}</TableCell>
                <TableCell className="text-right font-mono text-[13px]">
                  {point.value === null ? NO_DATA : formatNumber(point.value)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  }

  const values = points.flatMap((point) => point.value ?? []);
  if (values.length === 0) values.push(0);
  const ticks = getTicks(values, type === "bar");
  const bottom = ticks[0];
  const height = ticks[ticks.length - 1] - bottom;
  const toY = (value: number) => ((value - bottom) / height) * 100;
  const toX = (index: number) => ((index + 0.5) / points.length) * 100;
  const line = points
    .map((point, index) => `${index ? "L" : "M"}${toX(index)} ${100 - toY(point.value ?? 0)}`)
    .join("");
  const last = points.length - 1;
  const active = hovered !== null ? points[hovered] : undefined;
  const axisDates = [...new Set([0, 1, 2, 3, 4].map((i) => Math.round((i * last) / 4)))];

  return (
    <div className="h-[21rem] pt-5 pr-4 pb-3 pl-14 sm:pr-5 sm:pl-16">
      <div
        role="img"
        aria-label={`${name}, ${points[0].label} to ${points[last].label}. Highest: ${formatNumber(Math.max(...values))}. Use the table view for all values.`}
        className="relative h-[calc(100%-1.75rem)]"
        onPointerLeave={() => setHovered(null)}
      >
        {ticks.map((tick) => (
          <div
            key={tick}
            className="absolute inset-x-0 border-t"
            style={{ bottom: `${toY(tick)}%` }}
          >
            <span className="text-muted-foreground absolute -top-2.5 right-full pr-2.5 font-mono text-xs leading-5">
              {formatNumber(tick)}
            </span>
          </div>
        ))}
        {type === "line" && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full"
          >
            <path
              d={`${line}L${toX(last)} 100L${toX(0)} 100Z`}
              className="fill-brand/10"
            />
            <path
              d={line}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              className="stroke-brand fill-none stroke-2"
            />
          </svg>
        )}
        <div className="absolute inset-0 flex">
          {points.map((point, index) => (
            <div
              key={point.label}
              onPointerEnter={() => setHovered(index)}
              className={`relative flex flex-1 items-end justify-center ${index === hovered ? "bg-foreground/8" : ""}`}
            >
              {type === "bar" ? (
                <div
                  className="bg-brand w-[calc(100%-4px)] max-w-6 rounded-t-[4px]"
                  style={{ height: `${toY(point.value ?? 0)}%` }}
                />
              ) : (
                index === (hovered ?? last) && (
                  <span
                    className="bg-brand ring-background absolute left-1/2 size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full ring-2"
                    style={{ bottom: `${toY(point.value ?? 0)}%` }}
                  />
                )
              )}
            </div>
          ))}
        </div>
        {active && (
          <div
            className="bg-popover pointer-events-none absolute top-0 z-10 rounded-md border px-3 py-1.5 whitespace-nowrap shadow-lg"
            style={{
              left: `${toX(hovered!)}%`,
              transform: `translateX(-${toX(hovered!)}%)`,
            }}
          >
            <p className="text-base font-semibold">
              {active.value === null ? NO_DATA : formatNumber(active.value)}
            </p>
            <p className="text-muted-foreground text-[13px]">{active.label}</p>
          </div>
        )}
      </div>
      <div
        aria-hidden
        className="text-muted-foreground flex justify-between pt-2 font-mono text-xs"
      >
        {axisDates.map((index) => (
          <span key={index}>{points[index].date}</span>
        ))}
      </div>
    </div>
  );
}
