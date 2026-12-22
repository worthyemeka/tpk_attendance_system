import type { ComponentPropsWithoutRef, ReactNode } from "react";

type Props = ComponentPropsWithoutRef<"article"> & {
  heading: ReactNode;
  footer?: ReactNode;
};

/** Give identity, facts and actions the same reading order on every grid. */
export function RecordCard({heading, footer, className="", children, ...props}: Props) {
  return <article {...props} className={`record-card ${className}`}>
    <header>{heading}</header>
    <div className="record-card-body">{children}</div>
    {footer && <footer>{footer}</footer>}
  </article>;
}
