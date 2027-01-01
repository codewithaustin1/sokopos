import { FAQ_CATEGORIES, FAQ_ITEMS } from '../data/faqData';
import {
  HOW_IT_WORKS_CLOSING_CTA,
  HOW_IT_WORKS_HERO,
  HOW_IT_WORKS_MINI_FAQS,
  HOW_IT_WORKS_STEPS,
} from '../data/howItWorksContent';
import {
  LEGAL_ENTITY,
  LegalClauseSection,
  OWNERSHIP_IP_SECTIONS,
  PRIVACY_SECTIONS,
  TERMS_SECTIONS,
} from '../data/legalContent';
import { DEFAULT_PRICING_TIERS, ONE_TIME_ADD_ON_CATALOG } from '../types/pricing';
import {
  buildRouteJsonLd,
  CANONICAL_ORIGIN,
  injectRouteSeoIntoHtml,
  isPublicSeoPath,
  KRA_LOOKUP_FAQS,
  normalizePathname,
} from '../utils/seoConfig';

export const PUBLIC_PRERENDER_ROUTES = [
  '/',
  '/how-it-works',
  '/pricing',
  '/tools/kra-etims-code-lookup',
  '/faq',
  '/terms',
  '/privacy',
  '/ownership',
  '/compliance',
] as const;

export type PublicPrerenderRoute = (typeof PUBLIC_PRERENDER_ROUTES)[number];

export const PRERENDER_START_MARKER = '<!--PRERENDER_ROOT_START-->';
export const PRERENDER_END_MARKER = '<!--PRERENDER_ROOT_END-->';

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderHeader(activePath: string): string {
  const navItems: Array<{ href: string; label: string }> = [
    { href: '/', label: 'Home' },
    { href: '/how-it-works', label: 'How It Works' },
    { href: '/pricing', label: 'Pricing' },
    { href: '/faq', label: 'FAQs' },
    { href: '/compliance', label: 'Security & eTIMS' },
  ];

  const links = navItems
    .map((item) => {
      const isCurrent = activePath === item.href;
      return `<a href="${item.href}"${
        isCurrent ? ' aria-current="page"' : ''
      } style="color:${
        isCurrent ? '#15803d' : '#090d16'
      };text-decoration:none;font-size:14px;font-weight:700;white-space:nowrap;">${esc(
        item.label
      )}</a>`;
    })
    .join('');

  return `<header style="border-bottom:1px solid #e2e8f0;background:#f4f7f6;padding:14px 20px;">
  <div style="max-width:1120px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;">
    <a href="/" style="display:inline-flex;align-items:center;gap:10px;text-decoration:none;color:#090d16;font-weight:800;font-size:20px;letter-spacing:-0.02em;">
      <img src="/sokopos-logo.svg" alt="SokoPoS" width="32" height="32" style="display:block;height:32px;width:auto;" />
      <span>SokoPoS</span>
    </a>
    <nav aria-label="Primary navigation" style="display:flex;flex-wrap:wrap;align-items:center;gap:20px;">
      ${links}
    </nav>
  </div>
</header>`;
}

function renderFooter(): string {
  return `<footer style="border-top:1px solid #e2e8f0;background:#ffffff;padding:32px 20px;margin-top:48px;">
  <div style="max-width:1120px;margin:0 auto;display:flex;flex-wrap:wrap;justify-content:space-between;gap:24px;font-size:13px;color:#475569;">
    <div style="max-width:340px;">
      <p style="margin:0 0 6px;font-weight:800;color:#090d16;font-size:15px;">SokoPoS Kenya</p>
      <p style="margin:0;line-height:1.6;">Cloud and offline Point of Sale software engineered for Kenyan supermarkets, minimarts, agrovets, hardware shops, bars, and wholesalers.</p>
      <p style="margin:10px 0 0;color:#64748b;">${esc(LEGAL_ENTITY.copyrightNotice)}</p>
    </div>
    <nav aria-label="Footer navigation" style="display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start;">
      <a href="/how-it-works" style="color:#090d16;text-decoration:none;font-weight:600;">How It Works</a>
      <a href="/pricing" style="color:#090d16;text-decoration:none;font-weight:600;">Pricing &amp; Plans</a>
      <a href="/tools/kra-etims-code-lookup" style="color:#090d16;text-decoration:none;font-weight:600;">eTIMS Code Lookup</a>
      <a href="/faq" style="color:#090d16;text-decoration:none;font-weight:600;">FAQs</a>
      <a href="/terms" style="color:#090d16;text-decoration:none;font-weight:600;">Terms of Service</a>
      <a href="/privacy" style="color:#090d16;text-decoration:none;font-weight:600;">Privacy Policy</a>
      <a href="/ownership" style="color:#090d16;text-decoration:none;font-weight:600;">Legal &amp; IP Notice</a>
      <a href="/compliance" style="color:#090d16;text-decoration:none;font-weight:600;">KRA eTIMS &amp; Security</a>
    </nav>
  </div>
</footer>`;
}

