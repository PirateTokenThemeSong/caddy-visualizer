import type { Metadata, Viewport } from "next";
import {
  Geist_Mono,
  Inter,
  Inter_Tight,
  Martian_Mono,
  Schibsted_Grotesk,
} from "next/font/google";

import { DesignProvider } from "@/components/design/design-provider";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { THEME_COLORS } from "@/design";
import { getMessages } from "@/messages/server";
import { getDesign } from "@/server/design";

import "./globals.css";

// Self-hosted at build time; the browser never contacts Google.
// All font variables sit on <html> so switching the design needs no new class
// names; a font file is only downloaded once the active design's CSS uses its
// family. The "Schaltplan" fonts are not preloaded: the default is "Klassisch".
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const interTight = Inter_Tight({
  subsets: ["latin"],
  weight: ["300", "400"],
  variable: "--font-inter-tight",
});
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});
const schibsted = Schibsted_Grotesk({
  subsets: ["latin"],
  variable: "--font-schibsted",
  preload: false,
});
const martianMono = Martian_Mono({
  subsets: ["latin"],
  variable: "--font-martian-mono",
  preload: false,
});

const FONT_VARIABLES = [inter, interTight, geistMono, schibsted, martianMono]
  .map((font) => font.variable)
  .join(" ");

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return {
    title: { default: t.app.name, template: `%s · ${t.app.name}` },
    description: t.app.description,
    // Admin UI: never index.
    robots: { index: false, follow: false },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const colors = THEME_COLORS[await getDesign()];
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: colors.light },
      { media: "(prefers-color-scheme: dark)", color: colors.dark },
    ],
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const design = await getDesign();
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-design={design}
      className={FONT_VARIABLES}
    >
      <body className="min-h-dvh antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <DesignProvider design={design}>{children}</DesignProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
