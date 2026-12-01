import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Communautés SUP’RH — Vote",
  description: "Plateforme de vote des communautés SUP’RH : inscription, validation de la communauté et vote en ligne.",
  applicationName: "Communautés SUP’RH",
  openGraph: {
    title: "Communautés SUP’RH — Vote",
    description: "Plateforme de vote des communautés SUP’RH.",
    images: ["/logo-suprh.png"],
    locale: "fr_FR",
    type: "website"
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#07558b"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fr"><body>{children}</body></html>;
}
