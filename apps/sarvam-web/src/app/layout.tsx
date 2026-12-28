import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lyceum demo — learn Express.js out loud",
  description:
    "Try one interactive Express.js lesson. Ask Lyceum for hints in Hinglish, edit code and run tests in the browser. Chat and voice have daily limits.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
