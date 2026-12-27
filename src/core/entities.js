/** Entity store: numeric ids with plain-object components. */
export function createEntityStore() {
  let nextId = 1;
  const entities = new Map();
  const byComponent = new Map();

  const store = {
    create(components = {}) {
      const id = nextId++;
      entities.set(id, {});
      for (const [name, value] of Object.entries(components)) store.add(id, name, value);
      return id;
    },
    add(id, name, value) {
      entities.get(id)[name] = value;
      if (!byComponent.has(name)) byComponent.set(name, new Map());
      byComponent.get(name).set(id, value);
      return value;
    },
    get(id, name) {
      return entities.get(id)?.[name];
    },
    remove(id, name) {
      const entity = entities.get(id);
      if (!entity) return;
      delete entity[name];
      byComponent.get(name)?.delete(id);
    },
    /** @returns {Map<number, any>} live map of id to component; do not mutate */
    all(name) {
      if (!byComponent.has(name)) byComponent.set(name, new Map());
      return byComponent.get(name);
    },
    destroy(id) {
      const entity = entities.get(id);
      if (!entity) return;
      for (const name of Object.keys(entity)) byComponent.get(name).delete(id);
      entities.delete(id);
    },
    has: (id) => entities.has(id),
    get size() {
      return entities.size;
    },
  };
  return store;
}
