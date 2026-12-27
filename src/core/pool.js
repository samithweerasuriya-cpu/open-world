/**
 * Object pool. `reset` runs when an item is handed back.
 * @template T
 * @param {() => T} create
 * @param {(item: T) => void} [reset]
 */
export function createPool(create, reset = () => {}) {
  const free = [];
  let made = 0;
  return {
    acquire() {
      if (free.length) return free.pop();
      made += 1;
      return create();
    },
    release(item) {
      reset(item);
      free.push(item);
    },
    get created() {
      return made;
    },
    get available() {
      return free.length;
    },
  };
}
