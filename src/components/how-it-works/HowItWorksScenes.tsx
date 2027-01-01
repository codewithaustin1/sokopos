import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { SPRING_EASE } from '../common/MotionPrimitives';

/**
 * Consistent warm flat-cartoon Kenyan shopkeeper SVG shared across steps 1 and 3
 * for visual continuity, paired with small real UI snippets.
 */
const CartoonShopkeeper: React.FC<{ pose: 'shelf' | 'scanner' }> = ({ pose }) => (
  <svg
    viewBox="0 0 112 132"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="w-[88px] sm:w-[96px] h-auto shrink-0 select-none"
    aria-hidden="true"
  >
    {/* Soft floor shadow */}
    <ellipse cx="52" cy="124" rx="30" ry="5" fill="#e2e8f0" />

    {/* Shirt sleeves / shoulders */}
    <path
      d="M24 92C24 78 35 70 52 70C69 70 80 78 80 92V120H24V92Z"
      fill="#fef3c7"
      stroke="#090d16"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />

    {/* Green shop apron */}
    <path
      d="M34 80H70L74 120H30L34 80Z"
      fill="#15803d"
      stroke="#090d16"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />
    {/* Apron straps */}
    <path d="M38 71V80M66 71V80" stroke="#15803d" strokeWidth="4" strokeLinecap="round" />
    {/* Apron pocket */}
    <rect
      x="43"
      y="96"
      width="18"
      height="12"
      rx="3"
      fill="#166534"
      stroke="#090d16"
      strokeWidth="1.6"
    />

    {/* Neck */}
    <rect x="46" y="60" width="12" height="12" rx="4" fill="#9a5b32" />

    {/* Hair / curly afro crown */}
    <circle cx="52" cy="36" r="22" fill="#1e293b" />
    <circle cx="38" cy="30" r="9" fill="#1e293b" />
    <circle cx="66" cy="30" r="9" fill="#1e293b" />
    <circle cx="52" cy="21" r="10" fill="#1e293b" />

    {/* Warm smiling face */}
    <rect
      x="35"
      y="28"
      width="34"
      height="36"
      rx="16"
      fill="#a86438"
      stroke="#090d16"
      strokeWidth="2.2"
    />
    {/* Ears */}
    <circle cx="34" cy="46" r="4" fill="#a86438" stroke="#090d16" strokeWidth="1.8" />
    <circle cx="70" cy="46" r="4" fill="#a86438" stroke="#090d16" strokeWidth="1.8" />
    {/* Eyes */}
    <circle cx="45" cy="44" r="2.2" fill="#090d16" />
    <circle cx="59" cy="44" r="2.2" fill="#090d16" />
    {/* Warm smile */}
    <path
      d="M46 53C49.5 56.5 54.5 56.5 58 53"
      stroke="#090d16"
      strokeWidth="2.2"
      strokeLinecap="round"
    />

    {pose === 'shelf' ? (
      <>
        {/* Right arm reaching cheerfully toward shelf with a small item box */}
        <path
          d="M76 86C86 84 94 78 96 70"
          stroke="#090d16"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M76 86C86 84 94 78 96 70"
          stroke="#a86438"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        <rect
          x="88"
          y="58"
          width="16"
          height="14"
          rx="3"
          fill="#fbbf24"
          stroke="#090d16"
          strokeWidth="1.8"
        />
      </>
    ) : (
      <>
        {/* Cashier arm holding compact barcode scanner */}
        <path
          d="M76 86C84 85 90 80 93 74"
          stroke="#090d16"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M76 86C84 85 90 80 93 74"
          stroke="#a86438"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        {/* Handheld scanner */}
        <path
          d="M89 74L95 62L103 65L99 74H89Z"
          fill="#090d16"
          stroke="#090d16"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </>
    )}
  </svg>
);

const stageFrameClass =
  'relative rounded-2xl border border-[#e2e8f0] bg-[#f8fafc] px-4 py-5 sm:px-5 sm:py-6 min-h-[214px] flex items-center justify-center overflow-hidden';

