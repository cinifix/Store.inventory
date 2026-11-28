import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MinusCircle,
  XCircle,
} from 'lucide-react';

type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export function StatusIndicator({
  tone,
  label,
}: {
  tone: StatusTone;
  label: string;
}) {
  const styles: Record<StatusTone, string> = {
    success: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    warning: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    danger: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    neutral: 'bg-[#F8F9FC] text-[#52525B] border-[#E8E8E8]',
    info: 'bg-[#DFEDFF] text-[#3A1F2B] border-[#C4DAFA]',
  };

  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'danger'
          ? XCircle
          : tone === 'info'
            ? Clock
            : MinusCircle;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 ${styles[tone]}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
