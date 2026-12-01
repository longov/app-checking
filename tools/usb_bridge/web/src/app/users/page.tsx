import type { Metadata } from "next";
import { UsersPage } from "@/components/UsersPage";

export const metadata: Metadata = { title: "Người dùng · UHF Bridge Monitor" };

export default function Page() {
  return <UsersPage />;
}
