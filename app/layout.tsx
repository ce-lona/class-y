import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import { PwaRegister } from "@/components/pwa-register";
import { fontVariables } from "./fonts";
import { Providers } from "./providers";
import { SITE_URL } from "@/constants/site";
import "./globals.css";

const description =
  "class-y verbindet Kurstracking für Trainer:innen mit Monitoring und Gutschriften für Gyms und Studios. Als App installierbar, ohne App-Store.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "class-y · Kurstracking für Gyms, Studios und Trainer:innen",
  description,
  applicationName: "class-y",
  openGraph: {
    type: "website",
    siteName: "class-y",
    locale: "de_DE",
    title: "class-y · Kurstracking für Gyms, Studios und Trainer:innen",
    description,
  },
  twitter: { card: "summary_large_image" },
  appleWebApp: {
    title: "class-y",
    statusBarStyle: "default",
  },
  icons: {
    apple: "/icons/apple-touch-icon.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="de"
      className={`${fontVariables} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <Providers>{children}</Providers>
          <PwaRegister />
        </ThemeProvider>
      </body>
    </html>
  );
}
