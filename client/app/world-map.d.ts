declare module "virtual:world-map" {
  const map: {
    width: number;
    height: number;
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
