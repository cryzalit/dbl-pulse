/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  serverExternalPackages: ["yauzl", "iconv-lite", "@google-cloud/storage"],
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
