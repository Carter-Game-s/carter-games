import { pageMetadata } from "@/lib/site/urls";
import type { ReactNode } from "react";
export const metadata = {
  ...pageMetadata("/settings", "Settings"),
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
