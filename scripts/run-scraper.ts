import { main } from './scraper';

// Check if test mode is requested
const args = process.argv.slice(2);
const testMode = args.includes('--test') || args.includes('-t');

(async () => {
  if (testMode) {
    console.log('🧪 Running in TEST MODE (10 properties only)\n');
    const success = await main(true);
    
    if (success) {
      console.log('\n✅ Test successful! Run without --test flag to scrape all properties.');
      process.exit(0);
    } else {
      console.log('\n❌ Test failed! Check the errors above.');
      process.exit(1);
    }
  } else {
    console.log('🚀 Running FULL scrape (all properties)\n');
    await main(false);
    process.exit(0);
  }
})().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});

