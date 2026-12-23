const api = process.env.API_ORIGIN || "http://127.0.0.1:8310";
export default {
  devIndicators: false,
  poweredByHeader: false,
  experimental: { cpus: 2 },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  async rewrites() {
    return process.env.VERCEL
      ? []
      : ["/api/:path*", "/mcp", "/health"].map((source) => ({
          source,
          destination: api + source,
        }));
  },
};
