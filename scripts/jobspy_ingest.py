"""
Hunt Deck — JobSpy Scheduled Ingestion Script
Requires: pip install -U python-jobspy requests

Usage:
  python scripts/jobspy_ingest.py --query "Software Engineer" --location "Lagos, Nigeria" --country "Nigeria" --results 25
  python scripts/jobspy_ingest.py --query "Operations Manager" --location "London, UK" --country "UK" --post-url "http://localhost:3000/api/jobs/jobspy"
"""

import argparse
import json
import os
import sys
from typing import Any

try:
    from jobspy import scrape_jobs
except ImportError:
    print("Missing dependency: run `pip install -U python-jobspy`", file=sys.stderr)
    sys.exit(1)


def main() -> None:
    parser = argparse.ArgumentParser(description="Scrape jobs via JobSpy and push to Hunt Deck.")
    parser.add_argument("--query", required=True, help="Search term, e.g. 'Software Engineer'")
    parser.add_argument("--location", default="", help="City/region, e.g. 'Lagos, Nigeria'")
    parser.add_argument("--country", default="USA", help="Indeed country name, e.g. 'Nigeria', 'UK', 'USA'")
    parser.add_argument("--results", type=int, default=20, help="Results per site (default 20)")
    parser.add_argument(
        "--sites",
        nargs="+",
        default=["indeed", "linkedin", "google"],
        help="Sites to scrape (indeed, linkedin, glassdoor, google, zip_recruiter)",
    )
    parser.add_argument("--post-url", default="", help="Hunt Deck /api/jobs/jobspy endpoint URL")
    args = parser.parse_args()

    df = scrape_jobs(
        site_name=args.sites,
        search_term=args.query,
        location=args.location or None,
        country_indeed=args.country,
        results_wanted=args.results,
        hours_old=168,
    )

    records: list[dict[str, Any]] = []
    for _, row in df.iterrows():
        title = str(row.get("title") or "").strip()
        company = str(row.get("company") or "").strip()
        job_url = str(row.get("job_url") or "").strip()
        description = str(row.get("description") or "").strip()
        if not title or not company or not job_url or len(description) < 20:
            continue

        min_amount = row.get("min_amount")
        max_amount = row.get("max_amount")
        records.append(
            {
                "title": title,
                "company": company,
                "description": description,
                "location": str(row.get("location") or "").strip() or None,
                "isRemote": bool(row.get("is_remote")) if row.get("is_remote") is not None else False,
                "salaryMin": int(min_amount) if min_amount == min_amount and min_amount else None,
                "salaryMax": int(max_amount) if max_amount == max_amount and max_amount else None,
                "applicationUrl": job_url,
                "externalJobId": str(row.get("id") or "").strip() or None,
                "site": str(row.get("site") or "jobspy").strip(),
                "postedAt": str(row.get("date_posted") or "").strip() or None,
            }
        )

    payload = {"jobs": records}

    if args.post_url:
        import requests

        token = os.environ.get("JOBSPY_INGEST_TOKEN", "").strip()
        headers = {"Content-Type": "application/json"}
        if token:
            headers["x-jobspy-token"] = token
        resp = requests.post(args.post_url, json=payload, headers=headers, timeout=60)
        resp.raise_for_status()
        print(resp.text)
    else:
        print(json.dumps(payload, indent=2))


if __name__ == "__main__":
    main()
