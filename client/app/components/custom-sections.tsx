import { useCallback, useEffect, useRef, useState } from "react";
import { CellValue, getNumericColumns } from "@/components/custom-data";
import { ErrorMessage } from "@/components/page";
import { Card, Panel } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableMessage,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "../contexts/auth-context";
import { ApiError, type CustomSection } from "../lib/dashboard-api";
import { getErrorMessage } from "../lib/hooks";
import { cn } from "../lib/utils";

/**
 * Loads custom sections for a user or organization, supports targeted single-
 * section retries without losing state across tab switches, and ignores stale
 * responses when a newer reload or target change happens.
 */
export function useCustomSections(
  key: string | null,
  load: (sectionId?: string) => Promise<CustomSection[]>
) {
  const { refresh: refreshAuth } = useAuth();
  const [data, setData] = useState<CustomSection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(key !== null);
  const [retryingIds, setRetryingIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const epochRef = useRef(0);
  const isReloadingRef = useRef(false);
  const retryingRef = useRef(new Set<string>());
  const latestLoad = useRef(load);
  latestLoad.current = load;

  const reload = useCallback(async () => {
    const epoch = ++epochRef.current;
    retryingRef.current.clear();
    setRetryingIds(new Set());
    if (key === null) {
      isReloadingRef.current = false;
      setData(null);
      setError(null);
      setIsLoading(false);
      return;
    }
    isReloadingRef.current = true;
    setIsLoading(true);
    try {
      const sections = await latestLoad.current();
      if (epoch !== epochRef.current) return;
      setData(sections);
      setError(null);
    } catch (err) {
      if (epoch !== epochRef.current) return;
      setError(getErrorMessage(err));
      if (err instanceof ApiError && err.status === 401) void refreshAuth();
    }
    if (epoch === epochRef.current) {
      isReloadingRef.current = false;
      setIsLoading(false);
    }
  }, [key, refreshAuth]);

  useEffect(() => {
    setData(null);
    setError(null);
    void reload();
    return () => {
      epochRef.current++;
      isReloadingRef.current = false;
      retryingRef.current.clear();
    };
  }, [key, reload]);

  const retrySection = useCallback(
    async (section: CustomSection) => {
      if (
        key === null ||
        isReloadingRef.current ||
        retryingRef.current.has(section.id)
      ) {
        return;
      }
      const epoch = epochRef.current;
      retryingRef.current.add(section.id);
      setRetryingIds(new Set(retryingRef.current));
      try {
        const updated = await latestLoad.current(section.id);
        if (epoch !== epochRef.current) return;
        const next = updated.find((item) => item.id === section.id);
        setData((current) => {
          if (!current) return current;
          if (!next) return current.filter((item) => item.id !== section.id);
          return current.map((item) => (item.id === section.id ? next : item));
        });
      } catch (err) {
        if (epoch !== epochRef.current) return;
        if (err instanceof ApiError && err.status === 401) void refreshAuth();
        const message = getErrorMessage(err);
        setData((current) =>
          current
            ? current.map((item) =>
                item.id === section.id
                  ? {
                      id: section.id,
                      label: section.label,
                      description: section.description,
                      error: message,
                    }
                  : item
              )
            : current
        );
      } finally {
        if (epoch === epochRef.current) {
          retryingRef.current.delete(section.id);
          setRetryingIds(new Set(retryingRef.current));
        }
      }
    },
    [key, refreshAuth]
  );

  return { data, error, isLoading, retryingIds, reload, retrySection };
}

export function CustomSections({
  sections,
  isLoading,
  error,
  retryingIds,
  onRetryAll,
  onRetrySection,
}: {
  sections: CustomSection[] | null;
  isLoading: boolean;
  error: string | null;
  retryingIds: ReadonlySet<string>;
  onRetryAll: () => void;
  onRetrySection: (section: CustomSection) => Promise<void>;
}) {
  if (isLoading && !sections && !error) {
    return (
      <Card>
        <p
          role="status"
          className="text-muted-foreground px-4 py-3 text-[13px]"
        >
          Loading sections…
        </p>
      </Card>
    );
  }
  if (!sections || sections.length === 0) {
    return error ? (
      <ErrorMessage onRetry={onRetryAll}>{error}</ErrorMessage>
    ) : null;
  }

  return (
    <>
      {error && <ErrorMessage onRetry={onRetryAll}>{error}</ErrorMessage>}
      {sections.map((section) => (
        <CustomSectionPanel
          key={section.id}
          section={section}
          isBusy={isLoading || retryingIds.has(section.id)}
          onRetry={() => void onRetrySection(section)}
        />
      ))}
    </>
  );
}

function CustomSectionPanel({
  section,
  isBusy,
  onRetry,
}: {
  section: CustomSection;
  isBusy: boolean;
  onRetry: () => void;
}) {
  if ("error" in section) {
    return (
      <Panel title={section.label}>
        {section.description && (
          <p className="text-muted-foreground border-b px-4 py-2.5 text-[13px] break-words">
            {section.description}
          </p>
        )}
        <div
          aria-busy={isBusy}
          className={cn("p-4", isBusy && "opacity-60")}
        >
          <ErrorMessage onRetry={onRetry}>{section.error}</ErrorMessage>
        </div>
      </Panel>
    );
  }

  const hasFields = section.fields.length > 0;
  const hasColumns = section.columns.length > 0;
  const numericColumns = hasColumns
    ? getNumericColumns(section.columns, section.rows)
    : new Set<string>();

  return (
    <Panel title={section.label}>
      {section.description && (
        <p className="text-muted-foreground border-b px-4 py-2.5 text-[13px] break-words">
          {section.description}
        </p>
      )}
      <div aria-busy={isBusy} className={cn(isBusy && "opacity-60")}>
        {hasFields && (
          <div className={cn("overflow-hidden", hasColumns && "border-b")}>
            <dl
              className={cn(
                "bg-card -mr-px -mb-px grid",
                section.fields.length === 1
                  ? "grid-cols-1"
                  : section.fields.length === 2
                    ? "sm:grid-cols-2"
                    : "sm:grid-cols-2 lg:grid-cols-3"
              )}
            >
              {section.fields.map((field, index) => {
                const isEmpty = field.value === null || field.value === "";
                return (
                  <div
                    key={`${field.label}:${index}`}
                    className="min-w-0 border-r border-b px-4 py-3"
                  >
                    <dt className="text-muted-foreground text-[13px] break-words">
                      {field.label}
                    </dt>
                    <dd
                      className={cn(
                        "mt-0.5 break-words",
                        typeof field.value === "number" && "tabular-nums"
                      )}
                    >
                      {isEmpty ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <CellValue cell={field.value} />
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        )}
        {hasColumns && (
          <Table>
            <TableHeader>
              <TableRow>
                {section.columns.map((column) => (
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
              {section.rows.map((row, rowIndex) => (
                <TableRow key={rowIndex}>
                  {section.columns.map((column) => {
                    const cell = Object.hasOwn(row, column.key)
                      ? row[column.key]
                      : null;
                    return (
                      <TableCell
                        key={column.key}
                        className={cn(
                          typeof cell === "number" && "text-right tabular-nums"
                        )}
                      >
                        <CellValue cell={cell} />
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
              {section.rows.length === 0 && (
                <TableMessage columns={section.columns.length}>
                  {section.empty}
                </TableMessage>
              )}
            </TableBody>
          </Table>
        )}
      </div>
    </Panel>
  );
}
