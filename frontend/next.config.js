/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Static export for Cloudflare Pages (every page is client-rendered; data comes from the API).
  output: 'export',
  distDir: 'dist',
  trailingSlash: true,
}

module.exports = nextConfig
