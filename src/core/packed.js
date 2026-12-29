/**
 * Files of numbers made by our tools: four bytes with the length of a JSON head, the head, then the lists it
 * names, each starting at a multiple of four bytes.
 */
const KINDS = { f32: Float32Array, i16: Int16Array, u16: Uint16Array, i8: Int8Array, u8: Uint8Array };

/**
 * @param {ArrayBuffer} buffer
 * @returns {{ meta: any, lists: Record<string, ArrayLike<number>> }}
 */
export function readPacked(buffer) {
  const size = new DataView(buffer).getUint32(0, true);
  const { meta, lists } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const from = 4 + size;
  return { meta, lists: Object.fromEntries(Object.entries(lists).map(([name, [kind, at, length]]) => [name, new KINDS[kind](buffer, from + at, length)])) };
}

/**
 * @param {any} meta
 * @param {Record<string, [string, ArrayLike<number>]>} lists kind and numbers
 * @returns {ArrayBuffer}
 */
export function writePacked(meta, lists) {
  const index = {};
  let at = 0;
  const parts = Object.entries(lists).map(([name, [kind, numbers]]) => {
    const list = KINDS[kind].from(numbers);
    index[name] = [kind, at, list.length];
    const part = { at, bytes: new Uint8Array(list.buffer) };
    at += Math.ceil(list.byteLength / 4) * 4;
    return part;
  });
  let head = JSON.stringify({ meta, lists: index });
  head += ' '.repeat((4 - (new TextEncoder().encode(head).length % 4)) % 4);
  const text = new TextEncoder().encode(head);
  const out = new Uint8Array(4 + text.length + at);
  new DataView(out.buffer).setUint32(0, text.length, true);
  out.set(text, 4);
  for (const { at: start, bytes } of parts) out.set(bytes, 4 + text.length + start);
  return out.buffer;
}
