/** Every display name in the game. All invented; keep them here and nowhere else. */
export const CITY_NAME = 'Port Calder';

export const CAR_NAMES = {
  saloon: 'Marlow 4',
  coupe: 'Corvane S',
  offroader: 'Brant X',
  towtruck: 'Haskin Tow',
  patrol: 'Calder Watch car',
  rear: 'Quillan Wren',
  estate: 'Ardley Moor',
  wedge: 'Halvard Skein',
  firetruck: 'Haskin Pumper',
  icecream: 'Merrow Sundae',
  sweeper: 'Tolley Broom',
  roadster: 'Briar Vellarc',
  hauler: 'Haskin Yardling',
  buggy: 'Rustbelt Hopper',
  bike: 'Lorrimer Finch',
};

/** The colours of the garage, see PAINTS in vehicles/car-models.js. */
export const PAINT_NAMES = {
  ash: 'Ash', sand: 'Wet Sand', rain: 'Rain', slate: 'Slate', soot: 'Soot', harbour: 'Harbour Blue', pine: 'Pine', moss: 'Moss', oxblood: 'Oxblood', rust: 'Rust', ochre: 'Ochre', plum: 'Plum', works: 'Works Yellow',
};

/** The police, and the word on their doors. vehicles/car-livery.js has the letters C E I L O P only. */
export const POLICE_NAME = 'Calder City Watch';
export const POLICE_WORD = 'POLICE';

export const SHOP_NAMES = [
  'Harbor Lane Grocery', 'Tidewash Laundry', 'Pell & Daughters Hardware', 'Copper Ladle Diner',
  'Night Heron Bar', 'Quill Street Books', 'Marrow & Reed Tailors', 'Low Tide Records',
  'Sallow Pawn & Loan', 'Vesper Pizza', 'Old Slip Barbers', 'Ferrow Electronics',
  'Ninth Bell Bakery', 'Gannet Coffee', 'Lantern Noodle House', 'Corbel Shoe Repair',
  'Calder Check Cashing', 'Finch & Fern Florist', 'Ropewalk Tackle', 'Blue Enamel Deli',
  'Tally Discount', 'Rook Thrift', 'Sable Dry Cleaning', 'Weir Street Pharmacy',
  'Hollow Drum Music', 'Emberline Grill', 'Pier Nine Fish', 'Wick & Tallow Candles',
  'Longshore Lunch', 'Brindle Pets', 'Gasket Auto Parts', 'Third Shift Tavern',
];

/** Words of the neon signs, by kind of shop. world/neon.js has the letters A B D E I N O P R S T only. */
export const NEON_WORDS = {
  bar: ['BAR', 'BEER', 'OPEN'],
  diner: ['DINER', 'EAT', 'PIE'],
  electronics: ['RADIO', 'OPEN'],
  grocery: ['OPEN'],
};

/** North-south roads, east-west roads, and the avenue that cuts across. */
export const STREET_NAMES = {
  z: ['Seawall Ave', 'Tanner Ave', 'Gannet Ave', 'Calder Ave', 'Foundry Ave', 'Mason Ave', 'Signal Ave', 'Yard Ave', 'Culvert Ave', 'Eastgate Ave'],
  x: ['Buoy St', 'Quill St', 'Slipway St', 'Lantern St', 'Weir St', 'Cooper St', 'Kiln St', 'Ropewalk St', 'Harrow St', 'Ferry St'],
  d: ['Long Harbor Ave'],
};

/** @param {{ axis: 'x' | 'z' | 'd', index: number }} road */
export const REGION_NAMES = ['Port Calder', 'Alder Vale', 'Tarrow Holm'];
const COUNTRY_ROADS = ['Vale Road', 'Alder Ring', 'Mill Lane', 'Reed Bank', 'Ballast Road', 'Lantern Bridge', 'Terminal Way', 'Capstan Street'];
export const streetName = (road) => road.rural ? COUNTRY_ROADS[road.index] : STREET_NAMES[road.axis][road.index % STREET_NAMES[road.axis].length];

/** Places on the map that are not shops. Shops keep the name on their sign. */
export const PLACE_NAMES = {
  docks: 'Gannet Docks',
  boardwalk: 'Seawall Boardwalk',
  factory: 'Culvert Works',
  tower: 'Twinslab Tower',
  clock: 'Tallow Clock',
  park: 'Mason Green',
  square: 'Tallow Square',
  carPark: 'Kiln Yard Parking',
  race: 'Harborline Loop',
  farm: 'Rillbarrow Farm', mill: 'Split Rail Sawmill', fuel: 'Wickmere Fuel', lake: 'Reedwater Jetty',
  produce: 'Farm Round',
  bay: 'Bay Run',
  terminal: 'Holm Terminal', canteen: 'The Warm Spoon', light: 'Holm Light', pier: 'Holm Fuel Jetty',
  ferry: 'Crate Crossing',
  cargo: 'Box Shift',
  delivery: 'Parcel Round',
  smash: 'Smash Minute',
  drift: 'Sideways Minute',
  tow: 'Haul Job',
  taxi: 'Three Fares',
  trapa: 'Trap One',
  trapb: 'Trap Two',
  trapc: 'Trap Three',
  trapd: 'Trap Four',
};

/** Small things hidden in the city, and what there is to photograph. */
export const FIND_NAME = { one: 'Tin boat', many: 'Tin boats' };
export const PHOTO_NAMES = {
  clock: PLACE_NAMES.clock, tower: PLACE_NAMES.tower, docks: PLACE_NAMES.docks, factory: PLACE_NAMES.factory, gull: 'A gull from close by',
};

/** The race courses. The first one is as old as the race itself. */
export const COURSE_NAMES = { loop: PLACE_NAMES.race, short: 'Cinder Sprint', harbour: 'Saltway Run', ring: 'Vale Circuit', isle: 'Holm Circuit' };

/** What each kind of place is called in the map legend. */
export const LOCATION_TYPES = {
  diner: 'Diner', bar: 'Bar', pharmacy: 'Pharmacy', garage: 'Auto parts', pawn: 'Pawn shop',
  grocery: 'Grocery', clothes: 'Clothes', coffee: 'Coffee and bakery', docks: 'Docks',
  boat: 'Motorboat', farm: 'Farm', mill: 'Sawmill', fuel: 'Petrol station', lake: 'Jetty', light: 'Lighthouse', cargo: 'Container job',
  boardwalk: 'Boardwalk', factory: 'Factory', tower: 'Landmark', clock: 'Clock tower', park: 'Park', square: 'Market square', carPark: 'Car park', race: 'Race start', delivery: 'Timed deliveries', smash: 'Break things', drift: 'Slides', tow: 'Tow job', taxi: 'Taxi rides', trap: 'Speed trap',
};

export const GRAFFITI_WORDS = ['KRUNE', 'OLLO', 'DRIFT9', 'TIDEWRK', 'SOOT'];
export const CARRIER_NAMES = ['NORROW', 'TESSEL LINE'];
export const POSTER_LINES = [
  ['LOW TIDE', 'LIVE FRI'], ['SAVE THE', 'FERRY'], ['HEAVY', 'WEATHER'], ['ROOM', 'TO LET'],
];
export const PLATE_REGION = 'CALDER';
