const phpApi = process.env.PHP_API_URL ?? "http://127.0.0.1:8000";
const liveHostname = (() => { try { return new URL(phpApi).hostname; } catch { return ""; } })();

const nodeBackend = process.env.TPK_BACKEND_MODE === "node";

if (process.env.VERCEL === "1" && !nodeBackend && (!liveHostname || ["localhost", "127.0.0.1", "::1"].includes(liveHostname))) {
  throw new Error("PHP_API_URL must be the public HTTPS address of the deployed TPK PHP backend. Localhost cannot serve the live Vercel app.");
}
/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  async headers() {
    return ["/account/:path*", "/teacher/:path*", "/check-in/:path*", "/families/:path*", "/events/:path*", "/pick-up", "/pickup-ticket", "/api/:path*", "/uploads/:path*"].map(source => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, nosnippet, noimageindex" }] }));
  },
  async rewrites() {
    // Node mode never forwards API traffic to PHP. Media must be migrated separately.
    if (nodeBackend) return [];
    return [
      { source: "/api/:path*", destination: `${phpApi}/api/:path*` },
      { source: "/uploads/:path*", destination: `${phpApi}/uploads/:path*` },
    ];
  },
};
