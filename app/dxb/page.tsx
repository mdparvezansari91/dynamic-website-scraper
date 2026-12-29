"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Copy, Download, FileSpreadsheet, LoaderCircle, Play, Table2 } from "lucide-react";

type Result = { source: string; title: string; columns: string[]; rows: string[][]; pagesRead: number; totalRows: number; stopReason: string; truncated: boolean };

const DEFAULT_URL = "https://dxbinteract.com/dubai-house-prices/valuation/23376679";

export default function DxbPage() {
  const [url, setUrl] = useState(DEFAULT_URL);
  const [maxPages, setMaxPages] = useState("10");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const json = useMemo(() => result ? JSON.stringify({
    source: result.source, title: result.title, pagesRead: result.pagesRead,
    totalRows: result.totalRows, columns: result.columns,
    rows: (Array.isArray(result.rows) ? result.rows : []).map(values => Object.fromEntries((Array.isArray(result.columns) ? result.columns : []).map((column, index) => [column || "column_" + (index + 1), values?.[index] || ""])))
  }, null, 2) : "", [result]);

  async function extract() {
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/dxb", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, maxPages: Number(maxPages) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "DXB extraction failed.");
      setResult({ ...data, columns: Array.isArray(data.columns) ? data.columns : [], rows: Array.isArray(data.rows) ? data.rows : [], pagesRead: Number(data.pagesRead) || 0, totalRows: Number(data.totalRows) || (Array.isArray(data.rows) ? data.rows.length : 0) });
    } catch (e) { setError(e instanceof Error ? e.message : "Unexpected error."); }
    finally { setBusy(false); }
  }

  async function copyJson() {
    if (!json) return;
    await navigator.clipboard.writeText(json); setCopied(true); setTimeout(() => setCopied(false), 1500);
  }

  function downloadJson() {
    if (!json) return;
    const blob = new Blob([json], { type: "application/json" }); const href = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = href; a.download = "dxb-interact-data.json"; a.click(); URL.revokeObjectURL(href);
  }

  function downloadCsv() {
    if (!result) return;
    const csvCell = (value: string) => '"' + (value || "").replace(/"/g, '""') + '"';
    const csv = [result.columns, ...result.rows].map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["\\uFEFF", csv], { type: "text/csv;charset=utf-8" }); const href = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = href; a.download = "dxb-interact-data.csv"; a.click(); URL.revokeObjectURL(href);
  }

  return <main className="shell">
    <header className="top"><Link href="/" className="brand" style={{ color: "var(--text)", textDecoration: "none" }}>⌁ crawlspace<b>.</b></Link><div className="status"><i/> DXB INTERACT EXTRACTOR</div></header>
    <section className="hero"><div className="eyebrow">SPECIALIZED CONNECTOR / DUBAI PROPERTY DATA</div><h1>DXB Interact<br/><span style={{ color: "var(--accent)" }}>report extractor.</span></h1><p>Collect every page of a DXB Interact report, including Oracle APEX tables that paginate without changing the URL. Combine the rows into one dataset and export JSON or CSV.</p></section>
    <section className="dxb-layout">
      <div className="panel">
        <div className="head"><h2>Report settings</h2><span className="step">STEP 01</span></div>
        <label className="label" htmlFor="dxb-url">DXB INTERACT REPORT URL</label>
        <input id="dxb-url" className="field" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://dxbinteract.com/..." />
        <label className="label" htmlFor="dxb-pages">MAXIMUM PAGES TO COLLECT</label>
        <select id="dxb-pages" className="field" value={maxPages} onChange={e => setMaxPages(e.target.value)}>
          <option value="1">1 page</option><option value="5">5 pages</option><option value="10">10 pages</option><option value="20">20 pages</option><option value="30">30 pages</option><option value="50">50 pages</option>
        </select>
        <button className="go" disabled={busy || !url.trim()} onClick={extract}>{busy ? <><LoaderCircle size={15} className="spin"/> Reading report pages…</> : <>Extract all report pages <Play size={15}/></>}</button>
        <p className="hint">Uses your server-side Firecrawl API key. The extractor clicks the report's own pagination controls, waits for AJAX rows to refresh, and removes duplicate rows.</p>
        {error && <div className="error">{error}</div>}
        {result && <div className="dxb-stats"><div><strong>{result.pagesRead}</strong><span>Pages read</span></div><div><strong>{result.totalRows.toLocaleString()}</strong><span>Rows collected</span></div></div>}
      </div>
      <div className="panel">
        <div className="head"><h2>Collected data</h2><span className="step">STEP 02</span></div>
        {result ? <>
          <div className="bar"><span className="pill">{result.truncated ? "PAGE LIMIT REACHED" : "EXTRACTION COMPLETE"}</span><div className="dxb-actions"><button className="smallbtn" onClick={copyJson}><Copy size={12}/> {copied ? "Copied" : "Copy JSON"}</button><button className="smallbtn" onClick={downloadJson}><Download size={12}/> JSON</button><button className="smallbtn" onClick={downloadCsv}><FileSpreadsheet size={12}/> CSV</button></div></div>
          <p className="hint">{result.title} · {result.pagesRead} pages · {result.totalRows} unique rows</p>
          {result.truncated && <p className="dxb-warning">The selected page limit was reached. Increase the limit and run again to collect more pages.</p>}
          <div className="dxb-table-wrap"><table className="dxb-table"><thead><tr>{(Array.isArray(result.columns) ? result.columns : []).map((column, i) => <th key={i}>{column || "Column " + (i + 1)}</th>)}</tr></thead><tbody>{(Array.isArray(result.rows) ? result.rows : []).slice(0, 100).map((row, i) => <tr key={i}>{(Array.isArray(result.columns) ? result.columns : []).map((_, j) => <td key={j}>{row?.[j] || "—"}</td>)}</tr>)}</tbody></table></div>
          {result.rows.length > 100 && <p className="hint">Previewing first 100 rows. All {result.totalRows} rows are included in the downloads.</p>}
        </> : <div className="empty"><div><Table2 size={36} color="var(--accent)"/><h3>Waiting for a DXB report</h3><p>Paste a report URL or use the default valuation report, choose a page limit, and start extraction.</p></div></div>}
      </div>
    </section>
    <footer className="foot"><Link href="/" style={{ color: "inherit", textDecoration: "none" }}><ArrowLeft size={12} style={{ verticalAlign: "-2px" }}/> BACK TO GENERAL SCRAPER</Link><span>DXB INTERACT / AJAX PAGINATION</span></footer>
  </main>;
}
