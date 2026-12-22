import Image from "next/image";
import Link from "next/link";
import { FiArrowUpRight, FiCheckCircle, FiHome, FiPlusCircle, FiUser, FiUserPlus } from "react-icons/fi";

const familyLinks = [
  { href: "/check-in/parent", icon: FiCheckCircle, short: "Check-in", title: "Check in my children", hint: "Use your registered phone number to choose who’s here today.", photo: 10 },
  { href: "/check-in/parent?flow=new", icon: FiPlusCircle, short: "Register", title: "Register my family", hint: "First time here? Add your family details and check in for service.", photo: 4 },
  { href: "/families/add-child", icon: FiUserPlus, short: "Sibling", title: "Add a sibling", hint: "Add another child to your family using the same guardian details.", photo: 5 },
];

export function PublicHome() {
  return (
    <div className="welcome-page" id="home">
      <div className="welcome-note">New to TribePetra Kids? <Link href={familyLinks[1].href}>Register your family</Link></div>
      <section className="welcome-hero">
        <Image src="/parent/slides/slide-9.jpeg" alt="" priority fill sizes="100vw" />
        <header>
          <Link className="welcome-brand" href="/"><Image src="/brand/tpk-logo.png" alt="" width={66} height={66} priority />TribePetra Kids</Link>
          <nav aria-label="Family services">
            <a href="#family">Family services</a>
            <Link href={familyLinks[2].href}>Add a sibling</Link>
          </nav>
          <Link className="welcome-button" href="/teacher/login"><FiUser/>Teacher sign in</Link>
        </header>
        <div className="welcome-intro">
          <span>Petra Church · Mabushi</span>
          <h1>A place to grow<br/>and belong.</h1>
          <p>Welcome to TribePetra Kids. Check your children in for Sunday or register your family for the first time.</p>
          <div>
            <Link className="welcome-button" href={familyLinks[0].href}>Check in my children <FiArrowUpRight/></Link>
            <Link className="welcome-button welcome-secondary" href={familyLinks[1].href}>Register my family</Link>
          </div>
        </div>
      </section>
      <section className="welcome-family" id="family">
        <h2>How can we help your family?</h2>
        <div>
          {familyLinks.map(({ href, title, hint, photo }) => (
            <Link key={href} href={href}>
              <Image src={`/parent/slides/slide-${photo}.jpeg`} width={560} height={340} sizes="(max-width:760px) 92px, 32vw" alt=""/>
              <span><strong>{title}</strong><small>{hint}</small></span>
              <FiArrowUpRight/>
            </Link>
          ))}
        </div>
      </section>
      <footer>Need help? Ask a volunteer at the check-in desk.</footer>
      <nav className="tpk-dock" aria-label="Family navigation">
        <a href="#home"><FiHome/>Home</a>
        {familyLinks.map(({href,icon:Icon,short})=><Link key={href} href={href}><Icon/>{short}</Link>)}
        <Link href="/teacher/login"><FiUser/>Teachers</Link>
      </nav>
    </div>
  );
}
