# Dynamic Website Scraper

A Next.js dashboard for single-page extraction and bounded multi-page crawling using Firecrawl.

## Setup

1. Install packages with npm install.
2. Set FIRECRAWL_API_KEY in .env.local.
3. Run npm run dev.

## Deploy

Connect this GitHub repository to Vercel. Add FIRECRAWL_API_KEY in Project Settings → Environment Variables for Preview and Production, then redeploy.

## API

POST /api/scrape accepts { "url": "https://example.com", "mode": "scrape" } or { "url": "https://example.com", "mode": "crawl", "limit": 10 }.

Crawl requests are polled for up to 45 seconds. Large jobs should be moved to a background queue in a later iteration.
