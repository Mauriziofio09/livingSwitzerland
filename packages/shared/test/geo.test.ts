import { expect, it } from 'vitest';
import { haversine } from '../src/geo.ts';

it('measures Zürich HB → Bern roughly right (~95 km straight line)', () => {
  const d = haversine([8.5402, 47.3782], [7.4391, 46.9490]);
  expect(d).toBeGreaterThan(94_000);
  expect(d).toBeLessThan(97_000);
});
