/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Never ship source maps that could expose server code paths.
  productionBrowserSourceMaps: false,
};

export default nextConfig;
