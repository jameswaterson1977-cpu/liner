import type { Metadata } from "next";
import { ArchiveManager } from "@/components/archives/ArchiveManager";

export const metadata: Metadata = { title: "Archives" };

export default function ArchivesPage() {
  return <ArchiveManager />;
}
