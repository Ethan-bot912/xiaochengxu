// Local replacement for `@hatch/space-sdk`'s server-side `defineAction`.
//
// The original space version imports `defineAction`, `z` and the
// `ActionsModule` type from `@hatch/space-sdk`. That package is a
// `file:` dependency pointing at the Muse build machine, so the space
// cannot be installed anywhere else. This module is a behavior-preserving
// stand-in: `defineAction(spec)` returns the same `{request, response,
// handler}` shape (plus the same brand string, so any tooling that sniffs
// it keeps working), and `z` is just re-exported from `zod`.
//
// The `Ctx` object the handlers receive mirrors what the platform used to
// inject:
//   - `ctx.db()` — a drizzle instance bound to the local SQLite file.
//   - `ctx.blobs` — local file-backed blob store (shop photos).
//   - `ctx.invalidateQueries()` — no-op here: the browser client
//     invalidates its own TanStack Query cache after every mutation, which
//     is what actually refreshes the UI.

import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type * as schema from "./schema";
import type { BlobStore } from "./blobs";

export { z };

export type Db = BunSQLiteDatabase<typeof schema>;

export interface Ctx {
  db: <T extends Record<string, unknown> = typeof schema>() => BunSQLiteDatabase<T>;
  blobs: BlobStore;
  invalidateQueries: () => void;
}

export interface ActionDef<
  Req extends z.ZodTypeAny,
  Res extends z.ZodTypeAny,
> {
  __brand: "@hatch/space-sdk/action/v1";
  request: Req;
  response: Res;
  description?: string;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}

export function defineAction<
  Req extends z.ZodTypeAny,
  Res extends z.ZodTypeAny,
>(spec: {
  request: Req;
  response: Res;
  description?: string;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}): ActionDef<Req, Res> {
  return {
    __brand: "@hatch/space-sdk/action/v1",
    request: spec.request,
    response: spec.response,
    ...(spec.description !== undefined
      ? { description: spec.description }
      : {}),
    handler: spec.handler,
  };
}

export type ActionsModule = Record<string, ActionDef<any, any>>;
