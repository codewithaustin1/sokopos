import React from 'react';
import { AnimatePresence, motion, type Transition } from 'framer-motion';

export const SPRING_EASE = [0.16, 1, 0.3, 1] as const;
export const EXIT_EASE = [0.4, 0, 1, 1] as const;

/**
 * Shared crisp-elastic spring physics calibrated for tactile responsiveness
 * with restrained, confident overshoot and fast settle across the workspace.
 */
export const ELASTIC_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 28,
  mass: 0.72,
  restDelta: 0.001,
};

export const ELASTIC_VIEW_SPRING: Transition = {
  type: 'spring',
  stiffness: 390,
  damping: 30,
  mass: 0.78,
  restDelta: 0.001,
};

export const ELASTIC_SUBTAB_SPRING: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 31,
  mass: 0.65,
  restDelta: 0.001,
};

export const INDICATOR_GLIDE_SPRING: Transition = {
  type: 'spring',
  stiffness: 480,
  damping: 32,
  mass: 0.68,
  restDelta: 0.001,
};

export const SPRING_ENTER_TRANSITION: Transition = {
  type: 'spring',
  stiffness: 440,
  damping: 30,
  mass: 0.74,
};

export const DROPDOWN_ENTER_TRANSITION: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 30,
  mass: 0.62,
};

export const QUICK_EXIT_TRANSITION: Transition = {
  duration: 0.125,
  ease: EXIT_EASE,
};

/** Tactile spring enter for high-focus checkout/payment dialogs (~190ms settle, minimal overshoot). */
export const MODAL_SPRING_ENTER: Transition = {
  type: 'spring',
  stiffness: 450,
  damping: 29,
  mass: 0.75,
};

/** Brisk overdamped spring exit so modals retract cleanly without wobble or lingering click blocks. */
export const MODAL_SPRING_EXIT: Transition = {
  type: 'spring',
  stiffness: 580,
  damping: 46,
  mass: 0.68,
  restDelta: 0.002,
};

export const FLIP_LAYOUT_TRANSITION: Transition = {
  type: 'spring',
  stiffness: 440,
  damping: 32,
  mass: 0.7,
};

