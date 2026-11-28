import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => Promise<void> | void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  requireReason = false,
  reasonLabel = 'Reason (optional)',
  reasonPlaceholder = 'Enter a brief note for audit records...',
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setSubmitting(false);
    }
  }, [open]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onConfirm(reason.trim() || undefined);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const confirmBtnClass =
    variant === 'danger'
      ? 'bg-[#B91C1C] hover:bg-[#991B1B] text-white'
      : 'bg-[#3A1F2B] hover:bg-[#2C1720] text-white';

  return (
    <Modal open={open} onClose={onClose} title={title} maxWidthClass="max-w-md">
      <form onSubmit={handleConfirm} className="space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`p-2 rounded-lg shrink-0 ${
              variant === 'danger'
                ? 'bg-[#FEF2F2] text-[#B91C1C]'
                : 'bg-[#DFEDFF] text-[#3A1F2B]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <p className="text-sm text-[#171717] leading-relaxed pt-0.5">
            {description}
          </p>
        </div>

        {requireReason && (
          <div>
            <label
              htmlFor="confirm-reason"
              className="block text-xs font-medium text-[#171717] mb-1.5"
            >
              {reasonLabel}
            </label>
            <input
              id="confirm-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              maxLength={240}
              className="w-full px-3 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8E8E8]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium text-[#171717] bg-white border border-[#E8E8E8] rounded-lg hover:bg-[#F8F9FC] transition-colors whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${confirmBtnClass}`}
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
