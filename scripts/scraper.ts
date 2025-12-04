import puppeteer, { Browser, Page } from 'puppeteer';
import * as XLSX from 'xlsx';

interface Property {
  name: string;
  address: string;
  price: string;
  size: string;
  bhk?: string;
  propertyType?: string;
  category: string; // Buy, Rent, etc.
  url: string;
  area?: string;
  locality?: string;
  builder?: string;
  status?: string;
  [key: string]: any; // For additional fields
}

class PropertyScraper {
  private browser: Browser | null = null;
  public properties: Property[] = []; // Made public for monitoring
  public seenUrls: Set<string> = new Set(); // Made public for monitoring
  private baseUrl = 'https://www.99acres.com';
  private maxProperties: number | null = null; // null = unlimited

  async init() {
    console.log('Launching browser with anti-bot measures...');
    this.browser = await puppeteer.launch({
      headless: false,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process',
        '--window-size=1920,1080',
      ],
      defaultViewport: { width: 1920, height: 1080 },
    });
  }
  
  async setupAntiBot(page: Page) {
    // Remove webdriver property
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => false,
      });
    });
    
    // Set realistic user agent
    await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    // Add extra headers
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1',
    });
    
    // Override permissions
    const context = this.browser!.defaultBrowserContext();
    await context.overridePermissions('https://www.99acres.com', []);
  }
  
  async checkForCaptcha(page: Page): Promise<boolean> {
    try {
      const hasCaptcha = await page.evaluate(() => {
        // Check for common captcha indicators
        const captchaSelectors = [
          'iframe[src*="recaptcha"]',
          'iframe[src*="captcha"]',
          '[class*="captcha"]',
          '[id*="captcha"]',
          '[class*="recaptcha"]',
          '[id*="recaptcha"]',
          'div[data-sitekey]', // reCAPTCHA
        ];
        
        for (const selector of captchaSelectors) {
          if (document.querySelector(selector)) {
            return true;
          }
        }
        
        // Check for captcha text in page
        const bodyText = document.body.textContent || '';
        const captchaKeywords = [
          'verify you are human',
          'captcha',
          'recaptcha',
          'verify you\'re not a robot',
          'i\'m not a robot',
          'please verify',
        ];
        
        for (const keyword of captchaKeywords) {
          if (bodyText.toLowerCase().includes(keyword.toLowerCase())) {
            return true;
          }
        }
        
        return false;
      });
      
      return hasCaptcha;
    } catch (error) {
      return false;
    }
  }
  
  async handleCaptcha(page: Page): Promise<boolean> {
    const hasCaptcha = await this.checkForCaptcha(page);
    
    if (hasCaptcha) {
      console.log('⚠️  CAPTCHA DETECTED! Waiting for manual solve...');
      console.log('Please solve the CAPTCHA in the browser window. Waiting 60 seconds...');
      
      // Wait for captcha to be solved (check every 5 seconds)
      for (let i = 0; i < 12; i++) {
        await this.delay(5000);
        const stillHasCaptcha = await this.checkForCaptcha(page);
        if (!stillHasCaptcha) {
          console.log('✅ CAPTCHA appears to be solved! Continuing...');
          await this.delay(3000); // Wait a bit more for page to load
          return true;
        }
        if (i % 2 === 0) {
          console.log(`Still waiting for CAPTCHA solve... (${(i + 1) * 5}s elapsed)`);
        }
      }
      
      console.log('⚠️  CAPTCHA not solved after 60 seconds. Trying to refresh page...');
      try {
        await page.reload({ waitUntil: 'networkidle2', timeout: 60000 });
        await this.delay(5000);
        const stillHasCaptcha = await this.checkForCaptcha(page);
        if (stillHasCaptcha) {
          console.log('❌ CAPTCHA still present after refresh. Please solve manually.');
          return false;
        }
        return true;
      } catch (error) {
        console.log('Error refreshing page:', error);
        return false;
      }
    }
    
    return true;
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
    }
  }

  private async delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  setMaxProperties(max: number | null) {
    this.maxProperties = max;
  }

  async scrapeAllProperties() {
    if (!this.browser) {
      await this.init();
    }
    
    if (this.maxProperties) {
      console.log(`\n🧪 TEST MODE: Limiting to ${this.maxProperties} properties\n`);
    }

    // Main URL that shows all 12,033 properties - this is the search results page
    const urlsToTry = [
      // Main search results page - this has all properties
      { name: 'Buy', url: `${this.baseUrl}/property-in-lucknow-ffid` },
      { name: 'Rent', url: `${this.baseUrl}/property-in-lucknow-ffid?category=Rent` },
      { name: 'Projects', url: `${this.baseUrl}/property-in-lucknow-ffid?category=Projects` },
    ];

    const processedUrls = new Set<string>();

    for (const item of urlsToTry) {
      // Check if we've reached the limit
      if (this.maxProperties && this.properties.length >= this.maxProperties) {
        console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
        break;
      }
      
      if (processedUrls.has(item.url)) continue;
      processedUrls.add(item.url);
      
      let retries = 3;
      while (retries > 0) {
        try {
          console.log(`\n=== Scraping ${item.name} properties from ${item.url} ===`);
          await this.scrapeCategory(item.name, item.url);
          
          // Check limit after scraping
          if (this.maxProperties && this.properties.length >= this.maxProperties) {
            console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
            return this.properties;
          }
          
          break; // Success, exit retry loop
        } catch (error: any) {
          retries--;
          console.log(`Error with URL ${item.url}: ${error.message}. Retries left: ${retries}`);
          if (retries > 0) {
            await this.delay(5000); // Wait before retry
          } else {
            console.log(`Failed to scrape ${item.url} after 3 attempts. Continuing...`);
          }
        }
      }
    }

    // Also scrape individual property types
    const propertyTypes = ['apartment', 'house', 'villa', 'plot', 'commercial', 'office', 'shop', 'flat', 'penthouse', 'studio'];
    for (const type of propertyTypes) {
      let retries = 2;
      while (retries > 0) {
        try {
          const url = `${this.baseUrl}/search/property/buy/${type}/lucknow-all`;
          console.log(`\n=== Scraping ${type} properties ===`);
          await this.scrapeCategory('Buy', url);
          break;
        } catch (error: any) {
          retries--;
          console.log(`Error scraping ${type}: ${error.message}. Retries left: ${retries}`);
          if (retries > 0) {
            await this.delay(3000);
          }
        }
      }
    }
    
    // Also try rent versions
    for (const type of propertyTypes.slice(0, 5)) { // Limit to first 5 to avoid too many requests
      let retries = 2;
      while (retries > 0) {
        try {
          const url = `${this.baseUrl}/search/property/rent/${type}/lucknow-all`;
          console.log(`\n=== Scraping ${type} rental properties ===`);
          await this.scrapeCategory('Rent', url);
          break;
        } catch (error: any) {
          retries--;
          console.log(`Error scraping ${type} rentals: ${error.message}. Retries left: ${retries}`);
          if (retries > 0) {
            await this.delay(3000);
          }
        }
      }
    }

    return this.properties;
  }

  async scrapeCategory(categoryName: string, url: string) {
    const page = await this.browser!.newPage();
    
    // Set up anti-bot measures
    await this.setupAntiBot(page);
    
    // Set a larger viewport to ensure all content loads
    await page.setViewport({ width: 1920, height: 1080 });
    
    // Intercept network requests to capture API responses
    const apiProperties: Property[] = [];
    page.on('response', async (response) => {
      const url = response.url();
      if (url.includes('api') || url.includes('search') || url.includes('property') || url.includes('project')) {
        try {
          const contentType = response.headers()['content-type'] || '';
          if (contentType.includes('json')) {
            const data = await response.json().catch(() => null);
            if (data && (data.properties || data.projects || data.listings || data.results)) {
              const items = data.properties || data.projects || data.listings || data.results || [];
              items.forEach((item: any) => {
                if (item) {
                  const prop: Property = {
                    name: item.name || item.title || item.projectName || '',
                    address: item.address || item.location || item.locality || '',
                    price: item.price || item.priceDisplay || item.expectedPrice || '',
                    size: item.area || item.size || item.superArea || '',
                    bhk: item.bhk || item.bedrooms || '',
                    propertyType: item.propertyType || item.type || '',
                    category: categoryName,
                    url: item.url || item.link || item.detailUrl || '',
                    locality: item.locality || item.sublocality || '',
                    builder: item.builder || item.developer || '',
                    status: item.status || item.possessionStatus || '',
                  };
                  if (prop.name || prop.price || prop.url) {
                    apiProperties.push(prop);
                  }
                }
              });
            }
          }
        } catch (error) {
          // Ignore JSON parse errors
        }
      }
    });
    
    try {
      console.log(`\n[${categoryName}] Navigating to: ${url}`);
      await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
      
      // Random delay to appear more human-like
      await this.delay(3000 + Math.random() * 3000);
      
      // Simulate human-like scrolling
      await page.evaluate(() => {
        window.scrollBy(0, 300);
      });
      await this.delay(1000);
      await page.evaluate(() => {
        window.scrollBy(0, 500);
      });
      await this.delay(1000);
      
      // Check for captcha immediately
      const captchaSolved = await this.handleCaptcha(page);
      if (!captchaSolved) {
        console.log(`⚠️  [${categoryName}] Skipping due to unsolved CAPTCHA`);
        return;
      }
      
      // Add API-found properties
      if (apiProperties.length > 0) {
        const newApiProps = apiProperties.filter(p => {
          if (p.url && this.seenUrls.has(p.url)) return false;
          if (p.url) this.seenUrls.add(p.url);
          return true;
        });
        this.properties.push(...newApiProps);
        console.log(`[${categoryName}] Found ${newApiProps.length} properties from API responses`);
      }

      // Wait for property listings to load
      await this.delay(3000);

      // Scroll to load any lazy-loaded content
      await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
      });
      await this.delay(2000);
      
      // Check if there are property listings
      const hasListings = await page.evaluate(() => {
        // Look for common property listing selectors
        const selectors = [
          '[data-project-id]',
          '[data-property-id]',
          '.srpTuple',
          '.propertyCard',
          '.projectCard',
          '[class*="property"]',
          '[class*="project"]',
          '[class*="listing"]',
          '[class*="srp"]',
          '[class*="tuple"]',
        ];
        
        for (const selector of selectors) {
          const elements = document.querySelectorAll(selector);
          if (elements.length > 0) {
            console.log(`Found ${elements.length} elements with selector: ${selector}`);
            return true;
          }
        }
        return false;
      });

      if (!hasListings) {
        console.log('No listings found on this page, trying to find pagination or search...');
        // Try to find and click search/filter buttons
        await this.tryFindListings(page, categoryName);
        
        // Try scrolling again after clicking
        await page.evaluate(() => {
          window.scrollTo(0, document.body.scrollHeight);
        });
        await this.delay(2000);
      }

      // Extract properties from current page
      let pageProperties = await this.extractPropertiesFromPage(page, categoryName);
      
      // Filter out duplicates
      const newProperties = pageProperties.filter(p => {
        if (p.url && this.seenUrls.has(p.url)) return false;
        if (p.url) this.seenUrls.add(p.url);
        return true;
      });
      
      // Check if we've reached the limit (test mode)
      if (this.maxProperties && this.properties.length >= this.maxProperties) {
        console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
        return;
      }
      
      // Limit new properties if in test mode
      const propertiesToAdd = this.maxProperties 
        ? newProperties.slice(0, this.maxProperties - this.properties.length)
        : newProperties;
      
      this.properties.push(...propertiesToAdd);
      console.log(`Found ${propertiesToAdd.length} new properties on this page (${pageProperties.length} total)`);
      
      if (this.maxProperties && this.properties.length >= this.maxProperties) {
        console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
        return;
      }

      // Handle pagination - 99acres shows ~25 properties per page, so 12,033 / 25 = ~481 pages
      let hasNextPage = true;
      let pageNum = 1;
      const maxPages = 500; // Safety limit for 12,033 properties
      const seenUrls = new Set<string>();
      
      // Get total results count from page
      const totalResults = await page.evaluate(() => {
        const resultText = document.querySelector('[class*="results"]')?.textContent || '';
        const match = resultText.match(/(\d+)\s*results?/i);
        return match ? parseInt(match[1]) : 0;
      });
      
      if (totalResults > 0) {
        const estimatedPages = Math.ceil(totalResults / 25);
        console.log(`\n[${categoryName}] Found ${totalResults} total results. Estimated ${estimatedPages} pages.`);
      }

      while (hasNextPage && pageNum < maxPages) {
        console.log(`\n[${categoryName}] Checking for page ${pageNum + 1}...`);
        let foundNewProperties = false;
        
        // Check for captcha before proceeding
        const captchaSolved = await this.handleCaptcha(page);
        if (!captchaSolved) {
          console.log(`⚠️  [${categoryName}] Stopping pagination due to CAPTCHA`);
          hasNextPage = false;
          break;
        }
        
        // Strategy 1: Try clicking next button first (99acres primary method)
        if (hasNextPage) {
          try {
            const clicked = await this.clickNextButton(page);
            if (clicked) {
              // Check for captcha after clicking
              await this.delay(2000);
              const captchaAfterClick = await this.handleCaptcha(page);
              if (!captchaAfterClick) {
                console.log(`⚠️  [${categoryName}] CAPTCHA appeared after clicking next. Stopping.`);
                hasNextPage = false;
                break;
              }
              
              pageProperties = await this.extractPropertiesFromPage(page, categoryName);
              
              // Filter out duplicates
              const newProperties = pageProperties.filter(p => {
                if (p.url && this.seenUrls.has(p.url)) return false;
                if (p.url) this.seenUrls.add(p.url);
                return true;
              });
              
              // Check limit
              if (this.maxProperties && this.properties.length >= this.maxProperties) {
                console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
                return;
              }
              
              if (newProperties.length > 0) {
                const propertiesToAdd = this.maxProperties 
                  ? newProperties.slice(0, this.maxProperties - this.properties.length)
                  : newProperties;
                
                this.properties.push(...propertiesToAdd);
                console.log(`Page ${pageNum + 1}: Found ${propertiesToAdd.length} new properties (${pageProperties.length} total on page)`);
                pageNum++;
                foundNewProperties = true;
                
                if (this.maxProperties && this.properties.length >= this.maxProperties) {
                  console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
                  return;
                }
              } else {
                // No new properties - might be last page or all duplicates
                console.log(`Page ${pageNum + 1}: No new properties found`);
                // Check if next button still exists
                const stillHasNext = await page.evaluate(() => {
                  const nextButtons = Array.from(document.querySelectorAll('a, button')).filter(el => {
                    const text = (el.textContent || '').toLowerCase().trim();
                    return (text.includes('next') || text === '→' || text === '>') && 
                           !el.getAttribute('disabled') && 
                           !el.classList.contains('disabled');
                  });
                  return nextButtons.length > 0;
                });
                if (!stillHasNext) {
                  hasNextPage = false;
                }
              }
            } else {
              hasNextPage = false;
            }
          } catch (error) {
            console.log(`Error clicking next button:`, error);
            hasNextPage = false;
          }
        }
        
        // Strategy 2: Try URL-based pagination as fallback
        if (!foundNewProperties && hasNextPage) {
          try {
            const nextPageUrl = await this.getNextPageUrl(page, url, pageNum + 1);
            if (nextPageUrl) {
              await page.goto(nextPageUrl, { waitUntil: 'networkidle2', timeout: 60000 });
              await this.delay(5000);
              
              pageProperties = await this.extractPropertiesFromPage(page, categoryName);
              const newProperties = pageProperties.filter(p => {
                if (p.url && this.seenUrls.has(p.url)) return false;
                if (p.url) this.seenUrls.add(p.url);
                return true;
              });
              
              if (newProperties.length > 0) {
                this.properties.push(...newProperties);
                console.log(`Page ${pageNum + 1}: Found ${newProperties.length} new properties via URL`);
                pageNum++;
                foundNewProperties = true;
              } else {
                hasNextPage = false;
              }
            }
          } catch (error) {
            // URL pagination failed, continue
          }
        }
        
        // Strategy 3: Try scrolling and loading more (for infinite scroll)
        if (!foundNewProperties && hasNextPage) {
          try {
            await page.evaluate(() => {
              window.scrollTo(0, document.body.scrollHeight);
            });
            await this.delay(3000);
            
            // Check if new content loaded
            pageProperties = await this.extractPropertiesFromPage(page, categoryName);
            const newProperties = pageProperties.filter(p => {
              if (p.url && this.seenUrls.has(p.url)) return false;
              if (p.url) this.seenUrls.add(p.url);
              return true;
            });
            
            // Check limit
            if (this.maxProperties && this.properties.length >= this.maxProperties) {
              console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
              return;
            }
            
            if (newProperties.length > 0) {
              const propertiesToAdd = this.maxProperties 
                ? newProperties.slice(0, this.maxProperties - this.properties.length)
                : newProperties;
              
              this.properties.push(...propertiesToAdd);
              console.log(`Found ${propertiesToAdd.length} new properties via scroll`);
              foundNewProperties = true;
              
              if (this.maxProperties && this.properties.length >= this.maxProperties) {
                console.log(`\n✅ Reached limit of ${this.maxProperties} properties. Stopping...`);
                return;
              }
            } else {
              hasNextPage = false;
            }
          } catch (error) {
            hasNextPage = false;
          }
        }
        
        if (!foundNewProperties) {
          hasNextPage = false;
        }
      }

      const categoryCount = this.properties.filter(p => p.category === categoryName).length;
      console.log(`\n[${categoryName}] ✅ Total unique properties scraped: ${categoryCount}`);
      console.log(`[${categoryName}] Total properties across all categories: ${this.properties.length}`);
    } catch (error: any) {
      console.error(`❌ Error scraping category ${categoryName}:`, error.message);
      console.error(`Stack:`, error.stack);
      // Don't throw - continue with next category
    } finally {
      try {
        await page.close();
      } catch (error) {
        // Ignore close errors
      }
    }
  }

  async tryFindListings(page: Page, categoryName: string) {
    try {
      // Try clicking on "View All" or similar buttons
      const viewAllButtons = await page.$$eval('a, button', (elements) => {
        return elements
          .filter(el => {
            const text = el.textContent?.toLowerCase() || '';
            return text.includes('view all') || text.includes('see all') || text.includes('explore');
          })
          .map(el => (el as HTMLElement).getAttribute('href') || '');
      });

      for (const href of viewAllButtons) {
        if (href) {
          try {
            const fullUrl = href.startsWith('http') ? href : `${this.baseUrl}${href}`;
            await page.goto(fullUrl, { waitUntil: 'networkidle2', timeout: 60000 });
            await this.delay(2000);
            const props = await this.extractPropertiesFromPage(page, categoryName);
            this.properties.push(...props);
          } catch (error) {
            console.log(`Error following link ${href}:`, error);
          }
        }
      }
    } catch (error) {
      console.log('Error trying to find listings:', error);
    }
  }

  async extractPropertiesFromPage(page: Page, categoryName: string): Promise<Property[]> {
    return await page.evaluate((category) => {
      const properties: Property[] = [];
      
      // 99acres.com uses tupleNew__outerTupleWrap for property listings
      const propertySelectors = [
        '[class*="tupleNew__outerTupleWrap"]',
        '[class*="tupleNew"]',
        '[id^="X"]', // IDs like X86466134
        '[class*="srpTuple"]',
        '[class*="tuple"]',
        '[data-project-id]',
        '[data-property-id]',
      ];

      let allElements: Element[] = [];
      
      // Try each selector
      for (const selector of propertySelectors) {
        try {
          const elements = document.querySelectorAll(selector);
          if (elements.length > 0) {
            allElements = Array.from(elements);
            console.log(`Found ${elements.length} elements with selector: ${selector}`);
            break;
          }
        } catch (e) {
          // Continue to next selector
        }
      }

      // If still no elements, try broader search
      if (allElements.length === 0) {
        // Look for elements containing price indicators
        const allDivs = document.querySelectorAll('div, article, section');
        allElements = Array.from(allDivs).filter(el => {
          const text = el.textContent || '';
          const hasPrice = /₹|Rs\.|price|cost/i.test(text);
          const hasProperty = /bhk|bedroom|sq\s*ft|sqft|property|apartment|flat|house|villa|plot/i.test(text);
          return hasPrice && hasProperty && el.children.length > 0;
        });
        console.log(`Found ${allElements.length} elements using broad search`);
      }

      for (const element of allElements) {
        try {
          const property: Property = {
            name: '',
            address: '',
            price: '',
            size: '',
            category: category,
            url: '',
          };

          const fullText = element.textContent || '';
          const innerHTML = element.innerHTML || '';

          // Extract URL - 99acres structure
          const linkSelectors = [
            'a[href*="/property"]',
            'a[href*="/project"]',
            'a[href*="/buy"]',
            'a[href*="/rent"]',
            'a[href*="99acres.com"]',
            'a.tupleNew__title',
            'a[class*="title"]',
            'a',
          ];
          
          for (const sel of linkSelectors) {
            const link = element.querySelector(sel) as HTMLAnchorElement;
            if (link && link.href && link.href.includes('99acres.com')) {
              property.url = link.href;
              // Name is usually in the link text
              if (link.textContent) {
                property.name = link.textContent.trim();
              }
              break;
            }
          }
          
          // If no name from link, try title selectors
          if (!property.name) {
            const titleSelectors = [
              '[class*="title"]',
              '[class*="name"]',
              'h2', 'h3', 'h4',
              '[class*="tupleNew__title"]',
            ];
            for (const sel of titleSelectors) {
              const titleEl = element.querySelector(sel);
              if (titleEl && titleEl.textContent) {
                const titleText = titleEl.textContent.trim();
                if (titleText.length > 5 && titleText.length < 200) {
                  property.name = titleText;
                  break;
                }
              }
            }
          }

          // Extract name - try multiple strategies
          const nameSelectors = [
            'h1', 'h2', 'h3', 'h4',
            '[class*="title"]',
            '[class*="name"]',
            '[class*="heading"]',
            '[class*="projectName"]',
            '[class*="propertyName"]',
            'a[href*="/property"]',
            'a[href*="/project"]',
          ];
          
          for (const sel of nameSelectors) {
            const nameEl = element.querySelector(sel);
            if (nameEl) {
              const nameText = nameEl.textContent?.trim() || '';
              if (nameText.length > 5 && nameText.length < 200) {
                property.name = nameText;
                break;
              }
            }
          }

          // Extract price - 99acres format: ₹29 Lac, ₹2.5 Cr, etc.
          const priceSelectors = [
            '[class*="price"]',
            '[class*="tupleNew__price"]',
            '[class*="amount"]',
          ];
          
          let priceFound = false;
          for (const sel of priceSelectors) {
            const priceEl = element.querySelector(sel);
            if (priceEl && priceEl.textContent) {
              const priceText = priceEl.textContent.trim();
              if (/₹|Rs\.|Lac|Cr|Crore/i.test(priceText)) {
                property.price = priceText;
                priceFound = true;
                break;
              }
            }
          }
          
        // Fallback to regex - format: "₹93.34 Lac" or "₹2.5 Cr"
        if (!priceFound) {
          const pricePatterns = [
            /₹\s*([\d,]+(?:\.[\d]+)?)\s*(?:Lakh|Lac|L|Crore|Cr|Cr\.)/i,
            /Rs\.?\s*([\d,]+(?:\.[\d]+)?)\s*(?:Lakh|Lac|L|Crore|Cr)/i,
            /₹\s*([\d,]+(?:\.[\d]+)?)\s*(?:L|Cr)/i,
          ];
          
          for (const pattern of pricePatterns) {
            const match = fullText.match(pattern);
            if (match && match[0]) {
              property.price = match[0].trim();
              break;
            }
          }
        }

          // Extract size/area - 99acres format: "1,000 sqft (93 sqm)"
          const sizeSelectors = [
            '[class*="area"]',
            '[class*="size"]',
            '[class*="tupleNew__area"]',
            '[class*="sqft"]',
          ];
          
          let sizeFound = false;
          for (const sel of sizeSelectors) {
            const sizeEl = element.querySelector(sel);
            if (sizeEl && sizeEl.textContent) {
              const sizeText = sizeEl.textContent.trim();
              if (/sqft|sq\s*ft|sqm|sq\s*m|acre/i.test(sizeText)) {
                property.size = sizeText;
                sizeFound = true;
                break;
              }
            }
          }
          
        // Fallback to regex - format: "1,380 sqft (128 sqm)"
        if (!sizeFound) {
          const sizePatterns = [
            /(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:sq\s*ft|sqft|sq\.?\s*ft\.?)\s*(?:\([^)]+\))?/i,
            /(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:sq\s*yard|sq\.?\s*yard)/i,
            /(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:sq\s*m|sqm|sq\.?\s*meter)/i,
          ];
          
          for (const pattern of sizePatterns) {
            const match = fullText.match(pattern);
            if (match && match[0]) {
              property.size = match[0].trim();
              break;
            }
          }
        }

          // Extract BHK - 99acres format: "3 BHK", "4 BHK"
          const bhkSelectors = [
            '[class*="bhk"]',
            '[class*="bedroom"]',
            '[class*="tupleNew__bhk"]',
          ];
          
          let bhkFound = false;
          for (const sel of bhkSelectors) {
            const bhkEl = element.querySelector(sel);
            if (bhkEl && bhkEl.textContent) {
              const bhkText = bhkEl.textContent.trim();
              if (/BHK|bedroom|bed/i.test(bhkText)) {
                property.bhk = bhkText;
                bhkFound = true;
                break;
              }
            }
          }
          
          // Fallback to regex
          if (!bhkFound) {
            const bhkPatterns = [
              /(\d+)\s*(?:BHK|BHKs)/i,
              /(\d+)\s*(?:bedroom|bed|bedrooms)/i,
            ];
            
            for (const pattern of bhkPatterns) {
              const match = fullText.match(pattern);
              if (match && match[0]) {
                property.bhk = match[0].trim();
                break;
              }
            }
          }

          // Extract address/locality - 99acres structure
          const addressSelectors = [
            '[class*="locality"]',
            '[class*="address"]',
            '[class*="location"]',
            '[class*="area"]',
            '[class*="sublocality"]',
            '[class*="tupleNew__locality"]',
            '[class*="tupleNew__address"]',
          ];
          
          for (const sel of addressSelectors) {
            const addrEl = element.querySelector(sel);
            if (addrEl) {
              const addrText = addrEl.textContent?.trim() || '';
              if (addrText.length > 5 && addrText.length < 300 && !addrText.includes('₹')) {
                property.address = addrText;
                property.locality = addrText;
                break;
              }
            }
          }

        // Extract address/locality from text - format: "in Arjun Ganj, Vrindavan Colony, Lucknow"
        if (!property.address) {
          // Pattern: "in Location, Location, Lucknow" or "Location, Lucknow"
          const addressPatterns = [
            /(?:in|at)\s+([A-Z][a-zA-Z\s,]+?)(?:₹|\d+\s*Lac|\d+\s*Cr|BHK|sqft)/i,
            /([A-Z][a-zA-Z\s,]+?),\s*Lucknow/i,
            /([A-Z][a-zA-Z\s,]+?)(?:RESALE|NEW|₹)/i,
          ];
          
          for (const pattern of addressPatterns) {
            const match = fullText.match(pattern);
            if (match && match[1]) {
              let addr = match[1].trim();
              // Clean up common prefixes
              addr = addr.replace(/^(in|at)\s+/i, '');
              if (addr.length > 5 && addr.length < 100) {
                property.address = addr;
                property.locality = addr;
                break;
              }
            }
          }
        }

          // Extract property type - 99acres format: "residential land / Plot", "Apartment"
          const typeSelectors = [
            '[class*="type"]',
            '[class*="propertyType"]',
            '[class*="tupleNew__type"]',
          ];
          
          let typeFound = false;
          for (const sel of typeSelectors) {
            const typeEl = element.querySelector(sel);
            if (typeEl && typeEl.textContent) {
              const typeText = typeEl.textContent.trim();
              if (typeText.length > 2 && typeText.length < 50) {
                property.propertyType = typeText;
                typeFound = true;
                break;
              }
            }
          }
          
          // Fallback to regex - look for patterns like "residential land / Plot", "Apartment", etc.
          if (!typeFound) {
            const typePatterns = [
              /(?:residential|commercial)\s+(?:land|apartment|flat|house|villa|plot|office|shop)/i,
              /(apartment|flat|house|villa|plot|land|commercial|office|shop|penthouse|studio)/i,
              /\/\s*([A-Z][a-z]+)/, // Pattern: "land / Plot"
            ];
            
            for (const pattern of typePatterns) {
              const match = fullText.match(pattern);
              if (match && match[1] || match && match[0]) {
                property.propertyType = (match[1] || match[0]).trim();
                break;
              }
            }
          }

          // Extract builder/developer name
          const builderSelectors = [
            '[class*="builder"]',
            '[class*="developer"]',
            '[class*="builderName"]',
            '[class*="developerName"]',
          ];
          
          for (const sel of builderSelectors) {
            const builderEl = element.querySelector(sel);
            if (builderEl) {
              property.builder = builderEl.textContent?.trim() || '';
              break;
            }
          }

          // Extract status
          const statusPatterns = [
            /(ready\s+to\s+move|under\s+construction|new\s+launch|possession|available)/gi,
          ];
          
          for (const pattern of statusPatterns) {
            const match = fullText.match(pattern);
            if (match && match[0]) {
              property.status = match[0].trim();
              break;
            }
          }

          // Only add if we have meaningful data (at least price or name)
          if ((property.name && property.name !== 'N/A') || (property.price && property.price !== 'N/A') || property.url) {
            // Clean up empty strings
            if (!property.name || property.name.trim() === '') property.name = 'N/A';
            if (!property.address || property.address.trim() === '') property.address = 'N/A';
            if (!property.price || property.price.trim() === '') property.price = 'N/A';
            if (!property.size || property.size.trim() === '') property.size = 'N/A';
            
            properties.push(property);
          }
        } catch (error) {
          console.error('Error extracting property:', error);
        }
      }

      return properties;
    }, categoryName);
  }

  async getNextPageUrl(page: Page, baseUrl: string, pageNum: number): Promise<string | null> {
    // 99acres uses page parameter
    if (baseUrl.includes('?')) {
      return `${baseUrl}&page=${pageNum}`;
    } else {
      return `${baseUrl}?page=${pageNum}`;
    }
  }

  async clickNextButton(page: Page): Promise<boolean> {
    try {
      // Random delay to appear more human-like (3-7 seconds)
      const randomDelay = 3000 + Math.random() * 4000;
      await this.delay(randomDelay);
      
      // Simulate human-like mouse movement before clicking
      await page.mouse.move(Math.random() * 100, Math.random() * 100);
      await this.delay(500 + Math.random() * 1000);
      
      const clicked = await page.evaluate(() => {
        // Look for "Next Page >" button specifically
        const nextButtons = Array.from(document.querySelectorAll('a, button, [class*="pagination"] a')).filter(el => {
          const text = (el.textContent || '').toLowerCase().trim();
          return text.includes('next') || text.includes('next page') || text === '→' || text === '>' || text.includes('>');
        });

        if (nextButtons.length > 0) {
          const nextButton = nextButtons[0] as HTMLElement;
          // Check if it's disabled
          if (nextButton.getAttribute('disabled') || nextButton.classList.contains('disabled')) {
            return false;
          }
          nextButton.click();
          return true;
        }
        return false;
      });
      
      if (clicked) {
        // Wait for new content to load with random delay
        await this.delay(4000 + Math.random() * 3000);
        // Scroll to trigger lazy loading (human-like scrolling)
        await page.evaluate(() => {
          const scrollAmount = document.body.scrollHeight / 3;
          window.scrollBy(0, scrollAmount);
        });
        await this.delay(1000);
        await page.evaluate(() => {
          window.scrollTo(0, document.body.scrollHeight);
        });
        await this.delay(2000 + Math.random() * 2000);
      }
      
      return clicked;
    } catch (error) {
      console.log('Error clicking next button:', error);
      return false;
    }
  }

  async exportToExcel(filename: string = 'lucknow_properties.xlsx') {
    if (this.properties.length === 0) {
      console.log('⚠️  No properties to export');
      return;
    }

    console.log(`\n📊 Preparing to export ${this.properties.length} properties to Excel...`);

    // Prepare data for Excel
    const worksheetData = this.properties.map((prop, index) => ({
      'S.No': index + 1,
      'Name': prop.name || 'N/A',
      'Address': prop.address || 'N/A',
      'Price': prop.price || 'N/A',
      'Size': prop.size || 'N/A',
      'BHK': prop.bhk || 'N/A',
      'Property Type': prop.propertyType || 'N/A',
      'Category': prop.category || 'N/A',
      'Locality': prop.locality || 'N/A',
      'Builder': prop.builder || 'N/A',
      'Status': prop.status || 'N/A',
      'URL': prop.url || 'N/A',
    }));

    const worksheet = XLSX.utils.json_to_sheet(worksheetData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Properties');

    // Auto-size columns
    const colWidths = [
      { wch: 8 },  // S.No
      { wch: 40 }, // Name
      { wch: 50 }, // Address
      { wch: 15 }, // Price
      { wch: 15 }, // Size
      { wch: 10 }, // BHK
      { wch: 15 }, // Property Type
      { wch: 10 }, // Category
      { wch: 30 }, // Locality
      { wch: 30 }, // Builder
      { wch: 15 }, // Status
      { wch: 50 }, // URL
    ];
    worksheet['!cols'] = colWidths;

    XLSX.writeFile(workbook, filename);
    console.log(`\n✅ Successfully exported ${this.properties.length} properties to ${filename}`);
    console.log(`📁 File location: ${process.cwd()}/${filename}`);
    
    // Also create a summary
    const summary = {
      'Total Properties': this.properties.length,
      'By Category': {} as Record<string, number>,
      'By Property Type': {} as Record<string, number>,
    };
    
    this.properties.forEach(prop => {
      summary['By Category'][prop.category] = (summary['By Category'][prop.category] || 0) + 1;
      if (prop.propertyType) {
        summary['By Property Type'][prop.propertyType] = (summary['By Property Type'][prop.propertyType] || 0) + 1;
      }
    });
    
    console.log('\n📈 Summary:');
    console.log(JSON.stringify(summary, null, 2));
  }
}

// Main execution
async function main(testMode: boolean = false) {
  const scraper = new PropertyScraper();
  
  try {
    await scraper.init();
    
    if (testMode) {
      scraper.setMaxProperties(10);
      console.log('🧪 Starting TEST MODE - scraping 10 properties only...\n');
    } else {
      console.log('🚀 Starting FULL scraping for Lucknow...\n');
    }
    
    await scraper.scrapeAllProperties();
    
    const totalProps = scraper['properties'].length;
    console.log(`\n\n🎉 Scraping complete! Total properties found: ${totalProps}`);
    
    if (totalProps > 0) {
      const filename = testMode ? 'lucknow_properties_test.xlsx' : 'lucknow_properties.xlsx';
      await scraper.exportToExcel(filename);
      return true; // Success
    } else {
      console.log('⚠️  No properties found!');
      return false; // Failed
    }
    
  } catch (error: any) {
    console.error('❌ Error during scraping:', error.message);
    return false; // Failed
  } finally {
    await scraper.close();
  }
}

export { PropertyScraper, main };
export type { Property };