function renderLegalSections(sections: LegalClauseSection[]): string {
  return sections
    .map((sec) => {
      const paragraphs = sec.paragraphs
        .map(
          (p) =>
            `<p style="margin:0 0 12px;color:#334155;font-size:15px;line-height:1.7;">${esc(p)}</p>`
        )
        .join('');
      const bullets = sec.bullets?.length
        ? `<ul style="margin:8px 0 12px;padding-left:20px;color:#334155;font-size:15px;line-height:1.65;">${sec.bullets
            .map(
              (b) =>
                `<li style="margin-bottom:6px;">${
                  b.label ? `<strong>${esc(b.label)}:</strong> ` : ''
                }${esc(b.text)}</li>`
            )
            .join('')}</ul>`
        : '';
      const callout = sec.callout
        ? `<p style="margin:12px 0 0;padding:12px 16px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;color:#0f172a;font-size:14px;line-height:1.6;">${esc(
            sec.callout
          )}</p>`
        : '';
      return `<article style="padding:20px 0;border-bottom:1px solid #e2e8f0;">
        <h2 style="margin:0 0 10px;font-size:20px;font-weight:700;color:#090d16;">${esc(
          sec.number
        )}. ${esc(sec.title)}</h2>
        ${paragraphs}
        ${bullets}
        ${callout}
      </article>`;
    })
    .join('');
}

