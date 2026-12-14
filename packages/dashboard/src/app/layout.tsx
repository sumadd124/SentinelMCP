import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "../components/AppShell";

export const metadata: Metadata = {
  title: "SentinelMCP — Zero-Trust MCP Security Gateway & Command Center",
  description:
    "Real-time MCP security monitoring, HMAC-SHA256 capability enforcement, prompt guardrails, and Saga transaction rollback recovery.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
