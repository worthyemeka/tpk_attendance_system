import { pageMetadata } from "@/lib/seo";
import { TransfersWorkspace } from "@/components/transfers-workspace";

export const metadata = pageMetadata("/account/transfers");
export default function TransfersPage() { return <TransfersWorkspace />; }
