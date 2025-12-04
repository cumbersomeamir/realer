# Real Estate Property Scraper - Lucknow

This Next.js application scrapes all property listings from 99acres.com for Lucknow, India, and exports them to an Excel file.

## Features

- Comprehensive scraping of all property categories (Buy, Rent, Projects, Commercial, PG)
- Extracts property details: name, address, price, size, BHK, property type, builder, status, etc.
- Handles pagination automatically
- Intercepts API responses for dynamic content
- Exports all data to Excel format
- Deduplicates properties automatically

## Setup

1. Install dependencies:
```bash
npm install
```

2. Run the scraper:
```bash
npm run scrape
```

The scraper will:
- Launch a browser window (headless: false so you can see progress)
- Navigate through all property categories
- Extract all properties from all pages
- Export to `lucknow_properties.xlsx` in the project root

## Output

The Excel file will contain the following columns:
- Name
- Address
- Price
- Size
- BHK
- Property Type
- Category (Buy/Rent/Projects/etc.)
- Locality
- Builder
- Status
- URL

## Notes

- The scraper runs with `headless: false` so you can monitor progress
- It automatically handles pagination and infinite scroll
- Duplicate properties are automatically filtered
- The scraper is designed to be thorough and not miss any properties

## API Route

You can also trigger scraping via API:
- `POST /api/scrape` - Start scraping
- `GET /api/scrape` - Check scraping status
# realer
