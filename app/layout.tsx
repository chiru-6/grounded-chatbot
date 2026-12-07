import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Grounded — Your knowledge, in conversation",
  description: "A private assistant that answers from your documents, with citations and an accuracy lab.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
