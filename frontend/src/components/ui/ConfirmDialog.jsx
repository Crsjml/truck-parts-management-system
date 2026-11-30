import React from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { Drawer } from './Drawer';

// tone 'destructive' (data is lost) gets the Alarm solid; anything else is a normal primary action.
const emptyConfirmDialog = () => ({ isOpen: false, title: '', message: '', confirmText: '', tone: 'neutral', onConfirm: null });

export function ConfirmDialog({ isOpen, onClose, onConfirm, title, message, confirmText, tone = 'neutral' }) {
  const isDestructive = tone === 'destructive';
  return (
    <Drawer 
      isOpen={isOpen} 
      onClose={onClose}
      labelledBy="confirm-title"
      describedBy="confirm-desc"
      wrapperClassName="flex items-center justify-center p-4 z-[140]"
      wrapperStyle={{ zIndex: 140 }}
      overlayClassName="bg-black/60"
      panelClassName="bg-card border border-border rounded-xl w-full max-w-sm overflow-hidden flex flex-col"
      panelVariants={{
        initial: { opacity: 0, scale: 0.95, y: 10 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 0.95, y: 10 },
        transition: { duration: 0.2, ease: "easeOut" }
      }}
    >
      <div className="p-6">
        <h2 id="confirm-title" className="text-lg font-bold mb-2 flex items-center gap-2">
          <WarningCircle weight="duotone" aria-hidden="true" className={`w-5 h-5 ${isDestructive ? 'text-alarm-text' : 'text-accent'}`} />
          {title}
        </h2>
        <p id="confirm-desc" className="text-sm text-muted-foreground mb-6 leading-relaxed">
          {message}
        </p>
        <div className="flex items-center justify-end gap-3">
          <button 
            type="button" 
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-bold bg-secondary hover:bg-secondary/80 text-foreground transition-colors"
          >
            Cancel
          </button>
          <button 
            type="button" 
            onClick={() => {
              onClose();
              if (onConfirm) onConfirm();
            }}
            className={`px-4 py-2 rounded-xl text-sm font-bold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${isDestructive ? 'bg-alarm-solid hover:bg-alarm-solid/90' : 'bg-primary hover:bg-primary/90'}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </Drawer>
  );
}

export { emptyConfirmDialog };