function renderHomePageBody(): string {
  const activePaidTiers = DEFAULT_PRICING_TIERS.filter(
    (t) => t.isActive && t.monthlyPrice > 0
  ).sort((a, b) => a.monthlyPrice - b.monthlyPrice);
  const startingPrice = activePaidTiers[0]?.monthlyPrice ?? 999;

  const industries = [
    'Supermarkets &amp; Minimarts',
    'Agrovets &amp; Animal Feeds',
    'Hardware Stores &amp; Depots',
    'Wines &amp; Spirits and Bars',
    'Pharmacies &amp; Chemists',
    'Wholesale &amp; Distribution',
  ];

  const topFaqs = FAQ_ITEMS.filter((item) =>
    [
      'faq-mpesa-support',
      'faq-offline-capability',
      'faq-kra-etims',
      'faq-pricing-plans',
    ].includes(item.id)
  );

  return `<main style="max-width:1120px;margin:0 auto;padding:32px 20px 0;">
  <section style="background:linear-gradient(135deg,#d1fae5 0%,#e0f2fe 55%,#fef3c7 100%);border:1px solid #a7f3d0;border-radius:24px;padding:36px 28px;">
    <h1 style="margin:0 0 14px;font-size:clamp(30px,4.2vw,52px);line-height:1.08;letter-spacing:-0.03em;font-weight:800;color:#090d16;max-width:16ch;">
      Software built for how Kenyan counters actually close.
    </h1>
    <p style="margin:0 0 22px;font-size:17px;line-height:1.6;color:#334155;max-width:56ch;">
      SokoPoS is cloud and offline Point of Sale software for Kenyan supermarkets, minimarts, agrovets, hardware shops, bars, and wholesale depots. Match M-Pesa STK Push and Till payments, issue KRA eTIMS receipts, and keep selling even when the internet drops.
    </p>
    <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;">
      <a href="/pos" style="display:inline-flex;align-items:center;justify-content:center;padding:12px 24px;border-radius:999px;background:#15803d;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">Log in</a>
      <a href="/pricing" style="display:inline-flex;align-items:center;justify-content:center;padding:12px 24px;border-radius:999px;background:#ffffff;color:#090d16;border:1px solid #090d16;font-weight:700;font-size:14px;text-decoration:none;">View Pricing</a>
    </div>
    <p style="margin:14px 0 0;font-size:13px;color:#475569;">Safaricom M-Pesa STK &amp; Till · KRA eTIMS via Digitax · Offline IndexedDB Queue · 58mm &amp; 80mm Thermal Printers</p>
  </section>

  <section style="padding:40px 0;border-bottom:1px solid #e2e8f0;">
    <h2 style="margin:0 0 12px;font-size:28px;font-weight:800;color:#090d16;letter-spacing:-0.02em;">Built for every Kenyan retail counter</h2>
    <p style="margin:0 0 18px;font-size:15px;color:#475569;line-height:1.6;max-width:65ch;">
      Serve customers across Nairobi, Mombasa, Kisumu, Nakuru, Eldoret, and nationwide on phones, tablets, or laptops you already own—no locked-in hardware bundle required.
    </p>
    <ul style="margin:0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">
      ${industries
        .map(
          (name) =>
            `<li style="background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;font-size:14px;font-weight:700;color:#090d16;">${name}</li>`
        )
        .join('')}
    </ul>
  </section>

  <section style="padding:40px 0;border-bottom:1px solid #e2e8f0;">
    <h2 style="margin:0 0 12px;font-size:26px;font-weight:800;color:#090d16;">Plans start from Ksh ${startingPrice.toLocaleString('en-KE')}/mo</h2>
    <p style="margin:0 0 16px;font-size:15px;color:#475569;line-height:1.6;">
      Free account available · Save 2 months on annual billing · One-time license option · Pay via M-Pesa or card.
    </p>
    <a href="/pricing" style="color:#15803d;font-weight:700;font-size:14px;text-decoration:underline;">Compare all SokoPoS plans &rarr;</a>
  </section>

  <section style="padding:40px 0;">
    <h2 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#090d16;">Frequently asked questions</h2>
    ${topFaqs
      .map(
        (faq) => `<article style="padding:16px 0;border-bottom:1px solid #e2e8f0;">
        <h3 style="margin:0 0 6px;font-size:16px;font-weight:700;color:#090d16;">${esc(faq.question)}</h3>
        <p style="margin:0;font-size:14px;line-height:1.65;color:#475569;">${esc(faq.answer)}</p>
      </article>`
      )
      .join('')}
    <p style="margin:18px 0 0;"><a href="/faq" style="color:#15803d;font-weight:700;font-size:14px;text-decoration:underline;">Read all SokoPoS Kenya FAQs &rarr;</a></p>
  </section>
</main>`;
}

