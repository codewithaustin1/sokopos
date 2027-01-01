import { FAQ_ITEMS } from '../data/faqData';
import {
  HOW_IT_WORKS_MINI_FAQS,
  HOW_IT_WORKS_STEPS,
} from '../data/howItWorksContent';

export const CANONICAL_ORIGIN =
  (typeof process !== 'undefined' && process.env?.CANONICAL_ORIGIN?.replace(/\/+$/, '')) ||
  'https://sokopos.co.ke';

export type LegalRouteTab = 'terms' | 'privacy' | 'faq' | 'ownership' | 'compliance';

export interface RouteSeoMeta {
  path: string;
  canonicalPath: string;
  title: string;
  description: string;
  keywords: string;
  robots: 'index, follow' | 'noindex, nofollow';
  ogType: 'website' | 'article';
  breadcrumbName: string;
}

export const ROUTE_SEO_MAP: Record<string, RouteSeoMeta> = {
  '/': {
    path: '/',
    canonicalPath: '/',
    title: 'SokoPoS Kenya – M-Pesa, eTIMS & Offline Retail POS',
    description:
      'Cloud & offline POS for Kenyan supermarkets, agrovets, hardware, bars & wholesale shops. Match M-Pesa STK/Till, print eTIMS receipts & sync stock nationwide.',
    keywords:
      'point of sale kenya, pos system nairobi, mpesa pos, kra etims pos software, supermarket pos kenya, agrovet pos software, hardware store pos kenya, wines and spirits pos kenya, wholesale pos mombasa kisumu nakuru eldoret, offline pos system kenya',
    robots: 'index, follow',
    ogType: 'website',
    breadcrumbName: 'Home',
  },
  '/pricing': {
    path: '/pricing',
    canonicalPath: '/pricing',
    title: 'SokoPoS Pricing Kenya – Plans from KES 999/mo',
    description:
      'Transparent KES POS pricing for Kenyan shops: Free setup tier, Starter KES 999/mo, Business KES 1,999/mo & Premium KES 2,999/mo with M-Pesa & eTIMS built in.',
    keywords:
      'pos system price in kenya, sokopos pricing, mpesa pos subscription kes, supermarket pos software cost nairobi, affordable retail pos kenya',
    robots: 'index, follow',
    ogType: 'website',
    breadcrumbName: 'Pricing & Plans',
  },
  '/how-it-works': {
    path: '/how-it-works',
    canonicalPath: '/how-it-works',
    title: 'How SokoPoS Works – Set Up Your Kenyan POS in 15 Min',
    description:
      'See how Kenyan shops go live on SokoPoS in 15 minutes: upload stock, connect M-Pesa & printers, assign cashier PINs, sell offline, and close daily shifts cleanly.',
    keywords:
      'how sokopos works, pos setup guide kenya, mpesa pos onboarding, offline pos workflow kenya, retail shift closing kenya, start pos shop nairobi',
    robots: 'index, follow',
    ogType: 'website',
    breadcrumbName: 'How It Works',
  },
  '/faq': {
    path: '/faq',
    canonicalPath: '/faq',
    title: 'SokoPoS Kenya FAQs – M-Pesa, eTIMS & Offline POS',
    description:
      'Get answers on Safaricom M-Pesa STK Push, KRA eTIMS 16% VAT receipts, offline selling, 58mm/80mm thermal printers, daftari credit & Kenyan branch sync.',
    keywords:
      'sokopos faq, mpesa stk push pos setup, kra etims pos requirements kenya, offline pos sync kenya, thermal printer pos nairobi',
    robots: 'index, follow',
    ogType: 'website',
    breadcrumbName: 'FAQs',
  },
  '/terms': {
    path: '/terms',
    canonicalPath: '/terms',
    title: 'Terms of Service – SokoPoS Kenya (Sokoplus Horizon)',
    description:
      'Read the SokoPoS Terms of Service by Sokoplus Horizon covering merchant accounts, KES billing, offline sync, M-Pesa & eTIMS disclaimers across Kenya.',
    keywords: 'sokopos terms of service, sokoplus horizon merchant agreement, kenya pos software terms',
    robots: 'index, follow',
    ogType: 'article',
    breadcrumbName: 'Terms of Service',
  },
  '/privacy': {
    path: '/privacy',
    canonicalPath: '/privacy',
    title: 'Privacy Policy – Kenya Data Protection | SokoPoS',
    description:
      'Learn how Sokoplus Horizon protects Kenyan retail sales records, customer credit ledgers, and M-Pesa logs under the Kenya Data Protection Act 2019.',
    keywords: 'sokopos privacy policy, kenya data protection act pos, merchant data security kenya',
    robots: 'index, follow',
    ogType: 'article',
    breadcrumbName: 'Privacy Policy',
  },
  '/ownership': {
    path: '/ownership',
    canonicalPath: '/ownership',
    title: 'Legal Notice & IP Ownership – SokoPoS Kenya',
    description:
      'Official intellectual property notice, SokoPoS™ trademark rights, and software architecture disclosures for Sokoplus Horizon retail systems in Kenya.',
    keywords: 'sokoplus horizon, sokopos trademark, sokopos legal notice kenya',
    robots: 'index, follow',
    ogType: 'article',
    breadcrumbName: 'Legal & IP Notice',
  },
  '/compliance': {
    path: '/compliance',
    canonicalPath: '/compliance',
    title: 'KRA eTIMS & Security Compliance – SokoPoS Kenya',
    description:
      'Explore SokoPoS cloud security, encryption, audit trails, and KRA eTIMS receipt verification infrastructure built for Kenyan retailers and wholesalers.',
    keywords: 'kra etims compliance pos, sokopos cloud security, retail audit trail kenya',
    robots: 'index, follow',
    ogType: 'article',
    breadcrumbName: 'Compliance & Security',
  },
  '/tools/kra-etims-code-lookup': {
    path: '/tools/kra-etims-code-lookup',
    canonicalPath: '/tools/kra-etims-code-lookup',
    title: 'KRA eTIMS Item Code Lookup Tool (1,000 Codes) – SokoPoS',
    description:
      'Free searchable lookup for 1,000 official KRA eTIMS 8-digit item classification codes used in Kenya. Filter by category, copy codes in one click, and speed up setup.',
    keywords: '',
    robots: 'index, follow',
    ogType: 'website',
    breadcrumbName: 'KRA eTIMS Code Lookup',
  },
  '/pos': {
    path: '/pos',
    canonicalPath: '/pos',
    title: 'SokoPoS Terminal Workspace',
    description: 'Authenticated SokoPoS point-of-sale checkout, inventory, and shift workspace.',
    keywords: '',
    robots: 'noindex, nofollow',
    ogType: 'website',
    breadcrumbName: 'POS Terminal',
  },
};

