import Link from "next/link";
import { FiChevronRight, FiFilePlus, FiHelpCircle, FiUserPlus, FiUsers } from "react-icons/fi";
import { ParentPhotoSlider } from "@/components/parent-photo-slider";

const journeys = [
  { href: "/check-in/parent", icon: FiUsers, title: "Check in my children", hint: "Find your family with your registered phone number." },
  { href: "/check-in/parent?flow=new", icon: FiFilePlus, title: "Register a new family", hint: "First visit? Add your family details and check in." },
  { href: "/families/add-child", icon: FiUserPlus, title: "Add a sibling", hint: "Register another child in your existing family." },
];

export function PublicHome() {
  return (
    <div className="welcome-page">
      <ParentPhotoSlider />
      <section className="welcome-body">
        <div className="welcome-inner">
          <p className="eyebrow">TribePetra Kids</p>
          <h1>Family check-in</h1>
          <p>Welcome to Petra Mabushi. How can we help today?</p>
          <nav aria-label="Family services">
            {journeys.map(({ href, icon: Icon, title, hint }) => (
              <Link key={href} href={href}>
                <span className="journey-icon"><Icon /></span>
                <span><strong>{title}</strong><small>{hint}</small></span>
                <FiChevronRight />
              </Link>
            ))}
          </nav>
          <div className="welcome-help"><FiHelpCircle />Need help? Ask a volunteer at the check-in desk.</div>
        </div>
      </section>
    </div>
  );
}
