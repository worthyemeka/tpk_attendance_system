import { DiscussionNav } from "@/components/discussion-nav";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata("/account/discussions");
export default function Layout({ children }: { children: React.ReactNode }) { return <div className="talk-space"><DiscussionNav/>{children}</div>; }