export interface SitemapRouteEntry {
  path: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
}

export const PUBLIC_SITEMAP_ENTRIES: readonly SitemapRouteEntry[] = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/how-it-works', changefreq: 'weekly', priority: '0.9' },
  { path: '/pricing', changefreq: 'weekly', priority: '0.9' },
  { path: '/tools/kra-etims-code-lookup', changefreq: 'weekly', priority: '0.9' },
  { path: '/faq', changefreq: 'weekly', priority: '0.8' },
  { path: '/compliance', changefreq: 'monthly', priority: '0.6' },
  { path: '/terms', changefreq: 'monthly', priority: '0.5' },
  { path: '/privacy', changefreq: 'monthly', priority: '0.5' },
  { path: '/ownership', changefreq: 'monthly', priority: '0.4' },
];

export function buildSitemapXml(lastmod?: string): string {
  const date = lastmod || new Date().toISOString().split('T')[0];
  const urlNodes = PUBLIC_SITEMAP_ENTRIES.map(
    (entry) => `  <url>
    <loc>${CANONICAL_ORIGIN}${entry.path}</loc>
    <lastmod>${date}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9 http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd">
${urlNodes}
</urlset>
`;
}

export const KRA_LOOKUP_FAQS = [
  {
    id: 'etims-code-what',
    question: 'What is a KRA eTIMS 8-digit item classification code?',
    answer:
      'Every product or service submitted through KRA eTIMS must map to an official 8-digit item classification code (UNSPSC-based) so invoices report standardized categories accurately.',
  },
  {
    id: 'etims-code-free',
    question: 'Is this KRA eTIMS code lookup tool free to use?',
    answer:
      'Yes. You can search, filter by main category, and copy any of the 1,000 official 8-digit codes free with no sign-in required.',
  },
  {
    id: 'etims-code-verify',
    question: 'Should I double-check my item code before issuing live tax invoices?',
    answer:
      'Yes. This tool is an educational reference based on the official 1,000-entry classification catalog. Always confirm final item codes and VAT status inside your official KRA eTIMS portal or Digitax account.',
  },
] as const;

export function normalizePathname(rawPath: string): string {
  const clean = (rawPath || '/').split('?')[0].split('#')[0].trim();
  if (!clean || clean === '/') return '/';
  const collapsed = clean.replace(/\/+$/, '') || '/';
  return collapsed.toLowerCase();
}

export function resolveLegacyHashToPath(rawHash: string): string | null {
  const hash = (rawHash || '').replace(/^#/, '').toLowerCase().trim();
  if (!hash) return null;
  if (hash === 'pricing' || hash === 'plans' || hash === 'price') return '/pricing';
  if (hash === 'how-it-works' || hash === 'howitworks' || hash === 'guide') return '/how-it-works';
  if (hash === 'terms' || hash === 'tos') return '/terms';
  if (hash === 'privacy') return '/privacy';
  if (hash === 'faq' || hash === 'faqs') return '/faq';
  if (hash === 'ownership' || hash === 'legal' || hash === 'ip') return '/ownership';
  if (hash === 'compliance' || hash === 'gcp') return '/compliance';
  return null;
}

export function getLegalTabFromPath(rawPath: string): LegalRouteTab | null {
  const p = normalizePathname(rawPath);
  if (p === '/terms') return 'terms';
  if (p === '/privacy') return 'privacy';
  if (p === '/faq') return 'faq';
  if (p === '/ownership') return 'ownership';
  if (p === '/compliance') return 'compliance';
  return null;
}

export function isPublicSeoPath(rawPath: string): boolean {
  const p = normalizePathname(rawPath);
  return (
    p === '/' ||
    p === '/pricing' ||
    p === '/how-it-works' ||
    p === '/tools/kra-etims-code-lookup' ||
    p === '/faq' ||
    p === '/terms' ||
    p === '/privacy' ||
    p === '/ownership' ||
    p === '/compliance' ||
    p === '/sitemap'
  );
}

export function getRouteSeoMeta(rawPath: string): RouteSeoMeta {
  const p = normalizePathname(rawPath);
  if (p.startsWith('/pos') || p.startsWith('/app') || p === '/sitemap') {
    return ROUTE_SEO_MAP['/pos'];
  }
  return ROUTE_SEO_MAP[p] || ROUTE_SEO_MAP['/'];
}

export function isCanonicalProductionHost(hostHeader?: string): boolean {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(':')[0].toLowerCase().trim();
  try {
    const canonicalHostname = new URL(CANONICAL_ORIGIN).hostname.toLowerCase();
    return hostname === canonicalHostname || hostname === `www.${canonicalHostname}`;
  } catch {
    return hostname === 'sokopos.co.ke' || hostname === 'www.sokopos.co.ke';
  }
}

export function buildRouteJsonLd(rawPath: string): Record<string, unknown> {
  const meta = getRouteSeoMeta(rawPath);
  const canonicalUrl = `${CANONICAL_ORIGIN}${meta.canonicalPath === '/' ? '/' : meta.canonicalPath}`;

  const organizationNode = {
    '@type': 'Organization',
    '@id': `${CANONICAL_ORIGIN}/#organization`,
    name: 'Sokoplus Horizon',
    legalName: 'Sokoplus Horizon',
    brand: {
      '@type': 'Brand',
      name: 'SokoPoS',
    },
    url: `${CANONICAL_ORIGIN}/`,
    email: 'support@sokoplushorizon.com',
    logo: `${CANONICAL_ORIGIN}/pwa-512x512.png`,
    areaServed: [
      { '@type': 'Country', name: 'Kenya' },
      { '@type': 'City', name: 'Nairobi' },
      { '@type': 'City', name: 'Mombasa' },
      { '@type': 'City', name: 'Kisumu' },
      { '@type': 'City', name: 'Nakuru' },
      { '@type': 'City', name: 'Eldoret' },
    ],
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Nairobi',
      addressRegion: 'Nairobi County',
      addressCountry: 'KE',
    },
    contactPoint: {
      '@type': 'ContactPoint',
      telephone: '+254-740-463021',
      email: 'support@sokoplushorizon.com',
      contactType: 'Sales and Technical Support',
      areaServed: 'KE',
      availableLanguage: ['English', 'Swahili'],
    },
  };

  const websiteNode = {
    '@type': 'WebSite',
    '@id': `${CANONICAL_ORIGIN}/#website`,
    name: 'SokoPoS Point of Sale Kenya',
    url: `${CANONICAL_ORIGIN}/`,
    inLanguage: 'en-KE',
    publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
  };

  const breadcrumbItems: Array<Record<string, unknown>> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: `${CANONICAL_ORIGIN}/`,
    },
  ];

  if (meta.canonicalPath !== '/' && meta.robots === 'index, follow') {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: meta.breadcrumbName,
      item: canonicalUrl,
    });
  } else if (meta.canonicalPath === '/') {
    breadcrumbItems.push(
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Pricing & Plans',
        item: `${CANONICAL_ORIGIN}/pricing`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: 'Kenya FAQs',
        item: `${CANONICAL_ORIGIN}/faq`,
      }
    );
  }

  const breadcrumbNode = {
    '@type': 'BreadcrumbList',
    '@id': `${canonicalUrl}#breadcrumbs`,
    itemListElement: breadcrumbItems,
  };

  const graph: Array<Record<string, unknown>> = [websiteNode, organizationNode, breadcrumbNode];

  if (meta.canonicalPath === '/' || meta.canonicalPath === '/pricing') {
    graph.push({
      '@type': ['SoftwareApplication', 'WebApplication'],
      '@id': `${CANONICAL_ORIGIN}/#software`,
      name: 'SokoPoS Point of Sale',
      alternateName: ['SokoPoS Kenya', 'SokoPoS Retail POS', 'SokoPoS Cloud POS'],
      operatingSystem: 'Web Browser, Android, iOS, Windows, macOS, Linux',
      applicationCategory: 'BusinessApplication',
      applicationSubCategory: 'Point of Sale & Retail Inventory Management',
      inLanguage: 'en-KE',
      description:
        'Cloud and offline Point of Sale software built for Kenyan supermarkets, minimarts, agrovets, hardware stores, wholesale depots, bars, wines and spirits, and restaurants.',
      url: `${CANONICAL_ORIGIN}/`,
      copyrightHolder: { '@id': `${CANONICAL_ORIGIN}/#organization` },
      copyrightYear: 2026,
      creator: { '@id': `${CANONICAL_ORIGIN}/#organization` },
      publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
      image: `${CANONICAL_ORIGIN}/og-image.jpg`,
      screenshot: `${CANONICAL_ORIGIN}/og-image.jpg`,
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'KES',
        lowPrice: '0',
        highPrice: '2999',
        offerCount: '4',
        offers: [
          {
            '@type': 'Offer',
            name: 'Free (Advisory) Account',
            price: '0',
            priceCurrency: 'KES',
            url: `${CANONICAL_ORIGIN}/pricing`,
            availability: 'https://schema.org/InStock',
          },
          {
            '@type': 'Offer',
            name: 'Starter Retail Plan',
            price: '999',
            priceCurrency: 'KES',
            url: `${CANONICAL_ORIGIN}/pricing`,
            availability: 'https://schema.org/InStock',
          },
          {
            '@type': 'Offer',
            name: 'Business Pro Plan',
            price: '1999',
            priceCurrency: 'KES',
            url: `${CANONICAL_ORIGIN}/pricing`,
            availability: 'https://schema.org/InStock',
          },
          {
            '@type': 'Offer',
            name: 'Premium Enterprise Plan',
            price: '2999',
            priceCurrency: 'KES',
            url: `${CANONICAL_ORIGIN}/pricing`,
            availability: 'https://schema.org/InStock',
          },
        ],
      },
      featureList: [
        'Safaricom M-Pesa STK Push, Till & Paybill Reconciliation',
        'Optional KRA eTIMS Tax Compliance & Standard 16% VAT Categorization',
        '100% Offline Selling with Automatic Cloud Sync',
        '58mm & 80mm ESC/POS Thermal Receipt Printing & Cash Drawer Kickout',
        'Supermarket, Agrovet, Hardware, Wholesale & Wines & Spirits Workflows',
        'Multi-Branch Inventory Tracking & Inter-Store Stock Transfers',
        'Customer Store Credit (Daftari) Ledger with WhatsApp & SMS Receipts',
      ],
    });
  }

  if (meta.canonicalPath === '/' || meta.canonicalPath === '/faq') {
    const schemaFaqs =
      meta.canonicalPath === '/faq' ? FAQ_ITEMS : FAQ_ITEMS.slice(0, 6);
    graph.push({
      '@type': 'FAQPage',
      '@id': `${CANONICAL_ORIGIN}${meta.canonicalPath === '/' ? '' : meta.canonicalPath}#faqpage`,
      mainEntity: schemaFaqs.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    });
  }

  if (meta.canonicalPath === '/tools/kra-etims-code-lookup') {
    graph.push(
      {
        '@type': 'WebApplication',
        '@id': `${CANONICAL_ORIGIN}/tools/kra-etims-code-lookup#tool`,
        name: 'KRA eTIMS 8-Digit Item Classification Code Lookup',
        url: `${CANONICAL_ORIGIN}/tools/kra-etims-code-lookup`,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'All',
        inLanguage: 'en-KE',
        description:
          'Free searchable reference tool for 1,000 official KRA eTIMS 8-digit item classification codes used by Kenyan shops and accountants.',
        isAccessibleForFree: true,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'KES',
        },
        publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${CANONICAL_ORIGIN}/tools/kra-etims-code-lookup#faqpage`,
        mainEntity: KRA_LOOKUP_FAQS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      }
    );
  }

  if (meta.canonicalPath === '/how-it-works') {
    graph.push(
      {
        '@type': 'HowTo',
        '@id': `${CANONICAL_ORIGIN}/how-it-works#howto`,
        name: 'How to start selling with SokoPoS in Kenya',
        description:
          'Four simple steps: add products, connect M-Pesa, sell and print clean receipts, and keep sales synced — with Digitax eTIMS built in and optional whenever you are ready.',
        totalTime: 'PT10M',
        step: HOW_IT_WORKS_STEPS.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.boldLead,
          text: `${step.shortLine} ${step.caption}`,
          url: `${CANONICAL_ORIGIN}/how-it-works#setup-step-${step.number}`,
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': `${CANONICAL_ORIGIN}/how-it-works#faqpage`,
        url: `${CANONICAL_ORIGIN}/how-it-works#hiw-faq`,
        name: 'SokoPoS How It Works – Frequently Asked Questions',
        inLanguage: 'en-KE',
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
        publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
        mainEntity: HOW_IT_WORKS_MINI_FAQS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          url: `${CANONICAL_ORIGIN}/how-it-works#hiw-faq-${item.id}`,
          answerCount: 1,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      }
    );
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function injectRouteSeoIntoHtml(
  html: string,
  rawPath: string,
  isProductionHost: boolean
): string {
  const meta = getRouteSeoMeta(rawPath);
  const canonicalUrl = `${CANONICAL_ORIGIN}${meta.canonicalPath === '/' ? '/' : meta.canonicalPath}`;
  const effectiveRobots = isProductionHost ? meta.robots : 'noindex, nofollow';
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);
  const safeCanonical = escapeHtmlAttr(canonicalUrl);
  const jsonLdString = JSON.stringify(buildRouteJsonLd(rawPath)).replace(/<\//g, '<\\/');

  let out = html;

  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`
  );
  out = out.replace(/\s*<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/i, '');
  out = out.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${effectiveRobots}, max-snippet:-1, max-image-preview:large, max-video-preview:-1" />`
  );
  out = out.replace(
    /<meta\s+name="googlebot"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="googlebot" content="${effectiveRobots}, max-snippet:-1, max-image-preview:large, max-video-preview:-1" />`
  );
  out = out.replace(
    /<link\s+rel="canonical"\s+id="seo-canonical-link"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" id="seo-canonical-link" href="${safeCanonical}" />`
  );
  out = out.replace(
    /<link\s+rel="alternate"\s+hreflang="en-KE"\s+id="seo-hreflang-ke"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="alternate" hreflang="en-KE" id="seo-hreflang-ke" href="${safeCanonical}" />`
  );
  out = out.replace(
    /<link\s+rel="alternate"\s+hreflang="x-default"\s+id="seo-hreflang-default"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="alternate" hreflang="x-default" id="seo-hreflang-default" href="${safeCanonical}" />`
  );
  out = out.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${meta.ogType}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${safeCanonical}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<script\s+type="application\/ld\+json"\s+id="seo-structured-data">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json" id="seo-structured-data">${jsonLdString}</script>`
  );

  return out;
}

