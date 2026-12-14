import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  async rewrites() {
    return [
      {
        source: "/auth",
        destination: "/api/auth",
      },
    ];
  },
};

export default nextConfig;
