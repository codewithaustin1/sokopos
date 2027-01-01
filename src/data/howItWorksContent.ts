export interface HowItWorksStepItem {
  number: string;
  label: string;
  boldLead: string;
  shortLine: string;
  caption: string;
}

export interface MiniFaqItem {
  id: string;
  question: string;
  answer: string;
}

export const HOW_IT_WORKS_HERO = {
  title: 'Get selling in minutes. Track every shilling clearly.',
  subtitle:
    'No training needed. No paperwork to start. eTIMS via Digitax is built in — turned on only when you are ready.',
} as const;

export const HOW_IT_WORKS_STEPS: HowItWorksStepItem[] = [
  {
    number: '01',
    label: 'Step 1',
    boldLead: 'Add your products.',
    shortLine: 'Type them in, or upload a CSV in bulk.',
    caption: 'We check the details for you.',
  },
  {
    number: '02',
    label: 'Step 2',
    boldLead: 'Connect your M-Pesa Till or Paybill.',
    shortLine: 'Paste your details once to match payments fast — Digitax eTIMS stays optional.',
    caption: 'Built in, turned on only when you are ready.',
  },
  {
    number: '03',
    label: 'Step 3',
    boldLead: 'Sell and print clean receipts.',
    shortLine: 'Scan, take cash or M-Pesa, print — all in one flow.',
    caption: 'Print thermal receipts, share on WhatsApp, or add eTIMS later.',
  },
  {
    number: '04',
    label: 'Step 4',
    boldLead: 'Everything stays backed up and synced.',
    shortLine:
      'Sales and stock update across your shop — and sync to Digitax eTIMS only when turned on.',
    caption: 'Zero pressure to start. Ready whenever your shop grows.',
  },
];

export const HOW_IT_WORKS_CLOSING_CTA = {
  lead: 'Start free — no card needed.',
  buttonLabel: 'Get Started',
  pricingLinkLabel: 'Compare plans & pricing',
} as const;

export const HOW_IT_WORKS_MINI_FAQS: MiniFaqItem[] = [
  {
    id: 'switch-mid-month',
    question: 'Can I switch mid-month without closing my shop?',
    answer:
      'Yes. Set up your account after hours, add your fast-moving items, and open normally the next morning.',
  },
  {
    id: 'train-cashiers',
    question: 'How long does it take cashiers to learn?',
    answer:
      'About 10 to 15 minutes. The screen uses clear, simple buttons, and staff can practice in Test Mode first.',
  },
  {
    id: 'offline-sales',
    question: 'What if my bundles run out during the day?',
    answer:
      'You can keep selling normally on your device. As soon as data or Wi-Fi comes back, your sales catch up automatically.',
  },
  {
    id: 'export-data',
    question: 'Can I download my records anytime?',
    answer:
      'Yes. Your shop records belong to you, and you can save your items, sales, and customer balances whenever you need.',
  },
];
