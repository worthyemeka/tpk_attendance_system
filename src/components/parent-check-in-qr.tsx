"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FiCopy, FiDownload, FiExternalLink, FiX } from "react-icons/fi";
import { parentCheckInUrl, parentCheckInQrImage, parentCheckInQrSvg } from "@/lib/parent-check-in-link";

export function ParentCheckInQr({ close }: { close: () => void }) {
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.querySelector<HTMLButtonElement>("button")?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab" || !element) return;
      const controls = Array.from(element.querySelectorAll<HTMLElement>("button, a[href]"));
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(parentCheckInUrl);
      setMessage("Link copied.");
    } catch {
      setMessage("Please select and copy the link below.");
    }
  }

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <div ref={dialog} className="qr-modal parent-qr-dialog" role="dialog" aria-modal="true" aria-labelledby="parent-qr-title">
      <button className="close-modal" aria-label="Close QR code" onClick={close}><FiX /></button>
      <p className="eyebrow">Parent check-in</p>
      <h2 id="parent-qr-title">Scan to check in</h2>
      <p>Print this code at the entrance or share the link with parents. It opens the Sunday check-in form.</p>
      <img className="qr-image" src={parentCheckInQrImage} alt="QR code for the public parent check-in form" />
      <code>{parentCheckInUrl}</code>
      <div className="parent-qr-actions">
        <a className="solid-button" href={parentCheckInQrImage} download="TPK-parent-Sunday-check-in.png"><FiDownload /> Download PNG</a>
        <a className="outline-button" href={parentCheckInQrSvg} download="TPK-parent-Sunday-check-in.svg">SVG for print</a>
        <button className="outline-button" onClick={copyLink}><FiCopy /> Copy link</button>
        <Link className="outline-button" href="/check-in/parent"><FiExternalLink /> Open form</Link>
      </div>
      <p className="parent-qr-feedback" role="status">{message}</p>
    </div>
  </div>;
}
