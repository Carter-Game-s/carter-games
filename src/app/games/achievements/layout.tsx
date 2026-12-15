import { pageMetadata } from "@/lib/site/urls";
import type { ReactNode } from "react";
export const metadata = {
  ...pageMetadata("/games/achievements", "Achievements"),
};
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
