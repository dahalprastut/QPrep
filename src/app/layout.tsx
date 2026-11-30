import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Inconsolata } from "next/font/google";
import "./globals.css";

// Q type: Plus Jakarta Sans for everything (500 body, 700 headings, 800 wordmark), Inconsolata for code and math.
const body = Plus_Jakarta_Sans({ variable: "--font-body", subsets: ["latin"], weight: ["500", "600", "700", "800"] });
const code = Inconsolata({ variable: "--font-code", subsets: ["latin"], weight: ["400", "600"] });

export const metadata: Metadata = {
  title: { default: "QPrep — learn anything, remember it for good", template: "%s · QPrep" },
  description: "QPrep checks what you know, builds a daily plan around your schedule, and brings every topic back at the right moment so it sticks.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "QPrep", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf8f5" },
    { media: "(prefers-color-scheme: dark)", color: "#100e1a" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${code.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
