import type { NextConfig } from 'next';

const config: NextConfig = {
  // The game runtime owns its own lifecycle and must survive double mounts; keep strict mode on to prove it.
  reactStrictMode: true,
  devIndicators: false,
  // City files are requested with their content hash, so a new build of the data gets new URLs.
  async headers() {
    return [{ source: '/city/:kind(c|s)/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }];
  },
};
export default config;
