/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  async rewrites() {
    return [
      { source: '/privacy', destination: '/privacy.html' },
      { source: '/terms', destination: '/terms.html' },
      { source: '/terms-and-conditions', destination: '/terms.html' },
    ];
  },
  async redirects() {
    return [
      { source: '/manager-v2', destination: '/manager', permanent: false },
      { source: '/super-v2', destination: '/super', permanent: false },
    ];
  },
};

export default nextConfig;

