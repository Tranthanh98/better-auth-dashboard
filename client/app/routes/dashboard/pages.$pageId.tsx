import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ErrorMessage, Loading, PageHeader } from "@/components/page";
import { Pagination } from "@/components/pagination";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  fetchCustomPage,
  type CustomPageCell,
  type CustomPageEntry,
} from "../../lib/dashboard-api";
import { formatDateTime, formatNumber } from "../../lib/format";
import { useDebounced, useQuery } from "../../lib/hooks";
import { cn, isExternalHref } from "../../lib/utils";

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

function CellValue({ cell }: { cell: CustomPageCell }) {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === "string") return <>{cell}</>;
  if (typeof cell === "number") return <>{formatNumber(cell)}</>;
  if (typeof cell === "boolean") return <>{cell ? "Yes" : "No"}</>;
  if (cell.type === "date") return <>{formatDateTime(cell.value)}</>;
  if (cell.type === "user") {
    return (
      <Link
        to={`/users/${encodeURIComponent(cell.userId)}`}
        className="font-medium underline-offset-4 hover:underline"
      >
        {cell.text}
      </Link>
    );
  }
  if (cell.type === "organization") {
    return (
      <Link
        to={`/organizations/${encodeURIComponent(cell.organizationId)}`}
        className="font-medium underline-offset-4 hover:underline"
      >
        {cell.text}
      </Link>
    );
  }
  const isExternal = isExternalHref(cell.href);
  return (
    <a
      href={cell.href}
      {...(isExternal && { target: "_blank", rel: "noopener noreferrer" })}
      className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
    >
      {cell.text}
      {isExternal && (
        <ExternalLink aria-hidden className="size-3.5 opacity-60" />
      )}
    </a>
  );
}

function CustomPageView({ page }: { page: CustomPageEntry }) {
  const [params, setParams] = useSearchParams();
  const urlSearch =
    page.search !== null
      ? (params.get("search") ?? "").trim().slice(0, 200)
      : "";
  const currentPage = parsePageParam(params.get("page"));

  const [searchInput, setSearchInput] = useState(urlSearch);
  const debouncedSearch = useDebounced(searchInput.trim().slice(0, 200));
  const syncedUrlSearch = useRef(urlSearch);
  const handledSearch = useRef(debouncedSearch);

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
    page: currentPage,
  });
  const { data, error, isLoading, reload } = useQuery(queryKey, async () => {
    try {
      const result = await fetchCustomPage(page.id, {
        search: urlSearch || undefined,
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

  const numericColumns = useMemo(() => {
    const result = new Set<string>();
    if (!pageData || pageData.rows.length === 0) return result;
    for (const column of page.columns) {
      let hasNumber = false;
      let allNumbers = true;
      for (const row of pageData.rows) {
        const value = Object.hasOwn(row, column.key) ? row[column.key] : null;
        if (value === null || value === undefined) continue;
        if (typeof value !== "number") {
          allNumbers = false;
          break;
        }
        hasNumber = true;
      }
      if (hasNumber && allNumbers) result.add(column.key);
    }
    return result;
  }, [page.columns, pageData]);

  if (data?.status === "not-found") return <NotFound />;

  const hasColumns = page.columns.length > 0;
  const stats = pageData?.stats ?? [];

  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader title={page.label} detail={page.description ?? undefined} />
      {page.search !== null && (
        <div className="flex min-w-0 flex-wrap gap-3">
          <Input
            type="search"
            aria-label={`Search ${page.label}`}
            placeholder={page.search}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            className="min-w-52 flex-1"
          />
        </div>
      )}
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
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageData?.rows.map((row, rowIndex) => (
                    <TableRow key={rowIndex}>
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
                    </TableRow>
                  ))}
                  {pageData && pageData.rows.length === 0 && (
                    <TableMessage columns={page.columns.length}>
                      Nothing found
                    </TableMessage>
                  )}
                  {!pageData && !error && (
                    <TableMessage columns={page.columns.length}>
                      Loading…
                    </TableMessage>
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
    </div>
  );
}
