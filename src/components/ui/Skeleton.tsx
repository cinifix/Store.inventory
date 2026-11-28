import React from 'react';

export function KpiGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white border border-[#E8E8E8] rounded-xl p-5 animate-pulse"
        >
          <div className="h-3.5 w-28 bg-[#E8E8E8] rounded mb-3" />
          <div className="h-7 w-36 bg-[#DFEDFF]/60 rounded mb-2" />
          <div className="h-3 w-24 bg-[#F1F5F9] rounded" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({
  rows = 6,
  cols = 6,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden">
      <div className="divide-y divide-[#E8E8E8]">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="grid gap-4 px-5 py-3.5 animate-pulse"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <div key={cIdx} className="h-4 bg-[#F1F5F9] rounded" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
