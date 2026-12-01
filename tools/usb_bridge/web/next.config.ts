import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  output: "standalone",
  // Khi chạy dev, chuyển /api sang API NestJS. Trên server, Caddy làm việc này trước khi tới Next.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_URL ?? "http://127.0.0.1:4000"}/:path*` }];
  },
};

export default nextConfig;
