import "./globals.css";
import "./tour.css";
import type { Metadata } from "next";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: "RISA Growth Command Center · CampusFest Bengaluru",
  description: "Attendee-growth command center with a grounded AI copilot (RISA Labs Growth APM assignment).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
