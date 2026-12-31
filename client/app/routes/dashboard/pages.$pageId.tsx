import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { ActionDialog } from "@/components/custom-actions";
import { CellValue, getNumericColumns } from "@/components/custom-data";
import {
  ErrorMessage,
  Loading,
  PageHeader,
  StatusMessage,
} from "@/components/page";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableMessage,
  TableRow,
} from "@/components/ui/table";
import { useAccess } from "../../contexts/auth-context";
import {
  ApiError,
  exportCustomPage,
  fetchCustomPage,
  runCustomPageAction,
  type CustomAction,
  type CustomPageEntry,
} from "../../lib/dashboard-api";
import { downloadCsv } from "../../lib/download";
import { formatNumber } from "../../lib/format";
import { getErrorMessage, useDebounced, useQuery } from "../../lib/hooks";
import { cn } from "../../lib/utils";

function NotFound() {
  return <p className="text-muted-foreground">This page does not exist.</p>;
}

export default function CustomPage() {
  const { pageId } = useParams();
  const { pages } = useAccess();
  const page = pages.find(
    (entry): entry is CustomPageEntry =>
      entry.kind === "page" && entry.id === pageId
  );
  if (!page) return <NotFound />;
  return <CustomPageView key={page.id} page={page} />;
}

function parsePageParam(raw: string | null) {
  if (!raw) return 1;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 ? value : 1;
}

