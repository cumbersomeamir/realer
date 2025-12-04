import { PropertyScraper, main } from './scraper';
import * as XLSX from 'xlsx';
import * as fs from 'fs';

async function monitorScraper() {
  console.log('🚀 Starting scraper with monitoring...\n');
  
  const scraper = new PropertyScraper();
  let lastCount = 0;
  let noProgressCount = 0;
  const maxNoProgress = 3; // Stop if no progress for 3 checks
  
  try {
    await scraper.init();
    console.log('Starting comprehensive property scraping for Lucknow...\n');
    
    // Start scraping in background
    const scrapePromise = scraper.scrapeAllProperties();
    
    // Monitor progress every 30 seconds
    const monitorInterval = setInterval(async () => {
      const currentCount = scraper.properties.length;
      const progress = currentCount - lastCount;
      
      console.log(`\n📊 Progress Update (${new Date().toLocaleTimeString()}):`);
      console.log(`   Total properties scraped: ${currentCount}`);
      console.log(`   New since last check: ${progress}`);
      console.log(`   Unique URLs: ${scraper.seenUrls.size}`);
      
      // Check if progress stalled
      if (progress === 0 && currentCount > 0) {
        noProgressCount++;
        console.log(`   ⚠️  No progress detected (${noProgressCount}/${maxNoProgress})`);
        
        if (noProgressCount >= maxNoProgress) {
          console.log(`\n⚠️  No progress for ${maxNoProgress} checks. Possible issues:`);
          console.log(`   - CAPTCHA blocking`);
          console.log(`   - Rate limiting`);
          console.log(`   - Network issues`);
          console.log(`\nContinuing to monitor...`);
        }
      } else {
        noProgressCount = 0;
      }
      
      lastCount = currentCount;
      
      // Save intermediate results every 100 properties
      if (currentCount > 0 && currentCount % 100 === 0) {
        const filename = `lucknow_properties_intermediate_${currentCount}.xlsx`;
        await scraper.exportToExcel(filename);
        console.log(`   💾 Saved intermediate results to ${filename}`);
      }
    }, 30000); // Check every 30 seconds
    
    // Wait for scraping to complete
    await scrapePromise;
    
    // Clear monitoring
    clearInterval(monitorInterval);
    
    const totalProps = scraper.properties.length;
    console.log(`\n\n🎉 Scraping complete! Total properties found: ${totalProps}`);
    
    if (totalProps > 0) {
      await scraper.exportToExcel('lucknow_properties.xlsx');
      console.log(`\n✅ Final results exported to lucknow_properties.xlsx`);
    } else {
      console.log('⚠️  No properties found!');
    }
    
  } catch (error: any) {
    console.error('❌ Error during scraping:', error.message);
    console.error('Stack:', error.stack);
  } finally {
    await scraper.close();
  }
}

// Run monitor
monitorScraper().catch(console.error);

