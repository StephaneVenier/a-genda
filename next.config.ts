import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return ["/invitation", "/api/invitations"].map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    }));
  },
};

export default nextConfig;
