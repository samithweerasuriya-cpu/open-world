/**
 * Car doors, in step with the climbing in and out: the animation counts when its door opens and falls shut.
 * @param {(id: string, strength: number, at: object) => boolean} play
 */
export function createDoors({ player }, play) {
  let { opened, shut } = player.climbing;
  return {
    /** Once per frame of play, after the animation has moved. */
    update() {
      const { climbing, character } = player;
      if (climbing.opened !== opened) play('car-door-open', 1, character.root.position);
      if (climbing.shut !== shut) play('car-door-shut', 1, character.root.position);
      ({ opened, shut } = climbing);
    },
  };
}
