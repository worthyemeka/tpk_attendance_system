"use client";

import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";

type Props = ComponentPropsWithoutRef<"table"> & {
  /** Each stacked cell needs data-label. Matrix views keep their column comparisons. */
  layout?: "auto" | "stack" | "scroll";
  /** Optional alternative to field-by-field stacking for narrow containers. */
  compact?: ReactNode;
  numbered?: boolean;
  actions?: boolean;
  "aria-label": string;
};

export function DataTable({layout="auto", numbered, actions, compact, children, ...props}: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const [simple,setSimple]=useState(false);
  // Infer labels only for flat record lists. Comparison matrices and grouped
  // headers retain horizontal scrolling and keyboard navigation.
  useEffect(()=>{
    const table=viewport.current?.querySelector("table");
    if(layout==="scroll" || compact || !table) return;
    const head=table.tHead;
    const labels=head?.rows.length===1 ? Array.from(head.rows[0].cells,cell=>cell.textContent?.trim()||"") : [];
    const rows=Array.from(table.tBodies).flatMap(body=>Array.from(body.rows)).filter(row=>row.cells.length>1);
    const eligible=labels.length>=3 && labels.every((label,i)=>label || i===labels.length-1)
      && rows.length>0 && rows.every(row=>row.cells.length===labels.length &&
        Array.from(row.cells).every(cell=>cell.colSpan===1 && cell.rowSpan===1));
    if(layout==="auto") setSimple(eligible);
    if(!eligible) return;
    const added:HTMLTableCellElement[]=[];
    for(const row of rows)Array.from(row.cells).forEach((cell,i)=>{
      if(labels[i]&&!cell.hasAttribute("data-label")){
        cell.dataset.label=labels[i];
        added.push(cell);
      }
    });
    return ()=>added.forEach(cell=>delete cell.dataset.label);
  },[layout,children,compact]);
  const [overflow, setOverflow] = useState(false);
  const [end, setEnd] = useState(false);

  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const measure = () => {
      const limit = node.scrollWidth - node.clientWidth;
      setOverflow(limit > 1);
      setEnd(node.scrollLeft >= limit - 2);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    node.addEventListener("scroll", measure, {passive:true});
    measure();
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", measure);
    };
  }, []);

  return <div className="data-table" data-layout={layout==="auto" ? (simple && !compact?"stack":"scroll") : layout} data-numbered={numbered} data-actions={actions}>
    {compact && <div className="table-compact" role="group" aria-label={props["aria-label"]}>{compact}</div>}
    {overflow && <div className="data-table-hint" aria-hidden="true">{end ? "← Scroll back" : "Scroll for more →"}</div>}
    <div className="data-table-viewport" ref={viewport} tabIndex={overflow ? 0 : undefined}
      role={overflow ? "region" : undefined} aria-label={overflow ? props["aria-label"]+" columns" : undefined}
      onKeyDown={event => {
        if (!overflow || event.target !== event.currentTarget || event.altKey || event.metaKey || event.ctrlKey) return;
        const node = event.currentTarget;
        const step = Math.max(100, Math.round(node.clientWidth / 2));
        switch (event.key) {
          case "ArrowLeft": node.scrollLeft -= step; break;
          case "ArrowRight": node.scrollLeft += step; break;
          case "Home": node.scrollLeft = 0; break;
          case "End": node.scrollLeft = node.scrollWidth; break;
          default: return;
        }
        event.preventDefault();
      }}>
      <table {...props}>{children}</table>
    </div>
  </div>;
}

export function TableMessage({columns,children}:{columns:number;children:ReactNode}) {
  return <tr><td colSpan={columns}><span className="table-message" role="status">{children}</span></td></tr>;
}
