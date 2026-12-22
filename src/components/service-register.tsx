import type { ReactNode } from "react";
import { FiDownload, FiInbox, FiSearch } from "react-icons/fi";
import "./service-register.css";

type Props = {
  title: string;
  count: number;
  query: string;
  onQuery: (value: string) => void;
  onExport: () => void;
  filter: ReactNode;
  tabs?: ReactNode;
  onClear?: () => void;
  loading?: boolean;
  error?: string;
  empty: string;
  children: ReactNode;
};

export function ServiceRegister({
  title, count, query, onQuery, onExport, filter, tabs, onClear,
  loading, error, empty, children,
}: Props) {
  const filtered = !!query || !!onClear;
  const noRows = count === 0;
  return (
    <section className="panel service-register" aria-label={title}>
      <div className="register-title">
        <h2>{title}</h2>
        {!error && (!loading || !noRows) &&
          <span>{count} {filtered ? (count === 1 ? "result" : "results") : (count === 1 ? "child" : "children")}</span>}
      </div>
      {tabs && <div className="register-tabs" role="group" aria-label="Pickup status">{tabs}</div>}
      <div className="register-tools">
        <label className="register-search">
          <FiSearch aria-hidden />
          <input type="search" aria-label="Search child or guardian" placeholder="Search by name"
            value={query} onChange={event => onQuery(event.target.value)} />
        </label>
        <div className="register-filter">{filter}</div>
        <button className="register-export" type="button" onClick={onExport} disabled={noRows || !!error}>
          <FiDownload aria-hidden />Export PDF
        </button>
      </div>
      {error ? <p role="alert" className="error">{error}</p> : noRows ? (
        <div className="register-empty" role="status">
          {filtered ? <FiSearch aria-hidden /> : <FiInbox aria-hidden />}
          <span>{loading ? "Loading records…" : filtered ? "No matching children." : empty}</span>
          {filtered && !loading && (
            <button type="button" onClick={() => { onQuery(""); onClear?.(); }}>
              {onClear ? "Clear filters" : "Clear search"}
            </button>
          )}
        </div>
      ) : children}
    </section>
  );
}
