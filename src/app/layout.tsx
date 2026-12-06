import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { SKY_HINT_SCRIPT } from "@/components/sky/hint";
import { PageNotices } from "@/components/notices";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Hemmafix",
  description: "Familjens att-göra-lista",
  applicationName: "Hemmafix",
  appleWebApp: { capable: true, title: "Hemmafix", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="sv" className={`${geistSans.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Runs from the server's HTML before the first paint; a soft navigation never runs it again. */}
        <script dangerouslySetInnerHTML={{ __html: SKY_HINT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
          <PageNotices />
        </ThemeProvider>
      </body>
    </html>
  );
}
