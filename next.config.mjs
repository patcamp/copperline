/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // QBO webhook needs the raw body for HMAC verification; route handlers
  // in the app router receive it untouched, so no special config needed.
};
export default nextConfig;
