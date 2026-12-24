import type { NextConfig } from 'next';

const config: NextConfig = {
  // The game runtime owns its own lifecycle and must survive double mounts; keep strict mode on to prove it.
  reactStrictMode: true,
  devIndicators: false,
  async headers() {
    return [{ source: '/world/:lod(\\d)/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=3600' }] }];
  },
};
export default config;
