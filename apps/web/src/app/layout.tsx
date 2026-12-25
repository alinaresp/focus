import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { ThemeProvider } from "next-themes";
import { headers } from "next/headers";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { ApiProvider } from "../components/api/api-provider";
import { NavigationNotice } from "../components/shell/navigation-notice";
import { NONCE_HEADER } from "../server/security-headers";
import "../i18n/types";
import "./globals.css";

const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-jakarta",
});
const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-jetbrains",
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app");
  return {
    title: { default: t("name"), template: t("titleTemplate") },
    description: t("description"),
  };
}

// Hasta los bordes de la pantalla. `body` deja libres los de arriba y los lados; lo que toca el de
// abajo, y lo fijo o modal (que no hereda ese margen), suma el suyo.
export const viewport: Viewport = { viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Leerlo hace dinámicas todas las páginas: una hecha al compilar no llevaría el nonce de la petición
  // y el navegador no ejecutaría sus scripts.
  const nonce = (await headers()).get(NONCE_HEADER);
  return (
    // next-themes pone la clase del tema en <html> antes de hidratar.
    <html lang="es" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="bg-background text-foreground pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] font-sans text-base antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          {...(nonce === null ? {} : { nonce })}
        >
          <NextIntlClientProvider>
            <NavigationNotice />
            <ApiProvider>{children}</ApiProvider>
          </NextIntlClientProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
