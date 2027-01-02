import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Plugin } from "vite";

const ID = "virtual:world-map";
const WIDTH = 1000;
/**
 * Borders are rounded to 1/2 of a unit and stored as whole numbers. The map is
 * at most 1024 pixels wide, so nobody sees it, and the file is a third smaller.
 */
const PATH_SCALE = 2;
/** Antarctica and the empty ocean around it are cut off. */
const NORTH = 78;
const SOUTH = -56;

type Point = [x: number, y: number];
interface Geometry {
  type: "Polygon" | "MultiPolygon";
  id?: string;
  properties: { name: string };
  arcs: number[][] | number[][][];
}
interface Topology {
  transform: { scale: Point; translate: Point };
  arcs: Point[][];
  objects: { countries: { geometries: Geometry[] } };
}

const scale = WIDTH / (2 * Math.PI);
const round = (value: number) => Math.round(value * 10) / 10;

/** Miller projection: familiar shapes, and less stretched than Mercator. */
function toMiller(latitude: number) {
  return (
    1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * latitude * Math.PI) / 180))
  );
}

function project([longitude, latitude]: Point): Point {
  return [
    round(((longitude * Math.PI) / 180 + Math.PI) * scale),
    round((toMiller(NORTH) - toMiller(latitude)) * scale),
  ];
}

/** World Atlas uses numeric codes; the browser knows names of two-letter ones. */
function toCountryCode({ id, properties }: Geometry) {
  if (!id) return properties.name === "Kosovo" ? "XK" : null;
  const [locale] = Intl.getCanonicalLocales(`und-${id.padStart(3, "0")}`);
  const code = locale.slice("und-".length);
  if (!/^[A-Z]{2}$/.test(code)) {
    throw new Error(`No country code for ${properties.name} (${id})`);
  }
  return code;
}

function toPath(points: Point[]) {
  const [start, ...rest] = points.map(([x, y]): Point => [
    Math.round(x * PATH_SCALE),
    Math.round(y * PATH_SCALE),
  ]);
  let [lastX, lastY] = start;
  const steps: number[] = [];
  // The last point repeats the first one.
  for (const [x, y] of rest.slice(0, -1)) {
    if (x === lastX && y === lastY) continue;
    steps.push(x - lastX, y - lastY);
    [lastX, lastY] = [x, y];
  }
  const line = steps.length ? `l${steps.join(" ")}` : "";
  return `M${start.join(" ")}${line}z`.replaceAll(" -", "-");
}

function createWorldMap() {
  const require = createRequire(import.meta.url);
  const file = require.resolve("world-atlas/countries-110m.json");
  const { transform, arcs, objects } = JSON.parse(
    readFileSync(file, "utf8")
  ) as Topology;

  const lines = arcs.map((arc) => {
    let [x, y] = [0, 0];
    return arc.map(([dx, dy]): Point => {
      [x, y] = [x + dx, y + dy];
      return [
        x * transform.scale[0] + transform.translate[0],
        y * transform.scale[1] + transform.translate[1],
      ];
    });
  });
  const getRing = (indexes: number[]) => {
    const points = indexes.flatMap((index, position) => {
      const line = index < 0 ? lines[~index].toReversed() : lines[index];
      return position ? line.slice(1) : line;
    });
    // Russia and Fiji cross the 180° line. Continue past it instead of
    // jumping to the other side of the map.
    let offset = 0;
    return points.map(([x, y], index) => {
      const step = index ? x - points[index - 1][0] : 0;
      if (step > 180) offset -= 360;
      if (step < -180) offset += 360;
      return project([x + offset, y]);
    });
  };
  /** Repeats the part beyond an edge at the opposite edge. */
  const wrap = (ring: Point[]) => {
    const xs = ring.map(([x]) => x);
    const move = (by: number) =>
      ring.map(([x, y]): Point => [round(x + by), y]);
    return [
      ring,
      ...(Math.max(...xs) > WIDTH + 0.5 ? [move(-WIDTH)] : []),
      ...(Math.min(...xs) < -0.5 ? [move(WIDTH)] : []),
    ];
  };

  const countries = objects.countries.geometries
    .filter(({ properties }) => properties.name !== "Antarctica")
    .map((geometry) => {
      const polygons = (
        geometry.type === "Polygon" ? [geometry.arcs] : geometry.arcs
      ) as number[][][];
      const rings = polygons.flat().map(getRing).flatMap(wrap);
      // The tooltip points at the middle of the largest part.
      let largest = 0;
      let center: Point = [0, 0];
      for (const ring of rings) {
        const xs = ring.map(([x]) => x);
        const ys = ring.map(([, y]) => y);
        const [left, right] = [Math.min(...xs), Math.max(...xs)];
        const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
        const area = (right - left) * (bottom - top);
        if (area <= largest) continue;
        largest = area;
        center = [
          Math.round((left + right) / 2),
          Math.round((top + bottom) / 2),
        ];
      }
      return {
        code: toCountryCode(geometry),
        name: geometry.properties.name,
        center,
        path: rings.map(toPath).join(""),
      };
    });
  const height = Math.round((toMiller(NORTH) - toMiller(SOUTH)) * scale);
  return { width: WIDTH, height, pathScale: PATH_SCALE, countries };
}

/** Converts the Natural Earth borders in World Atlas to SVG at build time. */
export function worldMap(): Plugin {
  return {
    name: "world-map",
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load: (id) =>
      id === `\0${ID}`
        ? `export default ${JSON.stringify(createWorldMap())}`
        : undefined,
  };
}
