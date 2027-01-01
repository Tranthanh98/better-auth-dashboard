import type { AuthContext } from "better-auth";

/** Creates a row. Returns false if a parallel request was faster. */
export async function createUnless<T extends Record<string, any>>(
  context: AuthContext,
  model: string,
  data: T,
  exists: () => Promise<unknown>
) {
  try {
    await context.adapter.create<T>({ model, data });
    return true;
  } catch (error) {
    // Adapters report duplicates in different ways, so look instead.
    if (await exists()) return false;
    throw error;
  }
}
