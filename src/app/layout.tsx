import { rootMetadata } from "@/lib/seo";
import "./globals.css";
import "./typography.css";
import "./dropdowns.css";
import "./responsive-ui.css";
import "./check-in.css";
import "./teacher-layout.css";
import "./loading.css";
import "../components/admin-topbar-responsive.css";
import "./mobile-dashboard.css";

import { AppShell } from "@/components/app-shell";
import { GlobalDropdowns } from "@/components/app-dropdown";
import { DisplayTypography } from "@/components/display-typography";

import "../components/dashboard-ux.css";
import "../components/notifications.css";
import "../components/dashboard-refinements.css";
import "../components/people-polish.css";
import "./workspace.css";
import "./public-journeys.css";
import "./welcome.css";
import "./navigation.css";
import "./fields.css";
import "./directories.css";
import "../components/data-table.css";
import "../components/record-card.css";
import "../components/staff-records.css";
import "../components/teacher-surfaces.css";
import "./overlays.css";
import "./portal.css";
import "./dashboard-spacing.css";
import "./control-spacing.css";
import "./classroom-cards.css";
import "./teacher-page-polish.css";
export const metadata = rootMetadata;
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><AppShell>{children}</AppShell><GlobalDropdowns /><DisplayTypography /></body></html>;
}
