import { existsSync, readFileSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';

test('the web trailer is complete and small enough to deploy beside the city', () => {
  const f = (n: string) => new URL(`../public/trailer/${n}`, import.meta.url);
  expect(statSync(f('trailer.mp4')).size).toBeLessThan(32e6); // Vercel Hobby uploads stop at 100 MB in all; the city takes about 50
  expect(existsSync(f('poster.jpg'))).toBe(true);
  expect(readFileSync(f('captions.vtt'), 'utf8').match(/-->/g)).toHaveLength(11);
});
