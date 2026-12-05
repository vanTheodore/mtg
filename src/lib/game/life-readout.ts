import type { DerivedViews } from '../../../client/src/adapter/types.ts';
import type { PlayerView } from '#lib/engine/types.ts';

/** Read the engine's published side total and magnitude; never infer infinity
 * or shared-team membership from individual seat totals. */
export function playerLifeReadout(player: Pick<PlayerView, 'id' | 'life'>, derived: Pick<DerivedViews, 'shared_life' | 'life_magnitude'> | undefined) {
  const shared = derived?.shared_life?.find((side) => side.members.includes(player.id));
  const unbounded = derived?.life_magnitude?.[String(player.id)] === 'Unbounded';
  return {
    value: unbounded ? '∞' : String(shared?.current ?? player.life),
    shared: shared !== undefined,
    low: !unbounded && (shared?.current ?? player.life) <= 5
  };
}
