declare module "virtual:world-map" {
  const map: {
    width: number;
    height: number;
    /** The paths are this many times larger than the map. */
    pathScale: number;
    countries: {
      /** Two letters, or null for areas without a code. */
      code: string | null;
      name: string;
      center: [x: number, y: number];
      path: string;
    }[];
  };
  export default map;
}
