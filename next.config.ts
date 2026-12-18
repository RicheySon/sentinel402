import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["@stellar/stellar-sdk"],
};

export default nextConfig;
