import type { Metadata } from "next";
import * as Sentry from "@sentry/nextjs";
import "./globals.css";
import Providers from "./providers";
import ClientWrapper from "./ClientWrapper"; // 🚀 FIX: ClientWrapper امپورٹ کیا گیا ہے
import enMessages from "../messages/en.json";
import ServiceWorkerRegister from "@/components/gap/ServiceWorkerRegister";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return {
    title: "EduPilot | School Management System",
    description: "Next-gen school management and administration platform.",
    manifest: "/manifest.json",
    icons: {
      icon: [{ url: "/branding/favicon.svg", type: "image/svg+xml" }],
      apple: [{ url: "/branding/logo.svg", type: "image/svg+xml" }],
    },
    openGraph: {
      title: "EduPilot | School Management System",
      description: "Next-gen school management and administration platform.",
      images: [{ url: "/branding/cover.svg", width: 1600, height: 600 }],
    },
    themeColor: "#3b82f6",
    other: {
      ...Sentry.getTraceData(),
    },
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu:wght@400;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <ServiceWorkerRegister />
        <Providers
          locale="en"
          messages={enMessages}
        >
          {/* 🚀 FIX: پوری ایپ کو ClientWrapper کے اندر لپیٹ دیا گیا ہے */}
          <ClientWrapper>
            {children}
          </ClientWrapper>
        </Providers>
      </body>
    </html>
  );
}
