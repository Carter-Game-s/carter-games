import { pageMetadata } from "@/lib/site/urls";
import type { ReactNode } from "react";
export const metadata = { ...pageMetadata("/soundboard", "Soundboard") };
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
