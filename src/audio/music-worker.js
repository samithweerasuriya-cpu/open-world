import { PIECES } from './music-pieces.js';
import { makePiece } from './music-synth.js';

/** Makes one piece beside the game and hands it over. */
onmessage = ({ data: { id, version, by } }) => {
  const { data, rate } = makePiece(PIECES[id], id, version, by);
  postMessage({ data, rate }, [data.buffer]);
};
