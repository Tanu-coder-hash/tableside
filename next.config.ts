import type { NextConfig } from 'next';

import { networkInterfaces } from 'node:os';

// Next dev waits for its startup socket before running client components on LAN URLs.
const lanHosts = Object.values(networkInterfaces()).flatMap((entries) =>
  (entries ?? [])
    .filter(
      (i) =>
        !i.internal &&
        i.family === 'IPv4' &&
        /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
    )
    .map((i) => i.address),
);
const nextConfig: NextConfig = {
  allowedDevOrigins: lanHosts,
  async rewrites() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!url || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(url)) return [];
    // A phone only needs to reach Next. The local gateway still validates the browser's own credentials.
    const origin = new URL(url).origin;
    return [
      'auth/v1/signup',
      'auth/v1/token',
      'auth/v1/user',
      'auth/v1/logout',
      'rest/v1/:path*',
      'realtime/v1/websocket',
    ].map((path) => ({
      source: '/local-db/' + path,
      destination: origin + '/' + path,
    }));
  },
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
