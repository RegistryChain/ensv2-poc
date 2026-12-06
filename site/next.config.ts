import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // universe-eth.vercel.app is an alias: send every page to ensv2-poc.vercel.app, where zkPassport (and the wallet
  // session) work, instead of a second origin zkPassport has not allowed.
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'universe-eth.vercel.app' }],
        destination: 'https://ensv2-poc.vercel.app/:path*',
        permanent: false,
      },
    ]
  },
}

export default nextConfig
