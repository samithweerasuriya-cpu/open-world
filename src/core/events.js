/** Event bus. Names and payloads are listed in CLAUDE.md. */
export function createEventBus() {
  const handlers = new Map();
  return {
    /** @returns {() => void} unsubscribe */
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(handler);
      return () => handlers.get(name).delete(handler);
    },
    emit(name, payload = {}) {
      const set = handlers.get(name);
      if (set) for (const handler of [...set]) handler(payload);
    },
  };
}
