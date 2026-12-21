import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SKP School Suite — Student & Fee Management",
  description: "Modern, all-in-one school management: students, fees, exams, attendance, transport, and more.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