function renderPricingPageBody(): string {
  const tierCards = DEFAULT_PRICING_TIERS.filter((t) => t.isActive)
    .map((tier) => {
      const priceLine =
        tier.monthlyPrice === 0
          ? `KES 0/month${
              tier.consultationFee
                ? ` · One-time KES ${tier.consultationFee.toLocaleString('en-KE')} onboarding`
                : ''
            }`
          : `KES ${tier.monthlyPrice.toLocaleString('en-KE')}/month · KES ${tier.annualPrice.toLocaleString(
              'en-KE'
            )}/year`;
      const oneTimeLine = tier.oneTimeLicensePrice
        ? `<p style="margin:4px 0 0;font-size:13px;color:#475569;">One-time license: KES ${tier.oneTimeLicensePrice.toLocaleString(
            'en-KE'
          )} (Year 1 maintenance included)</p>`
        : '';
      const features = tier.features
        .map((f) => `<li style="margin-bottom:6px;font-size:14px;color:#334155;">${esc(f)}</li>`)
        .join('');
      return `<article style="background:#ffffff;border:1px solid ${
        tier.isPopular ? '#15803d' : '#e2e8f0'
      };border-radius:20px;padding:24px;">
        <h2 style="margin:0 0 6px;font-size:20px;font-weight:800;color:#090d16;">${esc(
          tier.name
        )} (${esc(tier.alias)})</h2>
        <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#15803d;">${esc(
          priceLine
        )}</p>
        ${oneTimeLine}
        <p style="margin:10px 0 14px;font-size:14px;color:#475569;line-height:1.55;">${esc(
          tier.description
        )}</p>
        <ul style="margin:0;padding-left:18px;line-height:1.55;">${features}</ul>
      </article>`;
    })
    .join('');

  const addOns = ONE_TIME_ADD_ON_CATALOG.map(
    (addon) => `<li style="margin-bottom:8px;font-size:14px;color:#334155;">
      <strong>${esc(addon.title)}</strong> — KES ${addon.oneTimePrice.toLocaleString(
      'en-KE'
    )} one-time (KES ${addon.annualMaintenancePrice.toLocaleString(
      'en-KE'
    )}/yr maintenance): ${esc(addon.description)}
    </li>`
  ).join('');

  return `<main style="max-width:1120px;margin:0 auto;padding:36px 20px 0;">
  <h1 style="margin:0 0 10px;font-size:clamp(28px,4vw,44px);font-weight:800;letter-spacing:-0.03em;color:#090d16;">SokoPoS Pricing &amp; Plans in Kenya</h1>
  <p style="margin:0 0 28px;font-size:16px;color:#475569;line-height:1.6;max-width:65ch;">
    Transparent KES pricing for single counters, busy minimarts, and multi-branch retail chains. M-Pesa, KRA eTIMS, offline checkout, and thermal receipt printing included.
  </p>
  <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;margin-bottom:36px;">
    ${tierCards}
  </section>
  <section style="background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;padding:24px;">
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:800;color:#090d16;">Optional one-time module add-ons (Starter license)</h2>
    <ul style="margin:0;padding-left:18px;line-height:1.6;">${addOns}</ul>
    <p style="margin:16px 0 0;font-size:14px;color:#475569;">Questions about plans or onboarding? <a href="/faq" style="color:#15803d;font-weight:700;">Read our FAQs</a> or <a href="/" style="color:#15803d;font-weight:700;">return to SokoPoS home</a>.</p>
  </section>
</main>`;
}

function renderHowItWorksPageBody(): string {
  const stepCards = HOW_IT_WORKS_STEPS.map(
    (step) => `<article id="setup-step-${esc(
      step.number
    )}" style="background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;padding:24px;">
      <p style="margin:0 0 10px;font-size:13px;font-weight:800;color:#15803d;">${esc(
        step.label
      )}</p>
      <h2 style="margin:0 0 8px;font-size:18px;line-height:1.45;font-weight:400;color:#334155;">
        <strong style="font-weight:800;color:#090d16;">${esc(step.boldLead)}</strong> ${esc(
          step.shortLine
        )}
      </h2>
      <p style="margin:0;font-size:14px;color:#64748b;">${esc(step.caption)}</p>
    </article>`
  ).join('');

  const faqBlocks = HOW_IT_WORKS_MINI_FAQS.map(
    (faq) => `<article id="hiw-faq-${esc(faq.id)}" style="padding:16px 0;border-bottom:1px solid #e2e8f0;">
      <h3 style="margin:0 0 6px;font-size:16px;font-weight:700;color:#090d16;">${esc(
        faq.question
      )}</h3>
      <p style="margin:0;font-size:14px;line-height:1.65;color:#475569;">${esc(faq.answer)}</p>
    </article>`
  ).join('');

  return `<main style="max-width:1120px;margin:0 auto;padding:36px 20px 0;">
  <section style="background:#ffffff;border:1px solid #e2e8f0;border-radius:24px;padding:36px 28px;margin-bottom:32px;">
    <h1 style="margin:0 0 12px;font-size:clamp(28px,4.2vw,46px);line-height:1.08;letter-spacing:-0.03em;font-weight:800;color:#090d16;max-width:22ch;">
      ${esc(HOW_IT_WORKS_HERO.title)}
    </h1>
    <p style="margin:0;font-size:16px;line-height:1.65;color:#475569;max-width:54ch;">
      ${esc(HOW_IT_WORKS_HERO.subtitle)}
    </p>
  </section>

  <section style="margin-bottom:44px;">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px;">
      ${stepCards}
    </div>
  </section>

  <section id="hiw-faq" style="margin-bottom:44px;">
    <h2 style="margin:0 0 12px;font-size:26px;font-weight:800;color:#090d16;letter-spacing:-0.02em;">Quick answers</h2>
    ${faqBlocks}
    <p style="margin:16px 0 0;"><a href="/faq" style="color:#15803d;font-weight:700;font-size:14px;text-decoration:underline;">See all SokoPoS FAQs &rarr;</a></p>
  </section>

  <section style="background:#ffffff;border:1px solid #e2e8f0;border-radius:24px;padding:32px 24px;text-align:center;">
    <h2 style="margin:0 0 18px;font-size:26px;font-weight:800;color:#090d16;">${esc(
      HOW_IT_WORKS_CLOSING_CTA.lead
    )}</h2>
    <div style="margin-bottom:14px;">
      <a href="/" style="display:inline-flex;align-items:center;justify-content:center;padding:12px 28px;border-radius:999px;background:#15803d;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">${esc(
        HOW_IT_WORKS_CLOSING_CTA.buttonLabel
      )}</a>
    </div>
    <p style="margin:0;font-size:14px;color:#475569;"><a href="/pricing" style="color:#15803d;font-weight:700;text-decoration:underline;">${esc(
      HOW_IT_WORKS_CLOSING_CTA.pricingLinkLabel
    )} &rarr;</a></p>
  </section>
</main>`;
}

