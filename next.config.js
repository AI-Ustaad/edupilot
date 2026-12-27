const withNextIntl = require("next-intl/plugin")("./i18n/request.ts");

// PWA: Serwist (@serwist/next) replaces next-pwa 5.6 (27 Dec 2026
// toolchain branch). Backup note: next-pwa was only a package.json
// dependency — it was never wired into this config; the live offline
// shell was the hand-written public/sw.js (public/sw.js.disabled is
// the older copy). Serwist now compiles app/sw.ts to public/sw.js at
// build time (already gitignored) and registers it automatically.
// Disabled in development so HMR is never served stale.
const withSerwist = require("@serwist/next").default({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  // Also disabled under Storybook: @storybook/nextjs loads this
  // config and the Serwist webpack plugin breaks its builder.
  disable:
    process.env.NODE_ENV === "development" || !!process.env.STORYBOOK,
});

// T9 — Content-Security-Policy in Report-Only mode first. The policy is
// NOT enforced yet: violations are reported (to Sentry's security endpoint
// by default, or CSP_REPORT_URI when set) so the allow-list can be tuned
// against real traffic before flipping to an enforcing header.
// Sources listed are the ones the app actually uses: Firebase
// (Firestore/Auth/Storage), Stripe (js + api), Sentry (ingest), Google Fonts,
// JazzCash/Easypaisa checkout hosts, Google Generative Language (AI).
// The Sentry DSN key below is the PUBLIC key already committed in
// sentry.{server,edge}.config.ts — it is not a secret.
// (T12 note: these two consts were inserted inside the nextConfig object
// literal by T9, which made this file a SyntaxError and broke `next lint` /
// `next build` entirely. Moved above the object — pure move, no behaviour
// change — so lint can run again.)
const CSP_REPORT_URI =
  process.env.CSP_REPORT_URI ||
  "https://o4511506155831296.ingest.de.sentry.io/api/4511506183028816/security/?sentry_key=657a31eac19d59a38ca535a70ea8ee0b";
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.gstatic.com https://apis.google.com https://js.stripe.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://firebasestorage.googleapis.com https://lh3.googleusercontent.com https://*.googleusercontent.com",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://firebasestorage.googleapis.com https://firestore.googleapis.com https://*.sentry.io https://*.ingest.sentry.io https://o4511506155831296.ingest.de.sentry.io https://api.stripe.com https://generativelanguage.googleapis.com wss://*.firebaseio.com",
  "frame-src 'self' https://js.stripe.com https://*.firebaseapp.com",
  "form-action 'self' https://sandbox.jazzcash.com.pk https://payments.jazzcash.com.pk https://easypay.easypaisa.com.pk https://easypaystg.easypaisa.com.pk",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  `report-uri ${CSP_REPORT_URI}`,
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      },
    ],
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // T9: camera/mic/geolocation all off — no getUserMedia use exists
          // in app/components/lib (verified by grep; see T9 report).
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          { key: 'Content-Security-Policy-Report-Only', value: CSP_REPORT_ONLY },
        ],
      },
    ];
  },

  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = config.externals || [];
      if (Array.isArray(config.externals)) {
        config.externals.push(function({ request }, callback) {
          if (request === 'xlsx') {
            return callback(null, 'commonjs xlsx');
          }
          callback();
        });
      }
    }
    return config;
  },
};

module.exports = withSerwist(withNextIntl(nextConfig));

// =========================================================
// 🚨 Sentry Configuration (مستقبل میں Use کرنے کے لیے تیار)
// فی الحال Comment کر دیا گیا ہے تاکہ Build تیز ہو۔
// جب آپ Sentry کو فعال کرنا چاہیں تو اسے Uncomment کر دیں۔
// =========================================================
// const { withSentryConfig } = require("@sentry/nextjs");
// module.exports = withSentryConfig(module.exports, {
//   org: "ai-ustaad",
//   project: "javascript-nextjs",
//   silent: !process.env.CI,
//   widenClientFileUpload: true,
//   webpack: {
//     automaticVercelMonitors: true,
//     treeshake: {
//       removeDebugLogging: true,
//     },
//   },
// });