export function syncDocumentHeadSeo(rawPath: string): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const meta = getRouteSeoMeta(rawPath);
  const canonicalUrl = `${CANONICAL_ORIGIN}${meta.canonicalPath === '/' ? '/' : meta.canonicalPath}`;
  const isProdHost = isCanonicalProductionHost(window.location.host);
  const effectiveRobots = isProdHost ? meta.robots : 'noindex, nofollow';

  document.title = meta.title;

  const setMetaContent = (selector: string, content: string) => {
    const el = document.querySelector(selector);
    if (el) el.setAttribute('content', content);
  };

  setMetaContent('meta[name="description"]', meta.description);
  setMetaContent(
    'meta[name="robots"]',
    `${effectiveRobots}, max-snippet:-1, max-image-preview:large, max-video-preview:-1`
  );
  setMetaContent(
    'meta[name="googlebot"]',
    `${effectiveRobots}, max-snippet:-1, max-image-preview:large, max-video-preview:-1`
  );
  setMetaContent('meta[property="og:type"]', meta.ogType);
  setMetaContent('meta[property="og:title"]', meta.title);
  setMetaContent('meta[property="og:description"]', meta.description);
  setMetaContent('meta[property="og:url"]', canonicalUrl);
  setMetaContent('meta[name="twitter:title"]', meta.title);
  setMetaContent('meta[name="twitter:description"]', meta.description);

  const canonicalEl = document.getElementById('seo-canonical-link');
  if (canonicalEl) canonicalEl.setAttribute('href', canonicalUrl);

  const hreflangKe = document.getElementById('seo-hreflang-ke');
  if (hreflangKe) hreflangKe.setAttribute('href', canonicalUrl);

  const hreflangDefault = document.getElementById('seo-hreflang-default');
  if (hreflangDefault) hreflangDefault.setAttribute('href', canonicalUrl);

  const schemaEl = document.getElementById('seo-structured-data');
  if (schemaEl) {
    schemaEl.textContent = JSON.stringify(buildRouteJsonLd(rawPath));
  }
}
