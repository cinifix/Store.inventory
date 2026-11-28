import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardList, Search } from 'lucide-react';
import { formatManilaTimestamp } from '../../shared/manilaTime';
import type { ActivityLogRecord } from '../../shared/types';
import { TableSkeleton } from '../components/ui/Skeleton';
import { StatusIndicator } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';

interface LogsResponse {
  logs: ActivityLogRecord[];
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
  facets: {
    users: string[];
    modules: string[];
    actions: string[];
  };
}

export function ActivityLogsPage() {
  const { subscribeSync } = useAuth();
  const { showToast } = useToast();

  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [facets, setFacets] = useState<LogsResponse['facets']>({
    users: [],
    modules: [],
    actions: [],
  });
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    totalCount: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const loadLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (userFilter) params.set('user', userFilter);
      if (moduleFilter) params.set('module', moduleFilter);
      if (actionFilter) params.set('action', actionFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      params.set('page', String(page));
      params.set('pageSize', '20');

      const res = await apiRequest<LogsResponse>(
        `/api/activity-logs?${params.toString()}`
      );
      setLogs(res.logs);
      setFacets(res.facets);
      setPagination(res.pagination);
    } catch (err) {
      showToast(
        'Failed to load activity logs',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [
    search,
    userFilter,
    moduleFilter,
    actionFilter,
    statusFilter,
    dateFrom,
    dateTo,
    page,
    showToast,
  ]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    return subscribeSync((topics) => {
      if (topics.includes('logs')) void loadLogs();
    });
  }, [loadLogs, subscribeSync]);

  const resetFilters = () => {
    setSearch('');
    setUserFilter('');
    setModuleFilter('');
    setActionFilter('');
    setStatusFilter('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-[#8E8E8E]">
          Append-only audit trail · Timestamps displayed in Philippine Standard Time (Asia/Manila)
        </p>
        <span className="text-xs font-mono tabular-nums text-[#8E8E8E]">
          {pagination.totalCount} total events
        </span>
      </div>

      {/* Filters */}
      <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8E8E8E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search ID, description, IP..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8F9FC] border border-[#E8E8E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#3A1F2B]"
            />
          </div>

          <select
            aria-label="Filter by user"
            value={userFilter}
            onChange={(e) => {
              setUserFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
          >
            <option value="">All Users</option>
            {facets.users.map((u) => (
              <option key={u} value={u}>
                @{u}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by module"
            value={moduleFilter}
            onChange={(e) => {
              setModuleFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
          >
            <option value="">All Modules</option>
            {facets.modules.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
          >
            <option value="">All Actions</option>
            {facets.actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
            >
              <option value="">All Statuses</option>
              <option value="SUCCESS">Success Only</option>
              <option value="FAILURE">Failure Only</option>
            </select>

            <label className="flex items-center gap-1.5 text-[#8E8E8E]">
              <span>From</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 bg-white border border-[#E8E8E8] rounded-lg font-mono text-[#171717]"
              />
            </label>

            <label className="flex items-center gap-1.5 text-[#8E8E8E]">
              <span>To</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 bg-white border border-[#E8E8E8] rounded-lg font-mono text-[#171717]"
              />
            </label>
          </div>

          {(search ||
            userFilter ||
            moduleFilter ||
            actionFilter ||
            statusFilter ||
            dateFrom ||
            dateTo) && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-[#3A1F2B] hover:underline cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={8} cols={7} />
      ) : logs.length === 0 ? (
        <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center">
          <ClipboardList className="w-8 h-8 text-[#8E8E8E] mx-auto mb-2.5" />
          <h2 className="text-sm font-semibold text-[#171717]">
            No activity logs match your filters
          </h2>
          <p className="text-xs text-[#8E8E8E] mt-1">
            Audit events are recorded automatically on authentication and business operations.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E8E8E8] bg-[#F8F9FC] text-[11px] font-semibold text-[#8E8E8E] uppercase tracking-wider">
                  <th className="py-3 px-4">Activity ID</th>
                  <th className="py-3 px-4">User &amp; Role</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Date &amp; Time (PHT)</th>
                  <th className="py-3 px-4">IP Address</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-xs">
                {logs.map((log) => {
                  const ts = formatManilaTimestamp(log.timestamp);
                  return (
                    <tr
                      key={log.id}
                      className="hover:bg-[#F8F9FC]/70 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-[#8E8E8E] whitespace-nowrap">
                        {log.activityCode}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-medium text-[#171717]">
                          @{log.usernameSnapshot}
                        </p>
                        <p className="text-[11px] text-[#8E8E8E]">
                          {log.roleSnapshot}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] font-medium text-[#3A1F2B] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-3 px-4 text-[#171717] whitespace-nowrap">
                        {log.module}
                      </td>
                      <td className="py-3 px-4 text-[#171717] max-w-md">
                        {log.description}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        <p className="text-[#171717]">{ts.date}</p>
                        <p className="text-[11px] text-[#8E8E8E]">{ts.time}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#8E8E8E] whitespace-nowrap">
                        {log.ipAddress}
                      </td>
                      <td className="py-3 px-4">
                        <StatusIndicator
                          tone={log.status === 'SUCCESS' ? 'success' : 'danger'}
                          label={log.status === 'SUCCESS' ? 'Success' : 'Failure'}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-5 py-3.5 border-t border-[#E8E8E8] bg-[#F8F9FC] flex items-center justify-between text-xs">
            <span className="text-[#8E8E8E] tabular-nums">
              Page <strong className="text-[#171717]">{pagination.page}</strong>{' '}
              of <strong className="text-[#171717]">{pagination.totalPages}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#E8E8E8] rounded-md text-[#171717] hover:bg-[#F8F9FC] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() =>
                  setPage((p) => Math.min(pagination.totalPages, p + 1))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#E8E8E8] rounded-md text-[#171717] hover:bg-[#F8F9FC] disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
