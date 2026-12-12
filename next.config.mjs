/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Don't advertise the framework in every response (QA #77).
  poweredByHeader: false,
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

