import { lazy, Suspense } from "react";
import { BarList } from "@/components/charts/bar-list";
import { TimeChart } from "@/components/charts/time-chart";
import { Loading } from "@/components/page";
import { Panel } from "@/components/ui/card";
import type { Analytics } from "../lib/dashboard-api";
import { formatNumber, formatUtcDay, getCountryName } from "../lib/format";
import { toPoints } from "../lib/points";

const WorldMap = lazy(() => import("@/components/charts/world-map"));

/** Panels that need the `analytics` option. */
export function AnalyticsPanels({
  data,
  totalUsers,
}: {
  data: Analytics;
  totalUsers: number;
}) {
  return (
    <>
      {data.countries && (
        <Countries countries={data.countries} totalUsers={totalUsers} />
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="Weekly active users"
          aside={
            data.startedAt && `Since ${formatUtcDay(data.startedAt, true)}, UTC`
          }
        >
          <TimeChart
            name="Weekly active users"
            points={toPoints(data.activeUsers)}
            type="bar"
            view="chart"
          />
        </Panel>
        <Panel title="Weekly retention" aside="Users who came back, by sign-up week">
          <Retention weeks={data.retention} />
        </Panel>
      </div>
    </>
  );
}

function Countries({
  countries,
  totalUsers,
}: {
  countries: { code: string; count: number }[];
  totalUsers: number;
}) {
  const known = countries.reduce((sum, { count }) => sum + count, 0);
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <Panel
        title="Users by country"
        aside={`Country known for ${formatNumber(Math.min(known, totalUsers))} of ${formatNumber(totalUsers)} users`}
      >
        <div className="flex flex-1 p-3">
          <Suspense fallback={<Loading />}>
            <WorldMap countries={countries} />
          </Suspense>
        </div>
      </Panel>
      <Panel title="Top countries" aside="Last known">
        {countries.length > 0 ? (
          // Sized by the map, so a long list scrolls.
          <div className="relative flex-1 xl:min-h-80">
            <div className="max-h-96 overflow-y-auto xl:absolute xl:inset-0 xl:max-h-none">
              <BarList
                items={countries.map(({ code, count }) => ({
                  name: getCountryName(code),
                  count,
                }))}
              />
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground m-auto p-6 text-center">
            No countries yet. They appear as users sign in.
          </p>
        )}
      </Panel>
    </div>
  );
}

function Retention({ weeks }: { weeks: Analytics["retention"] }) {
  if (weeks.length === 0) {
    return (
      <p className="text-muted-foreground m-auto max-w-sm p-6 text-center">
        Retention needs more time. The first figures appear when users who signed
        up in a full week have had another full week to come back.
      </p>
    );
  }
  const columns = Math.max(...weeks.map((week) => week.active.length));
  return (
    <div className="overflow-x-auto p-3">
      <table className="w-full min-w-lg border-separate border-spacing-0.5 text-[13px]">
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col" className="px-1 text-left font-normal">
              Week of
            </th>
            <th scope="col" className="px-1 text-left font-normal">
              Users
            </th>
            {Array.from({ length: columns }, (_, index) => (
              <th key={index} scope="col" className="font-normal">
                Week {index + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono">
          {weeks.map((week) => (
            <tr key={week.from}>
              <th
                scope="row"
                className="text-muted-foreground px-1 text-left font-normal whitespace-nowrap"
              >
                {formatUtcDay(week.from)}
              </th>
              <td className="px-1">{formatNumber(week.users)}</td>
              {week.active.map((active, index) => {
                if (week.users === 0) return <td key={index} />;
                const share = Math.round((active / week.users) * 100);
                return (
                  <td
                    key={index}
                    title={`${formatNumber(active)} of ${formatNumber(week.users)} users`}
                    className="h-7 text-center"
                    // Light enough for the text at 100% in both modes.
                    style={{
                      background: `color-mix(in srgb, var(--brand) ${Math.round(share * 0.45)}%, var(--background))`,
                    }}
                  >
                    {share}%
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
