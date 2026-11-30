import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Eye,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { formatManilaTimestamp } from '../../shared/manilaTime';
import type { ArchiveRecord, ArchiveRecordType } from '../../shared/types';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeleton';
import { StatusIndicator } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';

const TYPE_LABELS: Record<ArchiveRecordType, string> = {
  PRODUCT: 'Archived Product',
  SALE: 'Archived Sales Record',
  EXPENSE: 'Archived Expense',
  INVESTMENT: 'Archived Investment',
  USER: 'Archived Admin Account',
};

export function ArchivePage() {
  const { subscribeSync } = useAuth();
  const { showToast } = useToast();

  const [archives, setArchives] = useState<ArchiveRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [moduleFilter, setModuleFilter] = useState<string>('');
  const [deletedByFilter, setDeletedByFilter] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string>('');

  const [viewingArchive, setViewingArchive] = useState<ArchiveRecord | null>(
    null
  );
  const [restoringArchive, setRestoringArchive] =
    useState<ArchiveRecord | null>(null);
  const [deletingArchive, setDeletingArchive] = useState<ArchiveRecord | null>(
    null
  );

  const loadArchives = useCallback(async () => {
    try {
      const res = await apiRequest<{ archives: ArchiveRecord[] }>(
        '/api/archives'
      );
      setArchives(res.archives);
    } catch (err) {
      showToast(
        'Failed to load archives',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadArchives();
    return subscribeSync((topics) => {
      if (topics.includes('archives')) void loadArchives();
    });
  }, [loadArchives, subscribeSync]);

  const facets = useMemo(() => {
    const modules = Array.from(
      new Set(archives.map((a) => a.originalModule))
    ).sort();
    const actors = Array.from(
      new Set(archives.map((a) => a.deletedByName))
    ).sort();
    return { modules, actors };
  }, [archives]);

  const filteredArchives = useMemo(() => {
    const q = search.trim().toLowerCase();
    return archives.filter((item) => {
      if (typeFilter && item.recordType !== typeFilter) return false;
      if (moduleFilter && item.originalModule !== moduleFilter) return false;
      if (deletedByFilter && item.deletedByName !== deletedByFilter)
        return false;
      if (dateFilter) {
        const { dateKey } = formatManilaTimestamp(item.archivedAt);
        if (dateKey !== dateFilter) return false;
      }
      if (q) {
        const hay = `${item.recordName} ${item.originalModule} ${item.deletedByName} ${item.deletionReason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [archives, search, typeFilter, moduleFilter, deletedByFilter, dateFilter]);

  const handleRestore = async () => {
    if (!restoringArchive) return;
    try {
      await apiRequest(`/api/archives/${restoringArchive.id}/restore`, {
        method: 'POST',
      });
      showToast(
        'Record restored',
        'success',
        `"${restoringArchive.recordName}" returned to ${restoringArchive.originalModule}.`
      );
      await loadArchives();
    } catch (err) {
      showToast(
        'Restore failed',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handlePermanentDelete = async () => {
    if (!deletingArchive) return;
    try {
      await apiRequest(`/api/archives/${deletingArchive.id}/permanent`, {
        method: 'DELETE',
      });
      showToast(
        'Record permanently deleted',
        'info',
        `"${deletingArchive.recordName}" was permanently removed. Activity logs follow the 15-day retention policy.`
      );
      await loadArchives();
    } catch (err) {
      showToast(
        'Permanent delete failed',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-[#8E8E8E]">
          Superadmin Recovery Center · Records are permanently removed after two months
        </p>
        <span className="text-xs font-mono tabular-nums text-[#8E8E8E]">
          {archives.length} archived item{archives.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Filters */}
      <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#8E8E8E] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search archived records..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8F9FC] border border-[#E8E8E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#3A1F2B]"
          />
        </div>

        <select
          aria-label="Filter by record type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
        >
          <option value="">All Record Types</option>
          <option value="PRODUCT">Archived Products</option>
          <option value="SALE">Archived Sales Records</option>
          <option value="EXPENSE">Archived Expenses</option>
          <option value="INVESTMENT">Archived Investments</option>
          <option value="USER">Archived Admin Accounts</option>
        </select>

        <select
          aria-label="Filter by original module"
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
        >
          <option value="">All Original Modules</option>
          {facets.modules.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by deleted by"
          value={deletedByFilter}
          onChange={(e) => setDeletedByFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
        >
          <option value="">Deleted By: Anyone</option>
          {facets.actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="Filter by date deleted"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
          />
          {(search ||
            typeFilter ||
            moduleFilter ||
            deletedByFilter ||
            dateFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('');
                setModuleFilter('');
                setDeletedByFilter('');
                setDateFilter('');
              }}
              className="text-xs font-medium text-[#3A1F2B] hover:underline whitespace-nowrap cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Archive Table */}
      {loading ? (
        <TableSkeleton rows={6} cols={7} />
      ) : filteredArchives.length === 0 ? (
        <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center">
          <Archive className="w-8 h-8 text-[#8E8E8E] mx-auto mb-2.5" />
          <h2 className="text-sm font-semibold text-[#171717]">
            {archives.length === 0
              ? 'Archive is empty'
              : 'No archived records match your filters'}
          </h2>
          <p className="text-xs text-[#8E8E8E] mt-1">
            Archived products, financial records, and Admin accounts can be restored for up to two months before automatic permanent deletion.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E8E8E8] bg-[#F8F9FC] text-[11px] font-semibold text-[#8E8E8E] uppercase tracking-wider">
                  <th className="py-3 px-5">Record Name</th>
                  <th className="py-3 px-4">Record Type</th>
                  <th className="py-3 px-4">Original Module</th>
                  <th className="py-3 px-4">Deleted By</th>
                  <th className="py-3 px-4">Date &amp; Time Deleted</th>
                  <th className="py-3 px-4">Deletion Reason</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-sm">
                {filteredArchives.map((item) => {
                  const ts = formatManilaTimestamp(item.archivedAt);
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#F8F9FC]/70 transition-colors"
                    >
                      <td className="py-3.5 px-5 font-medium text-[#171717]">
                        {item.recordName}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator
                          tone="neutral"
                          label={TYPE_LABELS[item.recordType]}
                        />
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#171717]">
                        {item.originalModule}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#171717]">
                        {item.deletedByName}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums whitespace-nowrap">
                        <p className="text-[#171717]">{ts.date}</p>
                        <p className="text-[11px] text-[#8E8E8E]">{ts.time}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#8E8E8E] max-w-xs truncate">
                        {item.deletionReason}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingArchive(item)}
                            aria-label={`View ${item.recordName}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#171717] hover:bg-[#F8F9FC] cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRestoringArchive(item)}
                            aria-label={`Restore ${item.recordName}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#15803D] hover:bg-[#F0FDF4] cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingArchive(item)}
                            aria-label={`Permanently delete ${item.recordName}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View Archived Record Snapshot Modal */}
      <Modal
        open={Boolean(viewingArchive)}
        onClose={() => setViewingArchive(null)}
        title={viewingArchive?.recordName ?? 'Archived Record'}
        subtitle={
          viewingArchive
            ? `${TYPE_LABELS[viewingArchive.recordType]} · ${
                viewingArchive.originalModule
              }`
            : undefined
        }
      >
        {viewingArchive && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-lg bg-[#F8F9FC] border border-[#E8E8E8] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#8E8E8E]">Deleted By</span>
                <span className="font-medium text-[#171717]">
                  {viewingArchive.deletedByName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8E8E8E]">Archived Timestamp</span>
                <span className="font-mono text-[#171717]">
                  {formatManilaTimestamp(viewingArchive.archivedAt).date}{' '}
                  {formatManilaTimestamp(viewingArchive.archivedAt).time}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#8E8E8E] shrink-0">Deletion Reason</span>
                <span className="text-[#171717] text-right">
                  {viewingArchive.deletionReason}
                </span>
              </div>
            </div>

            <div>
              <p className="font-semibold text-[#171717] mb-2">
                Preserved Original Record Details
              </p>
              <div className="border border-[#E8E8E8] rounded-lg divide-y divide-[#E8E8E8]">
                {Object.entries(viewingArchive.snapshot)
                  .filter(
                    ([k]) =>
                      k !== 'password_hash' &&
                      k !== 'is_archived' &&
                      k !== 'archived_at' &&
                      k !== 'archived_by' &&
                      k !== 'archive_reason'
                  )
                  .map(([key, val]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-4 px-3.5 py-2"
                    >
                      <span className="font-mono text-[#8E8E8E]">{key}</span>
                      <span className="font-mono text-[#171717] text-right break-all">
                        {val === null || val === undefined
                          ? '—'
                          : String(val)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Restore Confirmation */}
      <ConfirmDialog
        open={Boolean(restoringArchive)}
        onClose={() => setRestoringArchive(null)}
        onConfirm={handleRestore}
        title="Restore Archived Record"
        description={`Restore "${restoringArchive?.recordName}" back to ${restoringArchive?.originalModule} with its original details and metadata?`}
        confirmLabel="Restore Record"
      />

      {/* Permanent Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingArchive)}
        onClose={() => setDeletingArchive(null)}
        onConfirm={handlePermanentDelete}
        title="Permanently Delete Record"
        description={`This action cannot be undone. "${deletingArchive?.recordName}" will be permanently purged from the database. Activity Logs are retained for 15 days.`}
        confirmLabel="Permanently Delete"
        variant="danger"
      />
    </div>
  );
}
