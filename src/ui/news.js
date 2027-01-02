import { CAR_NAMES } from '../names.js';

/**
 * What the page "What's new" says. A release adds itself in front, in the words of the player; the oldest may go. Next: only what the README announces.
 * @type {{ version: string, title: string, items: string[] }[]}
 */
export const NEWS = [
  {
    version: '0.5.5', title: 'Across the water', items: [
      'A new road leads south through the hills and over a long bridge to the harbour island: a container terminal, a canteen and a lighthouse.',
      'A motorboat lies at the docks or the boardwalk. The water has waves now: follow the buoys, or carry crates to the island.',
      `The ${CAR_NAMES.hauler} at the terminal pushes and pulls containers. Goals has a rumour about its papers.`,
      'A fifth race, two more jobs and four more tin boats.',
      'Wet streets mirror the lights in long streaks at night, and the city stands in the water of the bay.',
    ],
  },
  {
    version: '0.5.2', title: 'Sunset on the waterfront', items: [
      'Drive west on a clear evening to see the harbour turn gold. Look back for cooler blue haze.',
      'After dark in the rain, watch the traffic lights change colour on the road.',
      'Look down from photo mode for skylights and roof hatches. Look closer at the street for worn wheel tracks.',
    ],
  },
  {
    version: '0.5.1', title: 'Along the eastern straight', items: [
      'Look for the lit crane and timber stacks at the sawmill after dark.',
      'Pull over by the striped stall or the chairs among the trees. Look across the fields from the farm.',
      'The game loads faster and the trees take less work to draw.',
    ],
  },
  {
    version: '0.5.0', title: 'East of the city', items: [
      'Drive east past the yards to the new ring road. Visit the farm, the petrol station and the sawmill.',
      'Race through the forest or pick up a delivery at the farm.',
      'Three more tin boats are hidden out east. Take a walk along the jetty.',
      `The ${CAR_NAMES.roadster} waits under a sheet in the barn. Get in and use reset twice to get it running.`,
    ],
  },
  {
    version: '0.4.6', title: 'New vehicles', items: [
      'Three new cars: a small round one, a tall estate that tows, and one that is lower and faster than all others.',
      'A motorbike. It leans into bends, lifts its front wheel, and a hard crash throws you off.',
      'Four of a kind, hidden in every city: a fire engine, an ice cream van, a street sweeper and a jumping buggy. Goals has a rumour about each.',
      'One key for what a vehicle can do: B, the right stick pressed, or a button on the screen.',
      'Eight places in the garage, four of them to buy, and new prices and rewards.',
    ],
  },
  {
    version: '0.4.5', title: 'Earning and owning', items: [
      'Races, activities, speed traps and finds pay money, the first time the most.',
      'The garage at the auto parts shop: bring a car, buy its papers, and it is yours in every city. There is room for four.',
      'Repair your cars and give them another colour. R twice makes them drive again, but dents stay until you pay for them.',
      'Fifteen small goals, on a page of their own in the menu.',
      'An arrest costs a small part of your money.',
      'Police officers get out and come after you on foot, and badges show how badly they want you.',
      'Settings, Game: a free garage, and money to start with.',
    ],
  },
  {
    version: '0.4.0', title: 'The police', items: [
      'People who see what you did call the police. Get out of their sight, hide, or change cars unseen.',
      'Take a police car, and the horn turns its siren on.',
      'Rather without? Settings, Game, Police.',
    ],
  },
  { version: '0.3.7', title: 'The new driving', items: ['Gears, weight and damage that you feel. Classic driving stays as a setting.', 'Finer nights, streets, trees, cars and people.'] },
  { version: '0.3.5', title: 'More to do', items: ['Two more races, taxi rides, slides and the tow job.', 'Speed traps, tin boats to find and things to photograph.', 'The first music.'] },
];

/** In this order, without dates. */
export const NEXT = [
  ['A bigger map', 'suburbs, hills and a beach town around the city, with wildlife'],
  ['Better looks, bit by bit', 'finer buildings, shops, harbour and water'],
  ['Combat', 'stylised, with no gore'],
  ['Missions and a story', 'side jobs and a safehouse'],
];

const add = (parent, tag, text = '') => {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
};
/** One part of the page: something the arrow keys can scroll to. */
const part = (parent, title) => {
  const box = add(parent, 'div');
  box.dataset.stop = '';
  box.tabIndex = 0;
  box.role = 'group';
  box.ariaLabel = title;
  add(box, 'h3', title);
  return add(box, 'ul');
};

/** Writes the page once; nothing on it changes. @param {HTMLElement} news @param {HTMLElement} next */
export function fillNews(news, next) {
  for (const { version, title, items } of NEWS) {
    const list = part(news, `${version}: ${title}`);
    for (const item of items) add(list, 'li', item);
  }
  const list = part(next, 'In this order');
  for (const [title, what] of NEXT) add(add(list, 'li'), 'b', title).after(`: ${what}`);
  add(next, 'p', 'Plans can change, and there are no dates.').className = 'hint';
}
