"use client";

import { useState } from "react";
import { FiSliders } from "react-icons/fi";

/** Precedes the optional fields in a responsive directory toolbar. */
export function FilterToggle({ active }: { active: number }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <button className="filter-toggle" type="button" aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>
      <FiSliders aria-hidden="true" /> Filters{active > 0 && ` (${active})`}
    </button>
  );
}
