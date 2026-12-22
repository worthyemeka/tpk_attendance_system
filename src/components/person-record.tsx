import { useId, type ReactNode } from "react";
import { FiChevronRight } from "react-icons/fi";

type PersonProps = {
  name: string;
  badge?: ReactNode;
  avatar: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
  onOpen: () => void;
  card?: boolean;
};

/** One profile action and one reading order for both directory layouts. */
export function PersonRecord({ name, badge, avatar, detail, children, onOpen, card }: PersonProps) {
  const description = useId();
  return (
    <button type="button" className={card ? "person-entry person-card" : "person-entry"}
      onClick={onOpen} aria-label={`Open ${name}’s profile`} aria-describedby={description}>
      <span className="person-portrait" aria-hidden="true">{avatar}</span>
      <span className="person-heading">
        <strong>{name}{badge}</strong>
        {detail && <span>{detail}</span>}
      </span>
      <FiChevronRight className="person-arrow" aria-hidden="true" />
      {children && <span className="person-info" id={description}>{children}</span>}
    </button>
  );
}

/** A small flower beside the title, drawn in the portal colours. */
export function TitleFlower({colour}: {colour: string}) {
  return (
    <svg className="title-flower" width="38" height="38" viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <g transform="rotate(12 22 22)" stroke="#231f4b" strokeWidth="1.8" strokeLinecap="round">
        <path fill={colour} d="M15 9C16 -1 28 -1 29 9C38 4 44 15 35 21C46 25 40 38 30 34C29 45 15 45 14 34C4 38 -2 26 9 21C0 15 6 4 15 9Z"/>
        <path d="M18 17v3m8-3v3M16 24q6 9 12 0" strokeWidth="2.4"/>
      </g>
    </svg>
  );
}
