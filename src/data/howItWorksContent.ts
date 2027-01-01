export interface SetupStepItem {
  number: string;
  title: string;
  duration: string;
  summary: string;
  details: string[];
}

export interface ShiftStageItem {
  stage: string;
  timeHint: string;
  title: string;
  summary: string;
  highlights: string[];
}

export interface ResilienceItem {
  scenario: string;
  answer: string;
  outcome: string;
}

export interface ReadinessItem {
  label: string;
  detail: string;
}

export interface MiniFaqItem {
  id: string;
  question: string;
  answer: string;
}

export const HOW_IT_WORKS_HERO = {
  title: 'How SokoPoS works from signup to closing shift',
  subtitle:
    'Set up your shop in about 15 minutes using the phone, tablet, or laptop you already own. No technicians, no locked-in hardware, and plain-English workflows built for busy Kenyan counters.',
} as const;

export const HOW_IT_WORKS_SETUP_STEPS: SetupStepItem[] = [
  {
    number: '01',
    title: 'Create your shop account',
    duration: '2 min',
    summary:
      'Enter your business name, email, and password to open your store workspace. Pick your business type so units, taxes, and receipt defaults start ready for you.',
    details: [
      'Works for supermarkets, minimarts, agrovets, hardware stores, pharmacies, bars, and wholesale shops.',
      'Start on the free tier or test everything first inside Test Mode with zero commitment.',
    ],
  },
  {
    number: '02',
    title: 'Load your stock fast',
    duration: '5 min',
    summary:
      'You do not have to type thousands of products by hand. Add items whichever way is quickest for your counter.',
    details: [
      'Import an Excel or CSV price list straight into your catalog.',
      'Scan barcodes with your phone camera or a USB scanner to add goods on the spot.',
      'Start selling common items immediately and fill in buying prices or supplier details as deliveries arrive.',
    ],
  },
  {
    number: '03',
    title: 'Connect what you already have',
    duration: '5 min',
    summary:
      'Use your current M-Pesa Till or Paybill, receipt printer, and barcode scanner—SokoPoS fits around your counter instead of replacing it.',
    details: [
      'Pair 58mm or 80mm thermal printers over Bluetooth, USB, or Wi-Fi—or send receipts on WhatsApp.',
      'Connect M-Pesa prompts and Till payment matching, and turn on KRA eTIMS receipts whenever your shop is ready.',
    ],
  },
  {
    number: '04',
    title: 'Add cashier PINs & open Shift 1',
    duration: '3 min',
    summary:
      'Give each cashier their own 4-digit PIN and choose what they are allowed to do—like giving discounts or issuing refunds.',
    details: [
      'Enter your opening cash float and ring up your very first test receipt.',
      'Every sale is tied to the right cashier and shift so end-of-day counts stay crystal clear.',
    ],
  },
];

export const HOW_IT_WORKS_SHIFT_STAGES: ShiftStageItem[] = [
  {
    stage: 'Opening',
    timeHint: 'Start of shift',
    title: 'Open the till with a counted float',
    summary:
      'Each cashier signs in with their personal PIN and confirms the cash in the drawer before making the first sale.',
    highlights: [
      'Personal 4-digit cashier PINs prevent mix-ups between shifts.',
      'Opening float is locked into the shift record for clean evening balancing.',
      'Yesterday’s credit balances and low-stock alerts are ready immediately.',
    ],
  },
  {
    stage: 'Busy Rush',
    timeHint: 'All day checkout',
    title: 'Scan, accept split payments, and hand over a receipt',
    summary:
      'Built for fast queues. Combine cash, M-Pesa, card, or customer store credit (daftari) on the same receipt without slowing the line.',
    highlights: [
      'Quick barcode search or tap-to-add tiles for fast-moving items.',
      'Send an M-Pesa prompt to the buyer’s phone or match a Till payment code right at the till.',
      'Park a waiting customer’s basket while you serve the next person in line.',
    ],
  },
  {
    stage: 'Closing',
    timeHint: 'End of shift',
    title: 'Count the drawer and close with clarity',
    summary:
      'At closing time, count your cash and compare it against expected cash, M-Pesa totals, card slips, and credit sales in one clear Z-report.',
    highlights: [
      'Spot any cash shortage or overage immediately—before staff leave for the day.',
      'Print the shift summary on your thermal printer or save a clean PDF copy.',
      'Owners can check daily sales, profit, and restock alerts from their phone anywhere.',
    ],
  },
];

