import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfilePage } from "@/components/ProfilePage";
import { Page as PageFrame } from "@/components/ui";

export const metadata: Metadata = { title: "Hồ sơ · UHF Bridge Monitor" };

export default function Page({ params }: PageProps<"/users/[id]">) {
  return (
    <Suspense fallback={<PageFrame title="Đang tải hồ sơ" />}>
      {params.then(({ id }) => <ProfilePage id={id} />)}
    </Suspense>
  );
}
