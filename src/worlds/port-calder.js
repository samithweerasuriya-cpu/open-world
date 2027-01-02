/**
 * The rules of one world. A new world is a copy of this file with other values, chosen in world.js.
 *
 * inhabitants: who walks its streets, of the people in tools/make-people.py. gravity: m/s2. grip: times the grip of every tyre. sky: the light by day; angles in degrees, azimuth clockwise from north.
 * weather: what it starts with, and what may follow each kind, by likelihood. day.start: where a new player begins, in
 * minutes after midnight. vehicles: what stands parked, by likelihood. rare: the share of those that others take the place of, by type. bike: stands parked, never in the traffic. workhorse: stands parked once, close to the start. specials: one of a kind, each parked once, far from the start. patrol: the car of the police. hazards: what the place itself can do to the player.
 */
export const PORT_CALDER = {
  id: 'port-calder',
  inhabitants: ['blazer', 'tweed', 'cardigan', 'denim', 'dress', 'hooded', 'linen', 'shirt'],
  gravity: 18, // heavier than real life: jumps and cars feel less floaty
  grip: 1,
  sky: {
    sunAzimuth: 232,
    sunElevation: 40,
    sunColor: 0xfff0dc,
    sunIntensity: 1.65,
    cloudCover: 0.53, // 0 clear, 1 solid
    cloudLight: 0xd0d7da,
    cloudDark: 0x677886,
    zenith: 0x7d92ab,
    horizon: 0xb7c0ca,
    ambientSky: 0xcfd8de,
    ambientGround: 0x979189,
    ambientIntensity: 3.4,
    daylight: 1, // scales reflections, water and unlit rooms
    // The tone curve and grade.
    exposure: 0.68,
    saturation: 1.1,
    shadows: 0.2, // higher opens dark places up
  },
  weather: {
    start: 'cloudy',
    next: {
      cloudy: { clear: 4, rain: 4, fog: 1 },
      clear: { cloudy: 1 },
      rain: { cloudy: 3, storm: 2 },
      storm: { rain: 1 },
      fog: { cloudy: 2, clear: 1 },
    },
  },
  day: { start: 14 * 60 },
  vehicles: { saloon: 0.5, coupe: 0.22, offroader: 0.28 },
  rare: { rear: 0.05, estate: 0.04, wedge: 0.015 },
  workhorse: 'towtruck',
  bike: { type: 'bike', count: 6 },
  specials: ['firetruck', 'icecream', 'sweeper', 'buggy', 'roadster', 'hauler'],
  harbour: 'hauler',
  patrol: 'patrol',
  hazards: { deepWater: true, falls: true },
};
