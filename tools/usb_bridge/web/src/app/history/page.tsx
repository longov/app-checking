import type { Metadata } from "next";
import { HistoryPage } from "@/components/HistoryPage";

export const metadata: Metadata = { title: "Lịch sử điểm danh · UHF Bridge Monitor" };

export default function Page() {
  return <HistoryPage />;
}
