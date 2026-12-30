import { ApiError } from "./dashboard-api";

export const MAX_BULK_SELECTION = 100;
const DEFAULT_RETRY_SECONDS = 10;
const MAX_RATE_LIMITS = 3;

export interface SelectedUser {
  id: string;
  email: string;
  name: string | null;
  banned: boolean;
}

export type BulkAction = "ban" | "unban" | "revoke" | "delete";

export interface BulkFailure {
  user: SelectedUser;
  reason: string;
}

export interface BulkProgress {
  completed: number;
  total: number;
  retryWaitSeconds: number | null;
}

export interface BulkResult {
  total: number;
  succeeded: number;
  failures: BulkFailure[];
  unprocessed: SelectedUser[];
  /** Failed and unprocessed users stay selected so trying again is one click. */
  remaining: SelectedUser[];
  stoppedByUser: boolean;
  stopReason: string | null;
  authExpired: boolean;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function runBulkAction(
  targets: SelectedUser[],
  runOne: (userId: string) => Promise<unknown>,
  {
    signal,
    onProgress,
  }: {
    signal: AbortSignal;
    onProgress: (progress: BulkProgress) => void;
  }
): Promise<BulkResult> {
  const total = targets.length;
  let succeeded = 0;
  const failures: BulkFailure[] = [];
  let stopReason: string | null = null;
  let stoppedByUser = false;
  let authExpired = false;
  let consecutiveRateLimits = 0;
  let index = 0;

  onProgress({ completed: 0, total, retryWaitSeconds: null });

  while (index < targets.length) {
    if (signal.aborted) {
      stoppedByUser = true;
      break;
    }
    const user = targets[index];
    try {
      await runOne(user.id);
      consecutiveRateLimits = 0;
      succeeded++;
      index++;
      onProgress({
        completed: succeeded + failures.length,
        total,
        retryWaitSeconds: null,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          consecutiveRateLimits++;
          if (consecutiveRateLimits >= MAX_RATE_LIMITS) {
            stopReason =
              "Stopped after too many rate-limit responses. Try again in a moment.";
            break;
          }
          const seconds = err.retryAfter ?? DEFAULT_RETRY_SECONDS;
          onProgress({
            completed: succeeded + failures.length,
            total,
            retryWaitSeconds: seconds,
          });
          const waited = await wait(seconds * 1000, signal);
          onProgress({
            completed: succeeded + failures.length,
            total,
            retryWaitSeconds: null,
          });
          if (!waited) {
            stoppedByUser = true;
            break;
          }
          continue;
        }
        if (err.status === 401) {
          authExpired = true;
          stopReason = "Your session ended. Sign in again to continue.";
          break;
        }
        consecutiveRateLimits = 0;
        failures.push({ user, reason: err.message });
        index++;
        onProgress({
          completed: succeeded + failures.length,
          total,
          retryWaitSeconds: null,
        });
      } else {
        stopReason = "Connection lost. Check your network and try again.";
        break;
      }
    }
  }

  const unprocessed = targets.slice(index);
  return {
    total,
    succeeded,
    failures,
    unprocessed,
    remaining: [...failures.map((failure) => failure.user), ...unprocessed],
    stoppedByUser,
    stopReason,
    authExpired,
  };
}
