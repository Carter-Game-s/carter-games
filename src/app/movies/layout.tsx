import { pageMetadata } from "@/lib/site/urls";
import type { ReactNode } from "react";
export const metadata = { ...pageMetadata("/movies", "Movies & TV") };
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
