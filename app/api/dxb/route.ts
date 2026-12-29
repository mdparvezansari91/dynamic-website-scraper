import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 300;

const FIRECRAWL = "https://api.firecrawl.dev";

type DxbRequest = { url?: string; maxPages?: number };

function errorMessage(value: any, fallback: string) {
  return value?.error || value?.message || fallback;
}

export async function POST(req: NextRequest) {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "FIRECRAWL_API_KEY is missing. Add it in Vercel → Project Settings → Environment Variables, then redeploy." }, { status: 503 });
  }

  let body: DxbRequest;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 }); }

  const url = (body.url || "").trim();
  let parsed: URL;
  try {
    parsed = new URL(url);
    if (parsed.protocol !== "https:" || !/(^|\.)dxbinteract\.com$/i.test(parsed.hostname)) throw new Error();
  } catch {
    return NextResponse.json({ error: "Enter a valid HTTPS DXB Interact URL (dxbinteract.com)." }, { status: 400 });
  }

  const maxPages = Math.min(Math.max(Math.floor(Number(body.maxPages) || 10), 1), 50);

  try {
    // Start a real Firecrawl browser scrape; the scrapeId keeps the same browser
    // alive for the subsequent AJAX pagination interactions.
    const initialResponse = await fetch(FIRECRAWL + "/v2/scrape", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        url: parsed.toString(),
        formats: ["html"],
        onlyMainContent: false,
        waitFor: 5000,
        maxAge: 0,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    const initial = await initialResponse.json();
    if (!initialResponse.ok || initial.success === false) {
      const limited = initialResponse.status === 429;
      const retryAfter = initialResponse.headers.get("retry-after") || "30";
      return NextResponse.json(
        { error: limited ? "Firecrawl is rate-limiting new browser sessions. Wait " + retryAfter + " seconds, then try again. Avoid starting multiple extractions at once." : errorMessage(initial, "Could not open the DXB Interact report.") },
        { status: initialResponse.status || 502, headers: limited ? { "Retry-After": retryAfter } : undefined }
      );
    }

    const scrapeId = initial.data?.metadata?.scrapeId || initial.metadata?.scrapeId || initial.scrapeId;
    if (!scrapeId) {
      return NextResponse.json({ error: "Firecrawl did not return a browser session ID. Check that your Firecrawl plan supports browser interaction." }, { status: 502 });
    }

    const browserCode = [
      "const maxPages = " + maxPages + ";",
      "const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));",
      "const clean = value => (value || '').replace(/\\s+/g, ' ').trim();",
      "const collected = [];",
      "const seen = new Set();",
      "let columns = [];",
      "let pagesRead = 0;",
      "let reportTitle = await page.title();",
      "let stopReason = 'page_limit';",
      "for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {",
      "  await page.waitForTimeout(700);",
      "  const table = page.locator('.t-Report-report').filter({ has: page.locator('tbody tr') }).first();",
      "  const tableExists = await table.count();",
      "  if (!tableExists) { stopReason = 'report_table_not_found'; break; }",
      "  const pageData = await table.evaluate(el => {",
      "    const headers = Array.from(el.querySelectorAll('thead th')).map(th => (th.innerText || th.textContent || '').replace(/\\s+/g, ' ').trim());",
      "    const rows = Array.from(el.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll(':scope > td')).map(td => (td.innerText || td.textContent || '').replace(/\\s+/g, ' ').trim())).filter(row => row.some(Boolean));",
      "    return { headers, rows };",
      "  });",
      "  if (!columns.length) columns = pageData.headers;",
      "  for (const values of pageData.rows) {",
      "    const key = JSON.stringify(values);",
      "    if (!seen.has(key)) { seen.add(key); collected.push(values); }",
      "  }",
      "  pagesRead++;",
      "  const pagination = page.locator('.t-Report-pagination--bottom').first();",
      "  if (!(await pagination.count())) { stopReason = 'pagination_not_found'; break; }",
      "  const currentText = await pagination.locator('.t-Report-paginationText strong').first().textContent().catch(() => null);",
      "  const currentPage = Number((currentText || '').trim());",
      "  if (!Number.isFinite(currentPage) || currentPage < 1) { stopReason = 'current_page_unknown'; break; }",
      "  const nextNumber = String(currentPage + 1);",
      "  let nextLink = pagination.locator('a').filter({ hasText: new RegExp('^' + nextNumber + '$') }).first();",
      "  if (!(await nextLink.count())) {",
      "    nextLink = pagination.locator('a.t-Report-paginationLink--next').first();",
      "  }",
      "  if (!(await nextLink.count())) { stopReason = 'end_of_report'; break; }",
      "  const before = await table.locator('tbody').innerText();",
      "  await nextLink.click();",
      "  try { await page.waitForFunction(oldText => { const el = document.querySelector('.t-Report-report tbody'); return !!el && el.innerText !== oldText; }, before, { timeout: 15000 }); }",
      "  catch { await sleep(1500); }",
      "}",
      "console.log(JSON.stringify({ title: reportTitle, columns, rows: collected, pagesRead, totalRows: collected.length, stopReason, finalUrl: page.url() }));"
    ].join("\n");

    const interactionResponse = await fetch(FIRECRAWL + "/v2/scrape/" + encodeURIComponent(scrapeId) + "/interact", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ code: browserCode, language: "node", timeout: 220 }),
      signal: AbortSignal.timeout(235_000),
    });
    const interaction = await interactionResponse.json();
    // Release the Firecrawl browser session after its output has been captured.
    try { await fetch(FIRECRAWL + "/v2/scrape/" + encodeURIComponent(scrapeId) + "/interact", { method: "DELETE", headers: { Authorization: "Bearer " + key } }); } catch { /* best-effort cleanup */ }
    if (!interactionResponse.ok || interaction.success === false) {
      const limited = interactionResponse.status === 429;
      const retryAfter = interactionResponse.headers.get("retry-after") || "30";
      return NextResponse.json(
        { error: limited ? "Firecrawl has reached its browser-interaction rate limit. Wait " + retryAfter + " seconds before retrying." : errorMessage(interaction, "DXB browser extraction failed."), scrapeId },
        { status: interactionResponse.status || 502, headers: limited ? { "Retry-After": retryAfter } : undefined }
      );
    }

    const stdout = interaction.data?.stdout || interaction.stdout || interaction.data?.output || interaction.output || interaction.data?.result || interaction.result || "";
    const textOutput = typeof stdout === "string" ? stdout : JSON.stringify(stdout);
    const start = textOutput.indexOf("{");
    const end = textOutput.lastIndexOf("}");
    if (start < 0 || end <= start) {
      return NextResponse.json({ error: interaction.data?.stderr || interaction.stderr || "The browser session ran but did not return structured table data.", details: textOutput.slice(0, 1500), scrapeId }, { status: 502 });
    }

    let extracted: any;
    try { extracted = JSON.parse(textOutput.slice(start, end + 1)); }
    catch { return NextResponse.json({ error: "Could not parse the extracted DXB report data.", details: textOutput.slice(0, 1500) }, { status: 502 }); }

    if (!Array.isArray(extracted.rows) || extracted.rows.length === 0) {
      return NextResponse.json({ error: "No report rows were found. Check that the URL opens a DXB Interact report with a visible results table.", details: { stopReason: extracted.stopReason, title: extracted.title } }, { status: 422 });
    }

    const rows: string[][] = extracted.rows.map((row: unknown) => Array.isArray(row) ? row.map((cell: unknown) => String(cell ?? "")) : []);
    const suppliedColumns = Array.isArray(extracted.columns) ? extracted.columns.map((column: unknown) => String(column ?? "")) : [];
    const columnCount = Math.max(suppliedColumns.length, ...rows.map(row => row.length), 0);
    const columns = suppliedColumns.length
      ? Array.from({ length: columnCount }, (_, index) => suppliedColumns[index] || ("Column " + (index + 1)))
      : Array.from({ length: columnCount }, (_, index) => "Column " + (index + 1));

    return NextResponse.json({
      source: parsed.toString(),
      title: typeof extracted.title === "string" ? extracted.title : "DXB Interact report",
      columns,
      rows,
      pagesRead: Number(extracted.pagesRead) || 1,
      totalRows: rows.length,
      stopReason: extracted.stopReason || "unknown",
      truncated: extracted.stopReason === "page_limit",
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "DXB extraction failed." }, { status: 502 });
  }
}