export const HOW_IT_WORKS_RESILIENCE_ITEMS: ResilienceItem[] = [
  {
    scenario: 'The internet drops mid-rush',
    answer:
      'Cashiers keep scanning, saving sales, and printing receipts without waiting for a signal. Your shop never stops serving customers.',
    outcome: 'Once Wi-Fi or mobile data comes back, pending sales sync to your account automatically.',
  },
  {
    scenario: 'A customer pays your Till directly',
    answer:
      'No problem if a buyer pays before you send a prompt. Enter the M-Pesa confirmation code or verify the Till payment directly against the receipt.',
    outcome: 'Every mobile payment stays matched to the right order with no double-counting.',
  },
  {
    scenario: 'A cashier rings up the wrong item or needs a refund',
    answer:
      'Cashiers can fix baskets before checkout. After a sale closes, voids and refunds require manager PIN approval so you stay in control.',
    outcome: 'Every refund, void, and price override is recorded with who approved it and why.',
  },
  {
    scenario: 'A counter phone or laptop is lost or replaced',
    answer:
      'Your catalog, sales history, and customer credit ledger are safely backed up to your shop account—never trapped on one screen.',
    outcome: 'Sign in on a spare phone or laptop, pick up where you left off, and remove the old device.',
  },
];

export const HOW_IT_WORKS_DAY_ONE_READY: ReadinessItem[] = [
  {
    label: 'A phone, tablet, or laptop',
    detail: 'Android, iPhone, Windows, or Mac—any device with a modern browser works immediately.',
  },
  {
    label: 'Your current product list',
    detail: 'Bring a spreadsheet, supplier invoice, or simply scan items off the shelf as you go.',
  },
  {
    label: 'Your existing M-Pesa Till or Paybill',
    detail: 'Keep the number your customers already know and trust on your counter.',
  },
  {
    label: 'Optional email for receipts & reports',
    detail: 'Useful for daily owner summaries, account recovery, and team alerts.',
  },
];

export const HOW_IT_WORKS_OPTIONAL_ADDONS: ReadinessItem[] = [
  {
    label: '58mm or 80mm thermal printer',
    detail: 'Add Bluetooth, USB, or Wi-Fi receipt printing when you want paper slips or a cash drawer kickout.',
  },
  {
    label: 'Handheld USB or Bluetooth scanner',
    detail: 'Great for supermarkets and busy counters—until then, your phone camera scans barcodes free.',
  },
  {
    label: 'KRA eTIMS activation',
    detail: 'Turn on tax-compliant receipts with 16% VAT mapping and scannable verification QR codes when ready.',
  },
  {
    label: 'Extra branches & dedicated staff logins',
    detail: 'Add a second shop or warehouse later and track stock transfers under the same owner account.',
  },
];

export const HOW_IT_WORKS_MINI_FAQS: MiniFaqItem[] = [
  {
    id: 'switch-mid-month',
    question: 'Can I switch to SokoPoS in the middle of the month without closing my shop?',
    answer:
      'Yes. Create your shop account after hours or during a quiet period, upload your top items first, and start ringing up sales the next morning. You can run it alongside your current book or old till until your team is comfortable.',
  },
  {
    id: 'train-cashiers',
    question: 'How long does it take to train cashiers?',
    answer:
      'Most cashiers feel confident in 10 to 15 minutes. The checkout screen focuses on big, clear buttons—scan or tap an item, pick cash or M-Pesa, and issue a receipt. You can also let staff practice inside Test Mode before touching real stock.',
  },
  {
    id: 'offline-sales',
    question: 'What happens to my sales if power or bundles run out?',
    answer:
      'Sales completed on your device are saved safely right away and upload automatically when your connection returns. As long as your phone or tablet has battery, you can keep checking out customers and balance the shift later.',
  },
  {
    id: 'export-data',
    question: 'Can I export my products, sales, and customer records anytime?',
    answer:
      'Yes. Your shop data always belongs to you. Download your product list, sales history, shift summaries, and customer credit statements as spreadsheets or clean PDFs whenever you need them for accounting or records.',
  },
];
