import { PublicHome } from "@/components/public-home";
import { pageMetadata, SITE_URL } from "@/lib/seo";

export const metadata = pageMetadata("/");

export default function HomePage() {
  return <><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: "TribePetra Kids", alternateName: "TPK Mabushi", url: SITE_URL, publisher: { "@type": "Organization", name: "TribePetra Kids — Petra Church, Mabushi (Regional) Campus", url: SITE_URL, logo: `${SITE_URL}/brand/tpk-logo.png` } }).replace(/</g, "\\u003c") }} /><PublicHome /></>;
}