/** Step 1: Cartoon shop owner placing items onto a shelf + phone snippet showing item list */
export const Step1AddProductsVisual: React.FC = () => {
  const reducedMotion = Boolean(useReducedMotion());

  const shelfGoods = [
    { x: 14, y: 12, w: 18, h: 24, color: '#fbbf24', delay: 0.14 },
    { x: 38, y: 16, w: 16, h: 20, color: '#38bdf8', delay: 0.34 },
    { x: 60, y: 10, w: 18, h: 26, color: '#34d399', delay: 0.54 },
    { x: 20, y: 48, w: 22, h: 22, color: '#fb923c', delay: 0.72 },
  ];

  return (
    <div className={stageFrameClass} aria-hidden="true">
      <div className="w-full flex items-center justify-between gap-2 sm:gap-4 max-w-[430px]">
        {/* Cartoon Shopkeeper + Shelf */}
        <div className="flex items-end gap-1.5 sm:gap-2 shrink-0">
          <CartoonShopkeeper pose="shelf" />

          {/* Warm wooden shop shelf with items popping in */}
          <svg
            viewBox="0 0 92 104"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-[74px] sm:w-[84px] h-auto shrink-0"
          >
            <rect
              x="6"
              y="6"
              width="80"
              height="92"
              rx="8"
              fill="#fffbeb"
              stroke="#090d16"
              strokeWidth="2"
            />
            {/* Shelf planks */}
            <rect x="6" y="36" width="80" height="5" fill="#d97706" stroke="#090d16" strokeWidth="1.6" />
            <rect x="6" y="70" width="80" height="5" fill="#d97706" stroke="#090d16" strokeWidth="1.6" />

            {shelfGoods.map((item, idx) => (
              <motion.rect
                key={idx}
                x={item.x}
                y={item.y}
                width={item.w}
                height={item.h}
                rx="3"
                fill={item.color}
                stroke="#090d16"
                strokeWidth="1.7"
                initial={reducedMotion ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.6, y: -10 }}
                whileInView={{ opacity: 1, scale: 1, y: 0 }}
                viewport={{ once: true, amount: 0.35 }}
                transition={{
                  duration: 0.32,
                  delay: reducedMotion ? 0 : item.delay,
                  ease: SPRING_EASE,
                }}
              />
            ))}
          </svg>
        </div>

        {/* Small Real Phone UI Snippet: Item List + CSV */}
        <motion.div
          initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.36, delay: reducedMotion ? 0 : 0.25, ease: SPRING_EASE }}
          className="w-[152px] sm:w-[172px] rounded-2xl border border-[#cbd5e1] bg-white p-2.5 shadow-xs shrink-0"
        >
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[#e2e8f0]">
            <span className="text-[11px] font-extrabold text-[#090d16]">Products</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#15803d]">
              <Upload className="w-3 h-3" />
              CSV
            </span>
          </div>
          <div className="space-y-1.5">
            {[
              { name: 'Cooking Oil 1L', price: '340' },
              { name: 'Maize Flour 2kg', price: '185' },
              { name: 'Sugar 1kg', price: '170' },
            ].map((row) => (
              <div
                key={row.name}
                className="flex items-center justify-between rounded-lg bg-[#f8fafc] px-2 py-1 text-[10px]"
              >
                <span className="font-semibold text-[#334155] truncate pr-1">{row.name}</span>
                <span className="font-bold text-[#090d16] tabular-nums shrink-0">{row.price}</span>
              </div>
            ))}
          </div>
        </motion.div>
      </div>
    </div>
  );
};

