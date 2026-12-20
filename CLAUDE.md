# TSRM Project - Claude Code Notes

## Deployment

### Production Server

- **Host**: `129.153.65.234` / `tsrm.sasquatchvc.com` (SSH alias: `tsrm-prod`)
- **User**: `ubuntu`
- **SSH key**: `.ssh/tsrm_prod` in this repo (gitignored). Connect from the repo root with `ssh -F .ssh/config tsrm-prod`. Bare `ssh tsrm-prod` only works if `~/.ssh/config` has the alias (it doesn't on this machine).
- **App directory**: `~/app/` (git clone of this repo)
- **Website directory**: `~/app/website/`
- **Process manager**: PM2 (process name: `tsrm`)
- **PostgreSQL** runs in the `tsrm-postgres` container on loopback port 5432. The app reads `DATABASE_URL` from `website/.env.local`. See [setup and recovery](docs/postgresql.md).
- **Nginx**: Reverse proxy with Let's Encrypt SSL on `tsrm.sasquatchvc.com`
- **Static images**: Served directly by Nginx from `~/app/website/public/images/`
- **Weekly auto update + reboot**: systemd `weekly-update-reboot.timer` runs `/usr/local/sbin/weekly-update-reboot.sh` Sundays 03:00 America/Denver (apt full-upgrade, autoremove, cache/log cleanup, `pm2 save`, reboot). Log: `/var/log/weekly-update-reboot.log`. Pause with `sudo systemctl disable --now weekly-update-reboot.timer`.

### Deploy steps

```bash
# 1. Commit and push changes locally
git add <files> && git commit -m "message" && git push origin main

# 2. Pull on production server
ssh -F .ssh/config tsrm-prod "cd ~/app && git pull --ff-only origin main"

# 3. Build the Next.js app
ssh -F .ssh/config tsrm-prod "cd ~/app/website && npm ci && npm run build"

# 4. Restart the PM2 process
ssh -F .ssh/config tsrm-prod "pm2 restart tsrm"
```

### Post-deploy SEO smoke test
```bash
bash scripts/seo_check.sh            # against production
bash scripts/seo_check.sh http://localhost:3000   # against a local `next start`
```
Checks status codes, titles/canonicals, H1s, OCR transcript, next/image WebP optimizer, sitemap and robots.

### Notify search engines after a content deploy
```bash
python scripts/indexnow.py    # pushes every sitemap URL to IndexNow (Bing, Yandex, DuckDuckGo, Seznam, Naver)
```
Google ignores IndexNow — resubmit `/sitemap.xml` in Search Console instead. The IndexNow key is the 32-hex `website/public/<key>.txt` file.

### Quick one-liner deploy
```bash
ssh -F .ssh/config tsrm-prod "cd ~/app && git pull --ff-only origin main && cd website && npm ci && npm run build && pm2 restart tsrm"
```

### Run SQL on production database
```bash
ssh -F .ssh/config tsrm-prod "cd ~/app && docker exec -i -u postgres tsrm-postgres psql -X -v ON_ERROR_STOP=1 -d tsrm < scripts/some_file.sql"
```

### Check production logs
```bash
ssh -F .ssh/config tsrm-prod "pm2 logs tsrm --lines 50"
```

## Project Structure

- `scripts/` - Python crawlers, processors, and ingestion scripts
- `website/` - Next.js frontend with PostgreSQL search
- `data/` - Crawled and processed data (gitignored)
- `claude_code_api/` - Custom Claude API client package

## Key Patterns

- **Claude API import**: `sys.path.insert(0, str(Path(__file__).resolve().parent.parent))` then `from claude_code_api import AsyncClaudeClient`
- **PostgreSQL search**: ILIKE substring matching via `hybrid_search` RPC function

## Manual Data Pipeline

Standard pipeline for processing TSRM manual content (applies to both MK2 and MK3):

### 1. Crawl pages from source
```bash
python scripts/crawler.py --model mk2 --all
```
Downloads GIF scans to `data/{model}/raw/{section}/`.

### 2. Extract text with OCR
```bash
python scripts/processor.py --model mk2 --all
```
Uses Claude Sonnet vision to extract OCR text from each page. Outputs JSON with `ocr_text` field to `data/{model}/processed/{section}/`.

### 3. Convert GIFs to PNGs
```bash
python scripts/upscaler.py --model mk2 --all
```
Converts raw GIF scans to PNG format in `data/{model}/diagrams/{section}/`.

### 4. Generate website content
```bash
python scripts/generate_content.py --model mk2 --all
```
Copies processed JSON to `website/src/content/{model}/` and images to `website/public/images/{model}/`. Builds sections index and search index.

### 5. Ingest to PostgreSQL for search
```bash
# Use INGEST_DATABASE_URL with a database account authorized to write manual pages.
python scripts/ingest_to_postgres.py --model mk2
```
Upserts page content into `manual_pages` table for search.

### 6. Build download archives
Install the website dependencies, including dev dependencies, before building the offline reader. Run from the repository root.
```bash
npm ci --prefix website
python scripts/build_downloads.py --all
```
For a viewer or search update, run `python scripts/build_downloads.py --all --reuse-scans` to preserve the full-resolution scans in existing ZIPs. Use the regular build above when replacing the scans. Either command accepts `--model mk3` in place of `--all` for a single model.

The script bundles the shared React reader, artwork, fonts and OCR text in each archive. It updates `website/public/downloads/manifest.json` for the next website build. The ZIPs are gitignored and must be transferred separately or rebuilt on the destination. Extract the complete archive and open `viewer.html` in a browser to verify it offline.

### 7. Deploy
```bash
ssh -F .ssh/config tsrm-prod "cd ~/app && git pull --ff-only origin main && cd website && npm ci && npm run build && pm2 restart tsrm"
```

### How the website displays pages
- Pages with `ocr_text` (and no `content` array): Shows the full page scan image with hidden OCR text for search/SEO
- Pages with structured `content` array: Renders individual content blocks (text, diagrams, tables, etc.)
- Both MK2 and MK3 use the OCR approach (full page images)

## Forum Fixes Pipeline

Pipeline for extracting community repair knowledge from SupraForums.com MKIII subforum:

### 1. Crawl forum threads
```bash
python scripts/forum_crawler.py                    # Full crawl
python scripts/forum_crawler.py --max-pages 3      # Test with 3 pages
python scripts/forum_crawler.py --resume            # Resume interrupted crawl
```
Uses Playwright (headless Chromium) to bypass Tollbit bot protection. Saves raw thread JSON to `data/forum/raw/`.

### 2. Triage threads for confirmed fixes
```bash
python scripts/forum_triage.py                     # Triage all
python scripts/forum_triage.py --max 20            # Test with 20 threads
```
Uses Claude Sonnet to classify threads: does it contain a confirmed fix? Saves to `data/forum/triaged/`.

### 3. Extract structured fix cards
```bash
python scripts/forum_extract.py                    # Extract all qualifying
python scripts/forum_extract.py --max 10           # Test with 10 threads
```
Uses Claude Opus for high-quality extraction of problem, root cause, fix steps, parts, tools, difficulty. Saves to `data/forum/extracted/`.

### 4. Ingest to PostgreSQL
```bash
python scripts/forum_ingest.py                     # Ingest all extracted fixes
python scripts/forum_ingest.py --dry-run           # Preview without writing
```
Upserts fix cards into `forum_fixes` table.

### 5. Database setup (first time only)
```bash
psql -X -v ON_ERROR_STOP=1 -d tsrm -f scripts/forum_setup.sql
```
Creates `forum_fixes` table, indexes, RLS, and `search_fixes`/`get_fix_category_counts` RPCs.

### Website: Community Fixes tab (removed 2026-09)
- The `/{model}/fixes/` pages, `/api/search/fixes` and the DocumentTabs "Community Fixes" tab were removed.
- `next.config.ts` 308-redirects old `/{model}/fixes/*` URLs to `/{model}`.
- The PostgreSQL `forum_fixes` / `forum_issues` tables and their scripts are unused by the site now.

## Fresh Server Setup

To set up a new server from scratch:

### 1. Clone the repo and install dependencies
```bash
git clone <repo-url> ~/app
cd ~/app && npm ci --prefix website
```

### 2. Initialize PostgreSQL and configure the website
Follow [PostgreSQL setup and recovery](docs/postgresql.md).

### 3. Run the data pipeline
Follow the [Manual Data Pipeline](#manual-data-pipeline) steps 1-5 to crawl, process, and ingest content.

### 4. Build and start
```bash
cd ~/app/website && npm run build
pm2 start npm --name tsrm -- start
```
