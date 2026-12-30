import { formatNumber } from "@/lib/format";

/** Horizontal bars, longest first. Every value is also written out. */
export function BarList({
  items,
}: {
  items: { name: string; count: number }[];
}) {
  const highest = Math.max(...items.map((item) => item.count), 1);
  return (
    <ul className="grid gap-3.5 p-4">
      {items.map((item) => (
        <li key={item.name}>
          <div className="mb-1.5 flex justify-between gap-3">
            <span className="truncate">{item.name}</span>
            <span className="font-mono text-[13px]">
              {formatNumber(item.count)}
            </span>
          </div>
          <div className="bg-accent h-2">
            <div
              className="bg-brand h-2 rounded-r-[4px]"
              style={{ width: `${(item.count / highest) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
