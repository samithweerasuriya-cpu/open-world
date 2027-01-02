/**
 * What there is to do on the island, the same in every city. Plain data in metres, without Three.js.
 */
const JETTY = { x: -584, z: 731.7 };
/** Another place for a motorboat to lie, beside the fuel jetty: papers and repairs here too, but it never begins here. */
export const FUEL_BERTH = { id: 'fuel', ...JETTY, yaw: -Math.PI / 2 };
/** Where the harbour tractor waits. */
export const TRACTOR = { x: -905, z: 449, dirX: 0, dirZ: -1 };
/** The container job. boxes: [x, z, turned] where each begins; bay: the yellow frame, half its size. */
export const CARGO = {
  start: { x: -893, z: 441 },
  bay: { x: -887, z: 278, halfX: 11, halfZ: 7.5 },
  boxes: [[-898, 414, 0.06], [-877, 382, -0.1], [-892, 342, 0.12]],
};
export const ISLAND_PLACES = {
  terminal: { x: -887, z: 262, type: 'docks' }, canteen: { x: -703, z: 645, type: 'diner' }, light: { x: -1188, z: 775, type: 'light' }, pier: { x: -622, z: 714, type: 'fuel' },
};
/** Tin boats: behind the canteen, behind a tank, in the last row of the containers. */
export const ISLAND_FINDS = [[-703, -0.08, 669.6], [-1150.6, -0.1, 662], [-1148.4, -0.06, 318.5]];

/** Crates from the fuel jetty to both narrow docks and back. @param {{ x: number, z: number }[]} docks berths in the city */
export function planFerry(docks) {
  const off = (berth, name) => ({ x: berth.x - 3, z: berth.z + 3, name });
  return {
    start: { x: JETTY.x + 1, z: JETTY.z + 2.5 },
    stops: [off(docks[1], 'the second dock'), off(docks[0], 'the first dock'), { x: JETTY.x, z: JETTY.z + 2, name: 'the fuel jetty' }],
  };
}
