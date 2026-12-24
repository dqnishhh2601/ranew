// One projection shared by the map build script and the app, so a zone centre always lands on the same
// spot of the drawn map. Yishun sits 1.4° north of the equator, where a plain equirectangular grid is
// accurate to well under a metre across the town.
export const MAP_BOUNDS = { west: 103.816, east: 103.856, south: 1.402, north: 1.446 } as const;
export const MAP_W = 1000;
export const MAP_H = Math.round((MAP_W * (MAP_BOUNDS.north - MAP_BOUNDS.south)) / (MAP_BOUNDS.east - MAP_BOUNDS.west));
/** Metres per map unit (about 4.4). */
export const METRES_PER_UNIT = ((MAP_BOUNDS.east - MAP_BOUNDS.west) * 111_320 * Math.cos((1.424 * Math.PI) / 180)) / MAP_W;

export function project(lon: number, lat: number): [number, number] {
  return [
    ((lon - MAP_BOUNDS.west) / (MAP_BOUNDS.east - MAP_BOUNDS.west)) * MAP_W,
    ((MAP_BOUNDS.north - lat) / (MAP_BOUNDS.north - MAP_BOUNDS.south)) * MAP_H,
  ];
}

export function insideMap(lon: number, lat: number): boolean {
  return lon >= MAP_BOUNDS.west && lon <= MAP_BOUNDS.east && lat >= MAP_BOUNDS.south && lat <= MAP_BOUNDS.north;
}
