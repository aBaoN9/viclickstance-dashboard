import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ViClickStance Dashboard",
  description: "Workspace quản lý quy trình xây dựng dataset ViClickStance"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