function renderFaqPageBody(): string {
  const categories = FAQ_CATEGORIES.filter((cat) => cat !== 'All');
  const sections = categories
    .map((category) => {
      const items = FAQ_ITEMS.filter((item) => item.category === category);
      if (items.length === 0) return '';
      return `<section style="margin-bottom:32px;">
        <h2 style="margin:0 0 12px;font-size:22px;font-weight:800;color:#090d16;padding-bottom:8px;border-bottom:2px solid #e2e8f0;">${esc(
          category
        )}</h2>
        ${items
          .map(
            (item) => `<article style="padding:16px 0;border-bottom:1px solid #e2e8f0;">
              <h3 style="margin:0 0 8px;font-size:16px;font-weight:700;color:#090d16;">${esc(
                item.question
              )}</h3>
              <p style="margin:0;font-size:15px;line-height:1.7;color:#334155;">${esc(
                item.answer
              )}</p>
            </article>`
          )
          .join('')}
      </section>`;
    })
    .join('');

  return `<main style="max-width:920px;margin:0 auto;padding:36px 20px 0;">
  <h1 style="margin:0 0 10px;font-size:clamp(28px,4vw,42px);font-weight:800;letter-spacing:-0.03em;color:#090d16;">SokoPoS Kenya Frequently Asked Questions</h1>
  <p style="margin:0 0 28px;font-size:16px;color:#475569;line-height:1.6;">
    Detailed answers covering Safaricom M-Pesa STK Push, KRA eTIMS invoicing, offline sync, barcode scanners, thermal printers, pricing, and merchant data security.
  </p>
  ${sections}
</main>`;
}

function renderLegalPageBody(
  heading: string,
  intro: string,
  sections: LegalClauseSection[]
): string {
  return `<main style="max-width:920px;margin:0 auto;padding:36px 20px 0;">
  <h1 style="margin:0 0 10px;font-size:clamp(26px,3.8vw,40px);font-weight:800;letter-spacing:-0.03em;color:#090d16;">${esc(
    heading
  )}</h1>
  <p style="margin:0 0 8px;font-size:13px;color:#64748b;">Last Revised: ${esc(
    LEGAL_ENTITY.lastRevised
  )} · ${esc(LEGAL_ENTITY.platformLabel)} · Contact: ${esc(LEGAL_ENTITY.legalEmail)}</p>
  <p style="margin:0 0 24px;font-size:15px;color:#475569;line-height:1.7;">${esc(intro)}</p>
  ${renderLegalSections(sections)}
</main>`;
}

