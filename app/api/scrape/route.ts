import { NextResponse } from 'next/server';
import { PropertyScraper } from '@/scripts/scraper';

let isScraping = false;
let scrapeProgress = {
  status: 'idle',
  totalProperties: 0,
  currentCategory: '',
  message: '',
};

export async function GET() {
  return NextResponse.json(scrapeProgress);
}

export async function POST() {
  if (isScraping) {
    return NextResponse.json({ error: 'Scraping already in progress' }, { status: 400 });
  }

  isScraping = true;
  scrapeProgress = {
    status: 'running',
    totalProperties: 0,
    currentCategory: '',
    message: 'Starting scraper...',
  };

  // Run scraper in background
  (async () => {
    try {
      const scraper = new PropertyScraper();
      await scraper.init();
      
      scrapeProgress.message = 'Scraping all properties...';
      await scraper.scrapeAllProperties();
      
      const totalProps = scraper['properties'].length;
      scrapeProgress.totalProperties = totalProps;
      scrapeProgress.message = `Scraping complete! Found ${totalProps} properties.`;
      
      await scraper.exportToExcel('lucknow_properties.xlsx');
      
      scrapeProgress.status = 'completed';
      scrapeProgress.message = `Successfully exported ${totalProps} properties to Excel.`;
      
      await scraper.close();
    } catch (error: any) {
      scrapeProgress.status = 'error';
      scrapeProgress.message = `Error: ${error.message}`;
    } finally {
      isScraping = false;
    }
  })();

  return NextResponse.json({ message: 'Scraper started', status: 'running' });
}

