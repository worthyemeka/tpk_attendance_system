import { reportCampus } from "./report-export";
import { mediaUrl, readTeacherSession } from "./session";
import { pdfInitials } from "./table-pdf";
export type PrintIdentity = {name:string;profileImageUrl?:string|null;label?:string};

type PrintStat = { label: string; value: string | number; note?: string };
type PrintSection = {
  title: string;
  rows: { label: string; value: string | number }[];
};

const escapeHtml = (value: string | number | null | undefined) =>
  String(value ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

export function reportHeader() {
  const base = escapeHtml(window.location.origin);
  return `<header class="brand"><img src="${base}/brand/petra-logo.jpg" alt="Petra" />
    <img src="${base}/brand/tpk-logo.png" alt="TPK" />
    <strong>TribePetra Kids</strong><span>${escapeHtml(reportCampus())}</span></header>`;
}

export const reportStyles = () => `
  @font-face{font-family:Outfit;src:url("${escapeHtml(window.location.origin)}/fonts/outfit.woff2") format("woff2");font-weight:100 900}
  @page{size:A4;margin:14mm}
  *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  body{margin:0;color:#231f48;background:white;font:400 11px/1.42 Outfit,Arial,sans-serif}
  .brand{display:flex;align-items:center;gap:10px;padding-bottom:12px;border-bottom:3px solid #ffca40;margin-bottom:24px;font-size:17px}
  .brand img{width:42px;height:42px;object-fit:contain}
  .brand span{margin-left:auto;background:#eee9ff;padding:6px 12px;border-radius:22px;font-size:12px;font-weight:600}
  .eyebrow{font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:#66549c;margin:0 0 4px}
  h1{font-size:32px;letter-spacing:-1px;line-height:1.15;margin:0;overflow-wrap:anywhere}
  .subtitle,h1+p{font-size:14px;color:#615e77;margin:7px 0 21px}
  .stats,.summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:9px;margin-bottom:24px;break-inside:avoid}
  .stat,.summary>div{padding:13px;background:#fff0bf;border-radius:14px}
  :is(.stats,.summary)>div:nth-child(2){background:#daf4eb}
  :is(.stats,.summary)>div:nth-child(3){background:#eee9ff}
  :is(.stats,.summary)>div:nth-child(4){background:#ffe2d3}
  .stat strong,.summary b{font-size:24px;display:block;line-height:1.15;margin-bottom:4px}
  .stat small{display:block;color:#59536a}
  .table-title,.footer,.notice{display:flex;align-items:center;justify-content:space-between;gap:10px}
  h2,.table-title{break-after:avoid;margin:18px 0 8px}
  h2{font-size:18px}.table-title h2{margin:0}.generated{color:#615e77;font-size:10px;text-align:right}.generated b,.notice b{display:block}
  table{width:100%;border-collapse:separate;border-spacing:0;font-size:11px}
  thead{display:table-header-group}tr,.detail,.notice,.footer,.report-end{break-inside:avoid}
  th,td{text-align:left;vertical-align:top;padding:7px 8px;overflow-wrap:anywhere;white-space:pre-line}
  th{background:#231f48;color:white;font-weight:600}th:first-child{border-radius:9px 0 0 9px}th:last-child{border-radius:0 9px 9px 0}
  tr:nth-child(even) td{background:#f7f6fb}td{border-bottom:1px solid #eceaf3}
  .detail,.notice{margin-top:18px;border-radius:12px;padding:14px;background:#f7f6fb}
  .detail h3{margin:0 0 6px}.detail-row{display:grid;grid-template-columns:1fr 2fr;gap:12px;padding:4px;overflow-wrap:anywhere}
  .notice{background:#fff6da;justify-content:flex-start}.footer{margin-top:10px;font-weight:600;color:#635d7b}
  @media screen{body{max-width:900px;margin:auto;padding:32px}}
`;

export function printBrandedDocument({
  eyebrow,
  title,
  subtitle,
  stats = [],
  columns,
  rows,
  sections = [],
  confidential = true,
  identity,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  stats?: PrintStat[];
  columns: string[];
  rows: (string | number | null | undefined)[][];
  sections?: PrintSection[];
  confidential?: boolean;
  identity?:PrintIdentity;
}) {
  // The noopener popup flag can make Safari/Chrome return null here, leaving
  // a PDF button that appears to do nothing. Open it during the click event,
  // then sever the opener before writing the document.
  const page = window.open("", "_blank", "popup,width=960,height=760");
  if (!page) return;
  page.opener = null;
  const generated = new Intl.DateTimeFormat("en-NG", {
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date());
  page.document.write(`<!doctype html>
    <html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${reportStyles()}</style></head><body>
    ${reportHeader()}
    ${identity ? printIdentityHeader(identity) : ""}
    <p class="eyebrow">${escapeHtml(eyebrow)}</p><h1>${escapeHtml(title)}</h1><p class="subtitle">${escapeHtml(subtitle)}</p>
    ${stats.length ? `<section class="stats">${stats.map((stat) => `<div class="stat"><strong>${escapeHtml(stat.value)}</strong><span>${escapeHtml(stat.label)}</span>${stat.note ? `<small>${escapeHtml(stat.note)}</small>` : ""}</div>`).join("")}</section>` : ""}
    <div class="table-title"><h2>Records</h2><div class="generated">Generated on<b>${escapeHtml(generated)}</b></div></div>
    <table><thead><tr>${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${columns.length}">No records found for this export.</td></tr>`}</tbody></table>
    ${sections.length ? `<section class="details">${sections.map((section) => `<article class="detail"><h3>${escapeHtml(section.title)}</h3>${section.rows.map((row) => `<div class="detail-row"><span>${escapeHtml(row.label)}</span><b>${escapeHtml(row.value)}</b></div>`).join("")}</article>`).join("")}</section>` : ""}
    <div class="report-end">${confidential ? `<section class="notice"><div><b>Confidential information</b>This document contains TPK information. Please handle responsibly and share only with authorised Petra leaders.</div></section>` : ""}
    ${printDownloaderFooter()}
    <footer class="footer">TribePetra Kids &nbsp; · &nbsp; ${escapeHtml(reportCampus())}</footer></div>
    <script>window.addEventListener('load',async function(){await document.fonts.ready;window.focus();window.print()})</script></body></html>`);
  page.document.close();
}

/** Explicit subject identity belongs at the beginning, never a repeated downloader header. */
export function printIdentityHeader(identity?:PrintIdentity):string {
  const person=identity;
  if(!person)return "";
  const source=mediaUrl(person.profileImageUrl);
  return `<section style="display:flex;align-items:center;gap:12px;margin:18px 0;break-inside:avoid"><span style="position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;border:1px solid #e8dccb;border-radius:50%;overflow:hidden;background:#f5efe5;color:#795b38;font:bold 14px Arial">${escapeHtml(pdfInitials(person.name))}${source?`<img alt="" src="${escapeHtml(source)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" onerror="this.remove()"/>`:""}</span><div><small style="display:block;color:#68758b;margin-bottom:4px">${escapeHtml(person.label||"Downloaded by")}</small><strong style="font:700 14px Arial;color:#203451">${escapeHtml(person.name)}</strong></div></section>`;
}

export function printDownloaderFooter():string {
  const session=readTeacherSession();
  if(!session)return "";
  return `<div style="margin-top:12px;padding-top:8px;border-top:1px solid #e3e7ed;color:#68758b;font-size:10px;break-inside:avoid">Downloaded by ${escapeHtml(session.name||`${session.firstName} ${session.lastName}`)}</div>`;
}