/** Step 2: Two simple plug icons (M-Pesa + Digitax) snapping together + Till/Paybill UI snippet */
export const Step2ConnectMpesaDigitaxVisual: React.FC = () => {
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <div className={stageFrameClass} aria-hidden="true">
      <div className="w-full max-w-[360px] space-y-4">
        {/* Two plug connectors snapping together + green check */}
        <div className="flex items-center justify-center gap-2">
          <motion.div
            initial={reducedMotion ? { x: 0, opacity: 1 } : { x: -24, opacity: 0.4 }}
            whileInView={{ x: 0, opacity: 1 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.45, delay: reducedMotion ? 0 : 0.15, ease: SPRING_EASE }}
            className="flex items-center gap-1.5 rounded-xl border border-[#15803d]/30 bg-[#f0fdf4] px-3 py-2 shadow-xs"
          >
            <span className="w-2.5 h-2.5 rounded-sm bg-[#15803d]" />
            <span className="text-xs font-extrabold text-[#15803d] whitespace-nowrap">M-Pesa</span>
          </motion.div>

          {/* Snapping plug junction */}
          <motion.div
            initial={reducedMotion ? { scale: 1, opacity: 1 } : { scale: 0.4, opacity: 0 }}
            whileInView={{ scale: 1, opacity: 1 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.32, delay: reducedMotion ? 0 : 0.56, ease: SPRING_EASE }}
            className="w-8 h-8 rounded-full bg-[#15803d] text-white flex items-center justify-center shadow-xs shrink-0"
          >
            <Check className="w-4 h-4 stroke-[2.6]" />
          </motion.div>

          <motion.div
            initial={reducedMotion ? { x: 0, opacity: 1 } : { x: 24, opacity: 0.4 }}
            whileInView={{ x: 0, opacity: 1 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.45, delay: reducedMotion ? 0 : 0.15, ease: SPRING_EASE }}
            className="flex items-center gap-1.5 rounded-xl border border-dashed border-[#cbd5e1] bg-white px-3 py-1.5 shadow-xs"
          >
            <div className="text-left leading-tight">
              <span className="block text-xs font-extrabold text-[#090d16] whitespace-nowrap">
                Digitax
              </span>
              <span className="block text-[9px] font-semibold text-[#64748b] whitespace-nowrap">
                Optional
              </span>
            </div>
            <span className="w-2.5 h-2.5 rounded-sm bg-[#94a3b8]" />
          </motion.div>
        </div>

        {/* Real UI Snippet: Till / Paybill Input Box */}
        <motion.div
          initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.35, delay: reducedMotion ? 0 : 0.68, ease: SPRING_EASE }}
          className="rounded-xl border border-[#cbd5e1] bg-white p-3 shadow-xs"
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-bold text-[#64748b]">Till / Paybill Number</span>
            <span className="text-[11px] font-bold text-[#15803d]">Connected</span>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2">
            <span className="text-sm font-extrabold tracking-wide text-[#090d16] tabular-nums">
              522533
            </span>
            <span className="w-5 h-5 rounded-full bg-[#f0fdf4] border border-[#bbf7d0] flex items-center justify-center">
              <Check className="w-3 h-3 text-[#15803d]" />
            </span>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

/** Step 3: Same cartoon character scanning an item + crisp receipt printing with "eTIMS ✓" */
export const Step3SellPrintReceiptVisual: React.FC = () => {
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <div className={stageFrameClass} aria-hidden="true">
      <div className="w-full flex items-end justify-between gap-2 sm:gap-4 max-w-[420px]">
        {/* Cashier + Counter Box with scan beam */}
        <div className="flex items-end gap-1.5 shrink-0">
          <CartoonShopkeeper pose="scanner" />
          <div className="relative pb-1">
            {/* Subtle red/green laser beam */}
            <motion.div
              initial={reducedMotion ? { opacity: 0.85 } : { opacity: 0, scaleX: 0.5 }}
              whileInView={{ opacity: 0.85, scaleX: 1 }}
              viewport={{ once: true, amount: 0.35 }}
              transition={{ duration: 0.3, delay: reducedMotion ? 0 : 0.2, ease: SPRING_EASE }}
              className="w-7 h-0.5 bg-[#15803d] mb-2 -ml-3 rounded-full origin-left"
            />
            <div className="w-11 h-11 rounded-lg border-2 border-[#090d16] bg-[#fef3c7] flex flex-col items-center justify-center gap-1">
              <div className="flex items-center gap-[1.5px]">
                {[2, 1, 2, 1, 2, 1].map((w, i) => (
                  <span key={i} style={{ width: w }} className="h-4 bg-[#090d16]" />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Real Receipt UI Snippet Sliding Up */}
        <motion.div
          initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.42, delay: reducedMotion ? 0 : 0.35, ease: SPRING_EASE }}
          className="w-[162px] sm:w-[178px] rounded-xl border border-[#cbd5e1] bg-white p-3 shadow-xs shrink-0"
        >
          <div className="text-[10px] font-extrabold text-[#090d16] pb-1.5 mb-2 border-b border-dashed border-[#cbd5e1] flex items-center justify-between">
            <span>RECEIPT</span>
            <span className="tabular-nums text-[#64748b]">#0142</span>
          </div>
          <div className="space-y-1 text-[10px] text-[#334155] mb-2">
            <div className="flex justify-between">
              <span>Cooking Oil</span>
              <span className="tabular-nums font-semibold">340</span>
            </div>
            <div className="flex justify-between">
              <span>Maize Flour</span>
              <span className="tabular-nums font-semibold">185</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-[#e2e8f0] font-extrabold text-[#090d16] text-[11px]">
              <span>Total</span>
              <span className="tabular-nums">Ksh 525</span>
            </div>
          </div>

          <motion.div
            initial={reducedMotion ? { scale: 1, opacity: 1 } : { scale: 0.8, opacity: 0 }}
            whileInView={{ scale: 1, opacity: 1 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.28, delay: reducedMotion ? 0 : 0.72, ease: SPRING_EASE }}
            className="rounded-lg bg-[#f0fdf4] border border-[#15803d]/40 px-2 py-1 text-center text-[10px] font-extrabold text-[#15803d]"
          >
            PAID ✓ · eTIMS Optional
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
};

/** Step 4: Calm arrow/loop from Shop to Digitax/eTIMS badge + "Synced ✓" */
export const Step4SyncAutomaticallyVisual: React.FC = () => {
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <div className={stageFrameClass} aria-hidden="true">
      <div className="w-full max-w-[370px] flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Shop Counter Node */}
        <motion.div
          initial={reducedMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: -10 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.34, delay: reducedMotion ? 0 : 0.12, ease: SPRING_EASE }}
          className="flex-1 rounded-xl border border-[#cbd5e1] bg-white p-3 text-center shadow-xs"
        >
          <p className="text-xs font-extrabold text-[#090d16]">Your Shop</p>
          <p className="text-[11px] text-[#64748b] mt-0.5">Sales &amp; Stock</p>
        </motion.div>

        {/* Center Calm Curved Flow Arrow + Gentle Refresh Icon */}
        <div className="flex flex-col items-center gap-1 shrink-0 px-1">
          <motion.div
            initial={reducedMotion ? { opacity: 1, rotate: 0 } : { opacity: 0, rotate: -90 }}
            whileInView={{ opacity: 1, rotate: 0 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.55, delay: reducedMotion ? 0 : 0.35, ease: SPRING_EASE }}
            className="w-8 h-8 rounded-full bg-[#f0fdf4] border border-[#bbf7d0] flex items-center justify-center"
          >
            <RefreshCw className="w-4 h-4 text-[#15803d]" />
          </motion.div>
          <svg
            viewBox="0 0 56 14"
            fill="none"
            className="w-12 h-3 text-[#15803d]"
            aria-hidden="true"
          >
            <path
              d="M2 7H48M48 7L43 2M48 7L43 12"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        {/* Right: Cloud Backup + Optional Digitax / eTIMS Badge */}
        <motion.div
          initial={reducedMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: 10 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.34, delay: reducedMotion ? 0 : 0.45, ease: SPRING_EASE }}
          className="flex-1 rounded-xl border border-[#15803d]/35 bg-white p-3 text-center shadow-xs"
        >
          <div className="inline-flex items-center justify-center gap-1 text-xs font-extrabold text-[#090d16]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#15803d] shrink-0" />
            <span>Shop Cloud</span>
          </div>
          <p className="text-[10px] font-semibold text-[#64748b] mt-0.5">eTIMS ready anytime</p>
          <motion.div
            initial={reducedMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.85 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.28, delay: reducedMotion ? 0 : 0.72, ease: SPRING_EASE }}
            className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-[#f0fdf4] border border-[#bbf7d0] px-2 py-0.5 text-[11px] font-bold text-[#15803d]"
          >
            <span>Synced</span>
            <Check className="w-3 h-3" />
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
};
