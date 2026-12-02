import React from 'react';
import { AnimatePresence, motion, type Transition } from 'framer-motion';

export const SPRING_EASE = [0.16, 1, 0.3, 1] as const;
export const EXIT_EASE = [0.4, 0, 1, 1] as const;

export const SPRING_ENTER_TRANSITION: Transition = {
  duration: 0.18,
  ease: SPRING_EASE,
};

export const DROPDOWN_ENTER_TRANSITION: Transition = {
  duration: 0.16,
  ease: SPRING_EASE,
};

export const QUICK_EXIT_TRANSITION: Transition = {
  duration: 0.135,
  ease: EXIT_EASE,
};

export const FLIP_LAYOUT_TRANSITION: Transition = {
  duration: 0.18,
  ease: SPRING_EASE,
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
  children: React.ReactNode;
}

/**
 * Paired spring-physics modal shell with layered frosted backdrop blur and opacity scaling.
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
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
            className={`soko-overlay-backdrop no-print fixed inset-0 ${backdropClassName}`}
          />
          <motion.div
            key="soko-modal-panel"
            id={panelId}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, scale: 0.97, y: 4, transition: QUICK_EXIT_TRANSITION }}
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
  const enterX = side === 'right' ? 36 : -36;
  const exitX = side === 'right' ? 24 : -24;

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
            animate={{ opacity: 1, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
            className={`soko-overlay-backdrop no-print fixed inset-0 ${backdropClassName}`}
          />
          <motion.div
            key="soko-drawer-panel"
            initial={{ opacity: 0.85, x: enterX }}
            animate={{ opacity: 1, x: 0, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, x: exitX, transition: QUICK_EXIT_TRANSITION }}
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
            initial={{ opacity: 0, scale: 0.95, y: -6 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: DROPDOWN_ENTER_TRANSITION,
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
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1, transition: SPRING_ENTER_TRANSITION }}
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
      animate={{ opacity: 1, transition: { duration: 0.16, ease: SPRING_EASE } }}
      exit={{ opacity: 0, transition: { duration: 0.12, ease: EXIT_EASE } }}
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
