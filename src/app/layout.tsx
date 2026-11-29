import { Suspense } from "react";
import { DemoBanner } from "@/components/demo-banner";
import { NavigationProgressBar, NavigationProgressProvider } from "@/components/navigation-progress";
import { getDictionary } from "@/i18n/server";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SlotDesk | Online booking for salons",
  description: "Booking, scheduling and payments for small service businesses.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <NavigationProgressProvider>
          <Suspense fallback={null}>
            <ProgressBar />
          </Suspense>
          <Suspense fallback={null}>
            <DemoBanner />
          </Suspense>
          {children}
        </NavigationProgressProvider>
      </body>
    </html>
  );
}

async function ProgressBar() {
  const { t } = await getDictionary();
  return <NavigationProgressBar label={t.common.loading} />;
}
