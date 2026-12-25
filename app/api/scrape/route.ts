import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

type RequestBody = { url?: string; mode?: string; limit?: number };

export async function POST(req: NextRequest) {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "FIRECRAWL_API_KEY is missing. Add it in Vercel → Project Settings → Environment Variables, then redeploy." }, { status: 503 });
  }

  let body: RequestBody;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 }); }

  const url = (body.url || "").trim();
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
  } catch {
    return NextResponse.json({ error: "Enter a valid http or https URL." }, { status: 400 });
  }

  const crawl = body.mode === "crawl";
  try {
    // Use Firecrawl API v2 for both scrape and crawl operations.
    const endpoint = crawl ? "https://api.firecrawl.dev/v2/crawl" : "https://api.firecrawl.dev/v2/scrape";
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(crawl
        ? { url, limit: Math.min(Math.max(Number(body.limit) || 10, 1), 50), scrapeOptions: { formats: ["markdown"], onlyMainContent: true } }
        : { url, formats: ["markdown", "links"], onlyMainContent: true }),
      signal: AbortSignal.timeout(55_000),
    });
    const data = await response.json();
    if (!response.ok || data.success === false) {
      return NextResponse.json({ error: data.error || data.message || "Firecrawl request failed." }, { status: response.status || 502 });
    }
    if (!crawl) return NextResponse.json({ mode: "scrape", data: data.data || data });
    if (!data.id) return NextResponse.json({ error: "No crawl job ID returned by Firecrawl." }, { status: 502 });

    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      const poll = await fetch("https://api.firecrawl.dev/v2/crawl/" + encodeURIComponent(data.id), {
        headers: { Authorization: "Bearer " + key }, cache: "no-store",
      });
      const status = await poll.json();
      if (!poll.ok || status.success === false) {
        return NextResponse.json({ error: status.error || "Unable to read crawl status from Firecrawl." }, { status: poll.status || 502 });
      }
      if (status.status === "completed") {
        return NextResponse.json({ mode: "crawl", data: status.data || [], total: status.total || 0 });
      }
      if (status.status === "failed") {
        return NextResponse.json({ error: status.error || "Firecrawl crawl failed." }, { status: 502 });
      }
    }
    return NextResponse.json({ error: "Crawl is still running. Try a smaller page limit.", jobId: data.id }, { status: 504 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Scraping request failed." }, { status: 502 });
  }
}