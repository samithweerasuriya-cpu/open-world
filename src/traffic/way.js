import { pointAlong } from '../roads/polyline.js';

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The line one car follows: pieces of the lane graph one after another, and how far it keeps to the side of them.
 * `s` is where the middle of the car is on the piece `at`; `driven` counts all metres, and the shifts to the side hang on that.
 */
export function createWay() {
  const way = {
    pieces: [], at: 0, s: 0, driven: 0,
    shifts: [], // { from, to, start, length }, in the order they come

    begin(piece, s) {
      way.pieces.length = 0;
      way.pieces.push(piece);
      way.at = 0;
      way.s = s;
      way.shifts.length = 0;
    },
    get piece() {
      return way.pieces[way.at];
    },
    /** Metres of way left ahead of the middle of the car. */
    get left() {
      let sum = -way.s;
      for (let i = way.at; i < way.pieces.length; i++) sum += way.pieces[i].length;
      return sum;
    },
    advance(metres) {
      way.s += metres;
      way.driven += metres;
      while (way.s > way.piece.length && way.at < way.pieces.length - 1) {
        way.s -= way.piece.length;
        way.at += 1;
      }
      while (way.s < 0 && way.at > 0) {
        way.at -= 1;
        way.s += way.piece.length;
      }
      while (way.at > 2) {
        way.pieces.shift();
        way.at -= 1;
      }
      while (way.shifts.length > 1 && way.driven > way.shifts[1].start) way.shifts.shift();
    },
    /** Metres to the right of the line, `ahead` metres further on. */
    across(ahead = 0) {
      const at = way.driven + ahead;
      let value = way.shifts.length ? way.shifts[0].from : 0;
      for (const { from, to, start, length } of way.shifts) {
        if (at < start) break;
        value = from + (to - from) * smooth((at - start) / length);
      }
      return value;
    },
    /** Move over to `to` metres right of the line, starting `after` metres from here. */
    shift(to, length, after = 0) {
      const from = way.across(after);
      const start = way.driven + after;
      while (way.shifts.length && way.shifts[way.shifts.length - 1].start >= start) way.shifts.pop();
      if (Math.abs(to - from) < 0.02 && !way.shifts.length) return;
      way.shifts.push({ from, to, start, length });
    },
    /** Which piece lies `ahead` metres from the middle of the car. */
    pieceAt(ahead) {
      let i = way.at;
      let s = way.s + ahead;
      while (s > way.pieces[i].length && i < way.pieces.length - 1) s -= way.pieces[i++].length;
      return way.pieces[i];
    },
    /** A point of the line driven, ahead (or behind) of the middle of the car. Runs straight on past the ends. */
    point(ahead, out) {
      let i = way.at;
      let s = way.s + ahead;
      while (s > way.pieces[i].length && i < way.pieces.length - 1) s -= way.pieces[i++].length;
      while (s < 0 && i > 0) s += way.pieces[--i].length;
      return pointAlong(way.pieces[i], s, way.across(ahead), out);
    },
  };
  return way;
}
