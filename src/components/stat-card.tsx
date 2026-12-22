"use client";

import type { ReactNode } from "react";
import "./stat-card.css";

export type StatCardTone = "orange" | "green" | "yellow" | "dark" | "blue" | "purple";

export function StatCard({ icon, value, title, description, tone = "orange", onClick, className = "" }: { icon: ReactNode; value: ReactNode; title: string; description: string; tone?: StatCardTone; onClick?: () => void; className?: string }) {
  const content = (
    <span className="tpk-stat-card__content" title={description}>
      <strong>{value}</strong>
      <span className="tpk-stat-card__icon" aria-hidden>{icon}</span>
      <b className="tpk-stat-card__label">{title}</b>
      {description && <small>{description}</small>}
    </span>
  );
  return <article className={`tpk-stat-card tpk-stat-card--${tone} ${className}`}>{onClick ? <button data-theme-control="surface" type="button" onClick={onClick}>{content}</button> : content}</article>;
}
