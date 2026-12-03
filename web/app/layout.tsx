import type { Metadata } from "next";
import "./globals.css";
import "./styles/arcade.css";
import "./styles/brutalist.css";
import "./styles/jelly.css";
import "./styles/gnar.css";
import { STYLE_INIT } from "@/lib/style";

export const metadata: Metadata = {
  title: "ONS — Operating Narcisystem",
  description: "Personal life-tracking dashboard and CFB analytics engine",
};



export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The phone browser bar: STYLE_INIT (and the switches) set it to the active style's frame colour */}
        <meta name="theme-color" content="#f1efe9" />
        <script dangerouslySetInnerHTML={{ __html: STYLE_INIT }} />
      </head>
      <body className="bg-frame text-ink font-sans antialiased">{children}</body>
    </html>
  );
}