interface ViewTransitionStageProps {
  transitionKey: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Non-blocking primary workspace view reveal: subtle vertical rise + micro-scale
 * with crisp elastic settle, keyed by active tab without delaying mount behind slow exits.
 */
export const ViewTransitionStage: React.FC<ViewTransitionStageProps> = ({
  transitionKey,
  className = 'flex-1 flex min-w-0 min-h-0 overflow-hidden',
  children,
}) => {
  return (
    <motion.div
      key={transitionKey}
      initial={{ opacity: 0, y: 10, scale: 0.988 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        opacity: { duration: 0.16, ease: SPRING_EASE },
        y: ELASTIC_VIEW_SPRING,
        scale: ELASTIC_VIEW_SPRING,
      }}
      style={{ willChange: 'transform, opacity', transformOrigin: '50% 0%' }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface SubTabTransitionPanelProps {
  transitionKey: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Lightweight elastic reveal for nested back-office sub-tab panels.
 * Uses tight rise + micro-scale so rapid tab switching stays instant and interruptible.
 */
export const SubTabTransitionPanel: React.FC<SubTabTransitionPanelProps> = ({
  transitionKey,
  className = 'min-w-0',
  children,
}) => {
  return (
    <motion.div
      key={transitionKey}
      initial={{ opacity: 0, y: 6, scale: 0.993 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        opacity: { duration: 0.13, ease: SPRING_EASE },
        y: ELASTIC_SUBTAB_SPRING,
        scale: ELASTIC_SUBTAB_SPRING,
      }}
      style={{ willChange: 'transform, opacity', transformOrigin: '50% 0%' }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface GlidingIndicatorProps {
  layoutId: string;
  className?: string;
  transition?: Transition;
}

/**
 * Shared-element spring indicator for sidebar nav pills, mobile bottom nav bars,
 * and segmented sub-tab controls. Always positioned inside a `relative` button container.
 */
export const GlidingIndicator: React.FC<GlidingIndicatorProps> = ({
  layoutId,
  className = 'absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs',
  transition = INDICATOR_GLIDE_SPRING,
}) => {
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={transition}
      className={`pointer-events-none ${className}`}
    />
  );
};

/** Calibrated underdamped spring for crisp cart counter pops without sluggish wobble. */
export const BADGE_BOUNCE_SPRING: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 16,
  mass: 0.58,
  restDelta: 0.001,
};

interface SpringBounceBadgeProps {
  /** Changing this key triggers a fresh spring scale-and-bounce impulse. */
  bounceKey: string | number;
  /** Starting scale peak on change (use ~1.06–1.09 for large totals, ~1.25–1.35 for compact badges). */
  peakScale?: number;
  /** Optional vertical hop in pixels on change (negative moves upward). */
  hopY?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * Triggers a compositor-only spring scale and subtle bounce whenever a numeric badge
 * or cart total changes. Skips the initial mount animation to keep first paint calm.
 */
export const SpringBounceBadge: React.FC<SpringBounceBadgeProps> = ({
  bounceKey,
  peakScale = 1.28,
  hopY = -2,
  className = 'inline-block',
  children,
}) => {
  const hasMountedRef = React.useRef(false);
  const [pulseCount, setPulseCount] = React.useState(0);
  const prevKeyRef = React.useRef(bounceKey);

  React.useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      prevKeyRef.current = bounceKey;
      return;
    }
    if (prevKeyRef.current !== bounceKey) {
      prevKeyRef.current = bounceKey;
      setPulseCount((c) => c + 1);
    }
  }, [bounceKey]);

  return (
    <motion.span
      key={pulseCount}
      initial={pulseCount > 0 ? { scale: peakScale, y: hopY } : false}
      animate={{ scale: 1, y: 0 }}
      transition={BADGE_BOUNCE_SPRING}
      style={{ transformOrigin: 'center center', willChange: 'transform' }}
      className={className}
    >
      {children}
    </motion.span>
  );
};

interface ModalOverlayProps {
  isOpen: boolean;
  onBackdropClick?: () => void;
  id?: string;
  panelId?: string;
  role?: 'dialog' | 'alertdialog';
  ariaModal?: boolean;
  ariaLabelledBy?: string;
  containerClassName?: string;
  backdropClassName?: string;
  panelClassName?: string;
  backdropInitial?: React.ComponentProps<typeof motion.div>['initial'];
  backdropAnimate?: React.ComponentProps<typeof motion.div>['animate'];
  backdropExit?: React.ComponentProps<typeof motion.div>['exit'];
  panelInitial?: React.ComponentProps<typeof motion.div>['initial'];
  panelAnimate?: React.ComponentProps<typeof motion.div>['animate'];
  panelExit?: React.ComponentProps<typeof motion.div>['exit'];
  children: React.ReactNode;
}

/**
 * Paired spring-physics modal shell with layered frosted backdrop blur and crisp elastic scaling.
 */
export const ModalOverlay: React.FC<ModalOverlayProps> = ({
  isOpen,
  onBackdropClick,
  id,
  panelId,
  role = 'dialog',
  ariaModal = true,
  ariaLabelledBy,
  containerClassName = 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto',
  backdropClassName = 'bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop',
  panelClassName = 'relative z-10 w-full flex items-center justify-center',
  backdropInitial = { opacity: 0 },
  backdropAnimate = { opacity: 1, transition: { duration: 0.16, ease: SPRING_EASE } },
  backdropExit = { opacity: 0, transition: QUICK_EXIT_TRANSITION },
  panelInitial = { opacity: 0, scale: 0.955, y: 10 },
  panelAnimate = {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      opacity: { duration: 0.14, ease: SPRING_EASE },
      scale: MODAL_SPRING_ENTER,
      y: MODAL_SPRING_ENTER,
    },
  },
  panelExit = {
    opacity: 0,
    scale: 0.97,
    y: 4,
    transition: {
      opacity: QUICK_EXIT_TRANSITION,
      scale: MODAL_SPRING_EXIT,
      y: MODAL_SPRING_EXIT,
    },
  },
  children,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <div
          id={id}
          role={role}
          aria-modal={ariaModal}
          aria-labelledby={ariaLabelledBy}
          className={containerClassName}
        >
          <motion.div
            key="soko-modal-backdrop"
            aria-hidden="true"
            onClick={onBackdropClick}
            initial={backdropInitial}
            animate={backdropAnimate}
            exit={backdropExit}
            className={`soko-overlay-backdrop no-print fixed inset-0 ${backdropClassName}`}
          />
          <motion.div
            key="soko-modal-panel"
            id={panelId}
            initial={panelInitial}
            animate={panelAnimate}
            exit={panelExit}
            className={`soko-print-static ${panelClassName}`}
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

interface DrawerOverlayProps {
  isOpen: boolean;
  onBackdropClick?: () => void;
  side?: 'right' | 'left';
  id?: string;
  role?: 'dialog';
  ariaLabelledBy?: string;
  zIndexClass?: string;
  backdropClassName?: string;
  panelClassName?: string;
  children: React.ReactNode;
}

/**
 * Paired spring slide-over drawer with layered frosted backdrop scrim.
 */
export const DrawerOverlay: React.FC<DrawerOverlayProps> = ({
  isOpen,
  onBackdropClick,
  side = 'right',
  id,
  role = 'dialog',
  ariaLabelledBy,
  zIndexClass = 'z-50',
  backdropClassName = 'bg-slate-950/50 dark:bg-slate-950/75 soko-frosted-backdrop',
  panelClassName = 'relative z-10 h-full w-full max-w-[460px]',
  children,
}) => {
  const enterX = side === 'right' ? 40 : -40;
  const exitX = side === 'right' ? 28 : -28;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          id={id}
          role={role}
          aria-modal="true"
          aria-labelledby={ariaLabelledBy}
          className={`fixed inset-0 ${zIndexClass} flex ${
            side === 'right' ? 'justify-end' : 'justify-start'
          }`}
        >
          <motion.div
            key="soko-drawer-backdrop"
            aria-hidden="true"
            onClick={onBackdropClick}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.16, ease: SPRING_EASE } }}
            exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
            className={`soko-overlay-backdrop no-print fixed inset-0 ${backdropClassName}`}
          />
          <motion.div
            key="soko-drawer-panel"
            initial={{ opacity: 0.85, x: enterX }}
            animate={{
              opacity: 1,
              x: 0,
              transition: {
                opacity: { duration: 0.14, ease: SPRING_EASE },
                x: ELASTIC_SPRING,
              },
            }}
            exit={{
              opacity: 0,
              x: exitX,
              transition: {
                opacity: QUICK_EXIT_TRANSITION,
                x: MODAL_SPRING_EXIT,
              },
            }}
            className={panelClassName}
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

interface DropdownSurfaceProps {
  isOpen: boolean;
  onClose?: () => void;
  showBackdrop?: boolean;
  id?: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Paired spring-eased dropdown/popover surface with optional click-outside scrim.
 */
export const DropdownSurface: React.FC<DropdownSurfaceProps> = ({
  isOpen,
  onClose,
  showBackdrop = false,
  id,
  className = '',
  style,
  children,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {showBackdrop && onClose && (
            <div
              key="soko-dropdown-scrim"
              className="fixed inset-0 z-40"
              onClick={onClose}
            />
          )}
          <motion.div
            key="soko-dropdown-surface"
            id={id}
            style={style}
            initial={{ opacity: 0, scale: 0.94, y: -6 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: {
                opacity: { duration: 0.12, ease: SPRING_EASE },
                scale: DROPDOWN_ENTER_TRANSITION,
                y: DROPDOWN_ENTER_TRANSITION,
              },
            }}
            exit={{
              opacity: 0,
              scale: 0.96,
              y: -4,
              transition: QUICK_EXIT_TRANSITION,
            }}
            className={className}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};

interface FlipListProps {
  className?: string;
  id?: string;
  children: React.ReactNode;
}

/**
 * Container for grid/card/stack FLIP reordering and smooth filter enter/exit.
 */
export const FlipList: React.FC<FlipListProps> = ({ className = '', id, children }) => {
  return (
    <div id={id} className={className}>
      <AnimatePresence mode="popLayout" initial={false}>
        {children}
      </AnimatePresence>
    </div>
  );
};

interface FlipItemProps {
  className?: string;
  children: React.ReactNode;
}

/**
 * Individual FLIP-animated card or list row inside a FlipList container.
 */
export const FlipItem: React.FC<FlipItemProps> = ({ className = '', children }) => {
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{
        opacity: 1,
        scale: 1,
        transition: {
          opacity: { duration: 0.14, ease: SPRING_EASE },
          scale: ELASTIC_SUBTAB_SPRING,
        },
      }}
      exit={{ opacity: 0, scale: 0.96, transition: QUICK_EXIT_TRANSITION }}
      transition={{ layout: FLIP_LAYOUT_TRANSITION }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface FlipTableBodyProps {
  className?: string;
  children: React.ReactNode;
}

/**
 * FLIP-animated table body that preserves native table column widths while gliding sorted rows.
 */
export const FlipTableBody: React.FC<FlipTableBodyProps> = ({ className = '', children }) => {
  return (
    <tbody className={className}>
      <AnimatePresence initial={false}>{children}</AnimatePresence>
    </tbody>
  );
};

interface FlipTableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  children: React.ReactNode;
}

/**
 * FLIP-animated table row for smooth sorting & filter transitions inside tables.
 */
export const FlipTableRow: React.FC<FlipTableRowProps> = ({
  className = '',
  children,
  onClick,
  id,
  title,
}) => {
  return (
    <motion.tr
      id={id}
      title={title}
      onClick={onClick}
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.15, ease: SPRING_EASE } }}
      exit={{ opacity: 0, transition: { duration: 0.11, ease: EXIT_EASE } }}
      transition={{ layout: FLIP_LAYOUT_TRANSITION }}
      className={className}
    >
      {children}
    </motion.tr>
  );
};

/**
 * Retains lazy modal mounts after first open so paired exit animations complete cleanly.
 */
export function useLazyMount(isOpen: boolean): boolean {
  const [hasMounted, setHasMounted] = React.useState(isOpen);
  React.useEffect(() => {
    if (isOpen) setHasMounted(true);
  }, [isOpen]);
  return hasMounted;
}
