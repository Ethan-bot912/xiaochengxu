// 晓橙序独立版服务器：Bun + 本地 SQLite，不依赖 Muse 平台。
//
//   bun run start          # 默认 http://localhost:3000
//   PORT=4000 bun run start
//
// 路由：
//   POST /api/actions   {action, args} -> {data} / {error}（沿用构件版的
//                       RPC 结构；request/response 一律过 zod 校验）
//   GET  /blobs/:key    店铺照片（本地 blobs/ 目录）
//   GET  /*             预构建的 client/dist 静态文件，未知路径回落到
//                       index.html（单页应用）
//
// 数据文件（默认都在项目根目录，可用环境变量覆盖）：
//   XCX_DB     SQLite 文件，默认 ./app.db
//   XCX_BLOBS  照片目录，默认 ./blobs

import { extname, join, resolve } from "node:path";
import { Actions } from "./actions";
import { createBlobStore } from "./blobs";
import { openDb } from "./db";
import type { Ctx } from "./defineAction";

const ROOT = resolve(import.meta.dir, "..", "..");
const DB_PATH = process.env.XCX_DB ?? join(ROOT, "app.db");
const BLOBS_DIR = process.env.XCX_BLOBS ?? join(ROOT, "blobs");
const DIST_DIR = join(ROOT, "client", "dist");
const PORT = Number(process.env.PORT ?? 3000);

const { db } = openDb(DB_PATH, join(ROOT, "drizzle"));
const blobs = createBlobStore(BLOBS_DIR);

const ctx: Ctx = {
  db: () => db as never,
  blobs,
  // The browser client invalidates its own TanStack Query cache after
  // every mutation; the platform's server-side broadcast has no local
  // equivalent and is not needed for a single-user local server.
  invalidateQueries: () => {},
};

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function handleAction(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }
  const actionName =
    body !== null && typeof body === "object" && "action" in body
      ? (body as { action?: unknown }).action
      : undefined;
  if (typeof actionName !== "string") {
    return json({ error: "missing action name" }, 400);
  }
  const def = (Actions as Record<string, { request: any; response: any; handler: any }>)[actionName];
  if (!def) {
    return json({ error: `unknown action: ${actionName}` }, 404);
  }
  const rawArgs =
    body !== null && typeof body === "object" && "args" in body
      ? (body as { args?: unknown }).args ?? {}
      : {};
  let args: unknown;
  try {
    args = def.request.parse(rawArgs);
  } catch (e) {
    return json({ error: `invalid args for ${actionName}: ${(e as Error).message}` }, 400);
  }
  try {
    const data = await def.handler(ctx, args);
    return json({ data: def.response.parse(data) });
  } catch (e) {
    console.error(`action ${actionName} failed:`, e);
    return json({ error: (e as Error)?.message ?? String(e) }, 500);
  }
}

Bun.serve({
  port: PORT,
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname);

    if (path === "/api/actions") {
      if (req.method !== "POST") {
        return json({ error: "method not allowed" }, 405);
      }
      return handleAction(req);
    }

    if (path.startsWith("/blobs/") && req.method === "GET") {
      const key = decodeURIComponent(path.slice("/blobs/".length));
      if (!key || key.includes("/")) {
        return new Response("not found", { status: 404 });
      }
      const blob = await blobs.read(key);
      if (!blob) {
        return new Response("not found", { status: 404 });
      }
      return new Response(blob.bytes, {
        headers: {
          "content-type": blob.contentType,
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }

    // Static files from the prebuilt client bundle.
    const rel = path.replace(/^\/+/, "");
    let filePath = join(DIST_DIR, rel);
    if (!filePath.startsWith(DIST_DIR)) {
      return new Response("not found", { status: 404 });
    }
    if (path === "/" || path === "") {
      filePath = join(DIST_DIR, "index.html");
    }
    const file = Bun.file(filePath);
    if (await file.exists()) {
      return new Response(file, {
        headers: {
          "content-type":
            MIME[extname(filePath)] ?? "application/octet-stream",
        },
      });
    }
    // Single-page-app fallback: unknown non-asset paths serve the app shell.
    if (!path.startsWith("/assets/")) {
      const index = Bun.file(join(DIST_DIR, "index.html"));
      if (await index.exists()) {
        return new Response(index, {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
    }
    return new Response("not found", { status: 404 });
  },
});

console.log(`晓橙序独立版 running at http://localhost:${PORT}`);
console.log(`  database: ${DB_PATH}`);