function renderCompliancePageBody(): string {
  return `<main style="max-width:920px;margin:0 auto;padding:36px 20px 0;">
  <h1 style="margin:0 0 10px;font-size:clamp(26px,3.8vw,40px);font-weight:800;letter-spacing:-0.03em;color:#090d16;">KRA eTIMS &amp; Cloud Security Compliance</h1>
  <p style="margin:0 0 24px;font-size:16px;color:#475569;line-height:1.7;">
    SokoPoS is built for Kenyan retail accountability—combining multi-tenant tenant isolation, encrypted cloud persistence, salted cashier PIN hashing, audit trails, and KRA eTIMS receipt workflows via Digitax.
  </p>
  <article style="padding:18px 0;border-bottom:1px solid #e2e8f0;">
    <h2 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#090d16;">KRA eTIMS Fiscal Invoicing</h2>
    <p style="margin:0;font-size:15px;line-height:1.7;color:#334155;">Supports 16% VAT, zero-rated, and exempt item categorization, buyer PIN capture, receipt signing via Digitax, and scannable verification QR codes on 58mm and 80mm thermal receipts.</p>
  </article>
  <article style="padding:18px 0;border-bottom:1px solid #e2e8f0;">
    <h2 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#090d16;">Data Isolation &amp; Role-Based Security</h2>
    <p style="margin:0;font-size:15px;line-height:1.7;color:#334155;">Each shop operates in an isolated tenant scope with authenticated row-level security rules, salted bcrypt cashier PIN hashing, supervisor override logs for voids and refunds, and granular RBAC permissions.</p>
  </article>
  <article style="padding:18px 0;border-bottom:1px solid #e2e8f0;">
    <h2 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#090d16;">Kenya Data Protection Act 2019 &amp; Portability</h2>
    <p style="margin:0;font-size:15px;line-height:1.7;color:#334155;">Merchants retain 100% ownership of store catalogs, sales logs, and customer credit ledgers, with full CSV/JSON export and encrypted off-site cloud backup tools available at any time.</p>
  </article>
</main>`;
}

function renderKraLookupPageBody(): string {
  const faqHtml = KRA_LOOKUP_FAQS.map(
    (item) => `<article style="padding:14px 0;border-bottom:1px solid #e2e8f0;">
      <h3 style="margin:0 0 6px;font-size:16px;font-weight:700;color:#090d16;">${esc(item.question)}</h3>
      <p style="margin:0;font-size:15px;line-height:1.65;color:#334155;">${esc(item.answer)}</p>
    </article>`
  ).join('');

  return `<main style="max-width:980px;margin:0 auto;padding:36px 20px 0;">
  <h1 style="margin:0 0 10px;font-size:clamp(28px,4vw,42px);font-weight:800;letter-spacing:-0.03em;color:#090d16;">KRA eTIMS 8-Digit Item Code Lookup</h1>
  <p style="margin:0 0 24px;font-size:16px;color:#475569;line-height:1.6;">
    Search and copy from 1,000 official KRA eTIMS item classification codes used by Kenyan supermarkets, agrovets, hardware shops, wholesalers, and accountants. Free, instant, and no sign-in required.
  </p>
  <section style="background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;margin-bottom:28px;">
    <h2 style="margin:0 0 8px;font-size:18px;font-weight:700;color:#090d16;">Common Reference Categories</h2>
    <p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
      Includes live animals &amp; animal feed, agricultural supplies, food &amp; beverages, building &amp; hardware materials, fuels &amp; lubricants, pharmaceuticals, cleaning &amp; household goods, electronics, apparel, and business services. Always verify final tax codes and VAT status inside your official KRA eTIMS portal or Digitax account.
    </p>
  </section>
  <section style="margin-bottom:28px;">
    <h2 style="margin:0 0 12px;font-size:22px;font-weight:800;color:#090d16;">Frequently Asked Questions</h2>
    ${faqHtml}
  </section>
  <section style="background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;text-align:center;">
    <h2 style="margin:0 0 8px;font-size:20px;font-weight:800;color:#090d16;">Found your codes? Load them into SokoPoS.</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#475569;">Sell with M-Pesa, track stock, and turn on optional KRA eTIMS when your shop is ready.</p>
    <a href="/pricing" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#15803d;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">Start Free</a>
  </section>
</main>`;
}

