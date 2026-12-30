import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/auth-context";
import { ApiError } from "./dashboard-api";

export function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong";
}

/**
 * Loads data and reloads it when `key` changes. The previous data stays visible
 * while loading, and responses that arrive out of order are ignored.
 */
export function useQuery<T>(key: string, load: () => Promise<T>) {
  const { refresh } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const latestRequest = useRef(0);
  const latestLoad = useRef(load);
  latestLoad.current = load;

  const reload = useCallback(async () => {
    const request = ++latestRequest.current;
    setIsLoading(true);
    try {
      const result = await latestLoad.current();
      if (request !== latestRequest.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (request !== latestRequest.current) return;
      setError(getErrorMessage(err));
      // The session ended: let the auth context show the login page.
      if (err instanceof ApiError && err.status === 401) void refresh();
    }
    setIsLoading(false);
  }, [refresh]);

  useEffect(() => {
    void reload();
    return () => {
      latestRequest.current++;
    };
  }, [key, reload]);

  return { data, error, isLoading, reload };
}

export function useDebounced<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Search, sort and page state shared by the lists. */
export function useListState<Field extends string>(initialSort: Field) {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState(initialSort);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  return {
    search,
    sortBy,
    sortDirection,
    page,
    setPage,
    setSearch: (value: string) => {
      setSearch(value);
      setPage(1);
    },
    toggleSort: (field: Field) => {
      setSortDirection(
        field === sortBy && sortDirection === "asc" ? "desc" : "asc"
      );
      setSortBy(field);
      setPage(1);
    },
  };
}