function CustomPageView({ page }: { page: CustomPageEntry }) {
  const [params, setParams] = useSearchParams();
  const urlSearch =
    page.search !== null
      ? (params.get("search") ?? "").trim().slice(0, 200)
      : "";
  const currentPage = parsePageParam(params.get("page"));

  const urlFilters = useMemo(() => {
    const active: Record<string, string | null> = {};
    for (const filter of page.filters) {
      const value = params.get(filter.key);
      active[filter.key] =
        value && filter.options.some((option) => option.value === value)
          ? value
          : null;
    }
    return active;
  }, [page.filters, params]);

  const hasActiveFilters = useMemo(
    () => Object.values(urlFilters).some((value) => value !== null),
    [urlFilters]
  );

  const [searchInput, setSearchInput] = useState(urlSearch);
  const debouncedSearch = useDebounced(searchInput.trim().slice(0, 200));
  const syncedUrlSearch = useRef(urlSearch);
  const handledSearch = useRef(debouncedSearch);

  const [selectedAction, setSelectedAction] = useState<{
    action: CustomAction;
    rowId: string;
    openKey: number;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    if (urlSearch !== syncedUrlSearch.current) {
      syncedUrlSearch.current = urlSearch;
      setSearchInput(urlSearch);
    }
  }, [urlSearch]);

  useEffect(() => {
    // Only typing changes the address. After "Back", the old text must not.
    if (handledSearch.current === debouncedSearch) return;
    handledSearch.current = debouncedSearch;
    if (page.search === null || debouncedSearch === urlSearch) return;
    syncedUrlSearch.current = debouncedSearch;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (debouncedSearch) next.set("search", debouncedSearch);
        else next.delete("search");
        next.delete("page");
        return next;
      },
      { replace: true }
    );
  }, [debouncedSearch, page.search, setParams, urlSearch]);

  const setFilter = useCallback(
    (key: string, value: string) => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        next.delete("page");
        return next;
      });
    },
    [setParams]
  );

  const clearFilters = useCallback(() => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const filter of page.filters) next.delete(filter.key);
      next.delete("page");
      return next;
    });
  }, [page.filters, setParams]);

  const setPage = useCallback(
    (nextPage: number, replace = false) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (nextPage > 1) next.set("page", String(nextPage));
          else next.delete("page");
          return next;
        },
        { replace }
      );
    },
    [setParams]
  );

  const queryKey = JSON.stringify({
    id: page.id,
    search: urlSearch,
    filters: urlFilters,
    page: currentPage,
  });
  const { data, error, isLoading, reload } = useQuery(queryKey, async () => {
    try {
      const result = await fetchCustomPage(page.id, {
        search: urlSearch || undefined,
        filters: urlFilters,
        page: currentPage,
      });
      return { status: "ok" as const, result };
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return { status: "not-found" as const };
      }
      throw err;
    }
  });

  const pageData = data?.status === "ok" ? data.result : null;
  // Data of the previous address stays visible while loading: ignore it here.
  const lastPage =
    pageData && pageData.total !== null && pageData.page === currentPage
      ? Math.max(Math.ceil(pageData.total / pageData.pageSize), 1)
      : null;

  useEffect(() => {
    if (lastPage && currentPage > lastPage) {
      setPage(lastPage, true);
    }
  }, [lastPage, currentPage, setPage]);

  const numericColumns = useMemo(
    () =>
      pageData
        ? getNumericColumns(page.columns, pageData.rows)
        : new Set<string>(),
    [page.columns, pageData]
  );

  const rowActionsById = useMemo(
    () => new Map(page.rowActions.map((action) => [action.id, action])),
    [page.rowActions]
  );

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setExportError(null);
    setStatusMessage(null);
    try {
      const currentSearch =
        page.search !== null ? searchInput.trim().slice(0, 200) : "";
      const result = await exportCustomPage(page.id, {
        search: currentSearch || undefined,
        filters: urlFilters,
      });
      downloadCsv(result.csv, page.id);
      if (result.isTruncated) {
        setStatusMessage(
          `Exported the first ${formatNumber(result.rows)} matching rows (limit reached).`
        );
      }
    } catch (err) {
      setExportError(getErrorMessage(err));
    } finally {
      setIsExporting(false);
    }
  };

  if (data?.status === "not-found") return <NotFound />;

  const hasColumns = page.columns.length > 0;
  const hasRowActions = hasColumns && page.rowActions.length > 0;
  const totalColumns = page.columns.length + (hasRowActions ? 1 : 0);
  const stats = pageData?.stats ?? [];
  const hasToolbar = page.search !== null || page.filters.length > 0;

  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title={page.label}
        detail={page.description ?? undefined}
        actions={
          page.canExport ? (
            <Button
              variant="outline"
              disabled={isExporting}
              onClick={() => void handleExport()}
            >
              {isExporting ? "Exporting…" : "Export CSV"}
            </Button>
          ) : undefined
        }
      />
      {hasToolbar && (
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {page.search !== null && (
            <Input
              type="search"
              aria-label={`Search ${page.label}`}
              placeholder={page.search}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className="min-w-52 flex-1"
            />
          )}
          {page.filters.map((filter) => (
            <Select
              key={filter.key}
              aria-label={filter.label}
              value={urlFilters[filter.key] ?? ""}
              onChange={(event) => setFilter(filter.key, event.target.value)}
              className="w-auto min-w-36"
            >
              <option value="">{filter.label}: All</option>
              {filter.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          ))}
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      )}
      {statusMessage && (
        <StatusMessage onDismiss={() => setStatusMessage(null)}>
          {statusMessage}
        </StatusMessage>
      )}
      {exportError && <ErrorMessage>{exportError}</ErrorMessage>}
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      <div
        aria-busy={isLoading}
        className={cn(
          "grid min-w-0 gap-4",
          isLoading && pageData && "opacity-60"
        )}
      >
        {stats.length > 0 && (
          <Card>
            <dl className="bg-border grid grid-cols-2 gap-px lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none max-lg:[&>:last-child:nth-child(odd)]:col-span-2">
              {stats.map((stat, index) => (
                <div
                  key={`${stat.label}:${index}`}
                  className="bg-card min-w-0 px-4 py-3.5 sm:px-5"
                >
                  <dt className="text-muted-foreground break-words">
                    {stat.label}
                  </dt>
                  <dd className="mt-0.5 text-2xl leading-9 font-medium tracking-tight tabular-nums break-words sm:text-3xl sm:leading-10">
                    {typeof stat.value === "number"
                      ? formatNumber(stat.value)
                      : stat.value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
        {hasColumns ? (
          (pageData || !error) && (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    {page.columns.map((column) => (
                      <TableHead
                        key={column.key}
                        className={cn(
                          numericColumns.has(column.key) && "text-right"
                        )}
                      >
                        {column.label}
                      </TableHead>
                    ))}
                    {hasRowActions && (
                      <TableHead>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageData?.rows.map((row, rowIndex) => {
                    const meta = hasRowActions
                      ? (pageData.rowMeta?.[rowIndex] ?? null)
                      : null;
                    const rowActions = meta
                      ? meta.actions
                          .map((actionId) => rowActionsById.get(actionId))
                          .filter(
                            (action): action is CustomAction =>
                              action !== undefined
                          )
                      : [];
                    return (
                      <TableRow key={meta ? `${meta.id}:${rowIndex}` : rowIndex}>
                        {page.columns.map((column) => {
                          const cell = Object.hasOwn(row, column.key)
                            ? row[column.key]
                            : null;
                          return (
                            <TableCell
                              key={column.key}
                              className={cn(
                                typeof cell === "number" &&
                                  "text-right tabular-nums"
                              )}
                            >
                              <CellValue cell={cell} />
                            </TableCell>
                          );
                        })}
                        {hasRowActions && (
                          <TableCell className="text-right">
                            {meta && rowActions.length > 0 && (
                              <div className="flex items-center justify-end gap-2">
                                {rowActions.map((action) => (
                                  <Button
                                    key={action.id}
                                    variant={
                                      action.isDestructive
                                        ? "destructive"
                                        : "outline"
                                    }
                                    size="sm"
                                    onClick={() =>
                                      setSelectedAction((current) => ({
                                        action,
                                        rowId: meta.id,
                                        openKey: (current?.openKey ?? 0) + 1,
                                      }))
                                    }
                                  >
                                    {action.label}
                                  </Button>
                                ))}
                              </div>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                  {pageData && pageData.rows.length === 0 && (
                    <TableMessage columns={totalColumns}>
                      Nothing found
                    </TableMessage>
                  )}
                  {!pageData && !error && (
                    <TableMessage columns={totalColumns}>Loading…</TableMessage>
                  )}
                </TableBody>
              </Table>
              {pageData && pageData.total !== null && (
                <Pagination
                  page={currentPage}
                  pageSize={pageData.pageSize}
                  total={pageData.total}
                  itemName="row"
                  onPageChange={(nextPage) => setPage(nextPage, false)}
                />
              )}
            </Card>
          )
        ) : !pageData && !error ? (
          <Loading />
        ) : (
          pageData &&
          stats.length === 0 && (
            <Card>
              <p className="text-muted-foreground px-4 py-8 text-center">
                Nothing found
              </p>
            </Card>
          )
        )}
      </div>
      {selectedAction && (
        <ActionDialog
          key={`${selectedAction.rowId}:${selectedAction.action.id}:${selectedAction.openKey}`}
          action={selectedAction.action}
          onClose={(hadFailedRun) => {
            setSelectedAction(null);
            if (hadFailedRun) void reload();
          }}
          onRun={(input, runId) =>
            runCustomPageAction(
              page.id,
              selectedAction.action.id,
              selectedAction.rowId,
              input,
              runId
            )
          }
          onSuccess={async (message) => {
            setSelectedAction(null);
            setExportError(null);
            setStatusMessage(message);
            await reload();
          }}
        />
      )}
    </div>
  );
}
