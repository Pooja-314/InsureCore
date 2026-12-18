import type { NextConfig } from "next";

const api = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Same-origin /api keeps the refresh cookie first-party (SameSite=Strict). In Docker, Nginx does this routing.
  async rewrites() { return [{ source: "/api/:path*", destination: `${api}/api/:path*` }]; },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
};
export default nextConfig;
