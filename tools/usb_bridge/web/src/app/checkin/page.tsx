import type { Metadata } from "next";
import { CheckInPage } from "@/components/CheckInPage";

export const metadata: Metadata = { title: "Điểm danh · UHF Bridge Monitor" };

export default function Page() {
  return <CheckInPage />;
}
