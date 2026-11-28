import type { Metadata } from "next";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import { appUrl } from "@/lib/email/send";
import { getStoreName } from "@/lib/store-config";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const name = await getStoreName();
  return {
    metadataBase: new URL(appUrl()),
    title: { default: name, template: `%s | ${name}` },
    description: "LED lighting across Pakistan: bulbs, panels, flood, street and strip lights, COB and SMD LEDs, drivers.",
    openGraph: { siteName: name, type: "website", locale: "en_PK" },
  };
}
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <Header />
        {children}
        <Footer />
      </body>
    </html>
  );
}
