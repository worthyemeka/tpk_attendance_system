import { pageMetadata } from "@/lib/seo";
import { GlobalAdminControl } from "@/components/global-admin-control";

export const metadata = pageMetadata("/account/global/admin-control");

export default function GlobalAdminControlPage() {
  return <GlobalAdminControl />;
}
