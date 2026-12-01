import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // Learning History was merged into Learning progress (/vault).
    return [{ source: "/history", destination: "/vault", permanent: true }];
  },
};

export default nextConfig;