export function buildNotFoundPageHtml(): string {
  const jsonLd = JSON.stringify(buildRouteJsonLd('/'));
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Page Not Found – SokoPoS Kenya</title>
    <meta name="robots" content="noindex, follow" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <script type="application/ld+json">${jsonLd.replace(/<\//g, '<\\/')}</script>
  </head>
  <body style="margin:0;background:#f4f7f6;color:#090d16;font-family:'Figtree',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;min-height:100vh;display:flex;flex-direction:column;">
    ${renderHeader('/')}
    <main style="flex:1;max-width:680px;margin:0 auto;padding:64px 20px;text-align:center;">
      <p style="margin:0 0 8px;font-size:14px;font-weight:700;color:#15803d;letter-spacing:0.06em;text-transform:uppercase;">404</p>
      <h1 style="margin:0 0 12px;font-size:clamp(28px,4vw,42px);font-weight:800;letter-spacing:-0.03em;color:#090d16;">We could not find that page</h1>
      <p style="margin:0 0 28px;font-size:16px;color:#475569;line-height:1.6;">The link may have moved or been typed incorrectly. Jump back to a helpful SokoPoS page below.</p>
      <div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;">
        <a href="${esc(CANONICAL_ORIGIN)}/" style="padding:12px 22px;border-radius:999px;background:#15803d;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">Go to Home</a>
        <a href="/tools/kra-etims-code-lookup" style="padding:12px 22px;border-radius:999px;background:#ffffff;border:1px solid #cbd5e1;color:#090d16;font-weight:700;font-size:14px;text-decoration:none;">eTIMS Code Lookup</a>
        <a href="/pricing" style="padding:12px 22px;border-radius:999px;background:#ffffff;border:1px solid #cbd5e1;color:#090d16;font-weight:700;font-size:14px;text-decoration:none;">View Pricing</a>
      </div>
    </main>
    ${renderFooter()}
  </body>
</html>`;
}

export function buildPrerenderedBodyHtml(rawPath: string): string | null {
  const path = normalizePathname(rawPath);
  if (!isPublicSeoPath(path) || path === '/sitemap') {
    return null;
  }

  let mainHtml = '';
  switch (path) {
    case '/':
      mainHtml = renderHomePageBody();
      break;
    case '/how-it-works':
      mainHtml = renderHowItWorksPageBody();
      break;
    case '/pricing':
      mainHtml = renderPricingPageBody();
      break;
    case '/tools/kra-etims-code-lookup':
      mainHtml = renderKraLookupPageBody();
      break;
    case '/faq':
      mainHtml = renderFaqPageBody();
      break;
    case '/terms':
      mainHtml = renderLegalPageBody(
        `${LEGAL_ENTITY.trademarkName} Terms of Service`,
        `Commercial software license and merchant agreement for SokoPoS operated by ${LEGAL_ENTITY.companyName}.`,
        TERMS_SECTIONS
      );
      break;
    case '/privacy':
      mainHtml = renderLegalPageBody(
        `${LEGAL_ENTITY.productName} Privacy Policy`,
        `How ${LEGAL_ENTITY.companyName} protects Kenyan merchant sales records, staff accounts, and customer ledgers under the Kenya Data Protection Act 2019.`,
        PRIVACY_SECTIONS
      );
      break;
    case '/ownership':
      mainHtml = renderLegalPageBody(
        `${LEGAL_ENTITY.trademarkName} Legal Notice & IP Ownership`,
        `Official intellectual property disclosures, trademark ownership, and governing law notices for ${LEGAL_ENTITY.companyName}.`,
        OWNERSHIP_IP_SECTIONS
      );
      break;
    case '/compliance':
      mainHtml = renderCompliancePageBody();
      break;
    default:
      return null;
  }

  return `<div data-prerendered-route="${esc(
    path
  )}" style="min-height:100vh;background:#f4f7f6;color:#090d16;font-family:'Figtree',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">${renderHeader(
    path
  )}${mainHtml}${renderFooter()}</div>`;
}

export function injectPrerenderedRouteHtml(
  html: string,
  rawPath: string,
  isProductionHost: boolean
): string {
  const path = normalizePathname(rawPath);
  const withHeadSeo = injectRouteSeoIntoHtml(html, path, isProductionHost);
  const prerenderedBody = buildPrerenderedBodyHtml(path);

  if (!prerenderedBody) {
    return withHeadSeo;
  }

  const startIdx = withHeadSeo.indexOf(PRERENDER_START_MARKER);
  const endIdx = withHeadSeo.indexOf(PRERENDER_END_MARKER);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (
      withHeadSeo.slice(0, startIdx + PRERENDER_START_MARKER.length) +
      '\n' +
      prerenderedBody +
      '\n      ' +
      withHeadSeo.slice(endIdx)
    );
  }

  return withHeadSeo;
}
