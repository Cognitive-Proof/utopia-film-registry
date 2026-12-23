import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Credo and its modules must be one copy, loaded by Node: they find each other by class
  serverExternalPackages: ['mongodb', '@cognitive-proof/credo-cawg', '@credo-ts/core', '@credo-ts/didcomm', '@credo-ts/node', 'reflect-metadata', 'ws'],
}

export default nextConfig
