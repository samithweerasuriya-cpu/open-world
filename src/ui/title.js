import { CITY_NAME } from '../names.js';

// Loaded on its own, before the game, so that the loading screen and its messages have a title.
document.title = CITY_NAME;
document.getElementById('city-name').textContent = CITY_NAME;
