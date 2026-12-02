// Local RPC client for the standalone build — replaces
// `createActionClient` from `@hatch/space-sdk/client`.
//
// Same contract the space version used: each action is a method on a
// Proxy that resolves with the response's `data` field and throws
// `RpcError` on failure. The action definitions (zod request / response
// schemas) still live in `server/src/actions.ts` and are imported
// type-only, so the browser bundle never pulls in server runtime —
// exactly like the original `client/src/api.ts` arrangement.
//
// iOS 宿主桥接：生产态（WKWebView 内）优先走
// `window.webkit.messageHandlers.xcx.postMessage({action, args})`
// （`WKScriptMessageHandlerWithReply`，原生侧以 Promise 方式 resolve
// `{data: ...}` 或 reject 一个错误信息字符串）。桌面浏览器开发态没有
// 这个 handler，回落到原 `fetch("/api/actions")` 路径，复用本地
// Bun mock server 调试，不影响生产态协议。
//
// The platform client's extra machinery is intentionally gone: no
// viewer-assertion query param, no auth-refresh postMessage dance, no
// bridged query invalidation, no space-unavailable latch. This is a
// single-user local server; a failed call just throws `RpcError`.

import type { z } from "zod";
import type { PlaceResult } from "./places";

export interface ActionDefLike {
  request: z.ZodTypeAny;
  response: z.ZodTypeAny;
}

export type ActionClient<T extends Record<string, ActionDefLike>> = {
  [K in keyof T]: (
    args: z.infer<T[K]["request"]>,
  ) => Promise<z.infer<T[K]["response"]>>;
};

export type ApiRequest<C, K extends keyof C> = C[K] extends (
  args: infer A,
) => unknown
  ? A
  : never;

export type ApiResponse<C, K extends keyof C> = C[K] extends (
  args: any,
) => Promise<infer R>
  ? R
  : never;

export class RpcError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "RpcError";
    this.status = status;
  }
}

// WKScriptMessageHandlerWithReply 的类型：Swift 侧注册的 handler 名固定
// 为 `xcx`，`postMessage` 返回一个 Promise，resolve 时拿到原生侧回传的
// 任意 JSON（约定为 `{ data: ... }` 或 `{ error: "..." }`），reject 时
// 拿到的是原生侧抛出的错误（字符串或 Error-like 对象）。
interface XcxMessageHandler {
  postMessage(message: { action: string; args: unknown }): Promise<unknown>;
}
function getXcxHandler(): XcxMessageHandler | undefined {
  const w = window as unknown as {
    webkit?: { messageHandlers?: { xcx?: XcxMessageHandler } };
  };
  return w.webkit?.messageHandlers?.xcx;
}

function unwrapBridgeResult(name: string, body: unknown): unknown {
  if (
    body !== null &&
    typeof body === "object" &&
    "error" in body &&
    (body as { error?: unknown }).error
  ) {
    throw new RpcError(
      `action ${name} error: ${String((body as { error: unknown }).error)}`,
      0,
    );
  }
  if (body !== null && typeof body === "object" && "data" in body) {
    return (body as { data: unknown }).data;
  }
  // 容错：原生侧也可能直接 resolve 裸数据而不套 `{data: ...}`。
  return body;
}

type PlaceContext = { city: string; knownCities: string[] };
type SearchRegion = { city: string; lat?: number; lng?: number };
export type LocationContext = { city: string; lat?: number; lng?: number; nearby: PlaceResult[] };
export type PlaceSuggestion = { id: string; title: string; subtitle: string };

async function placeAction<Result>(action: string, args: object, offline: Result): Promise<Result> {
  const bridge = getXcxHandler();
  if (!bridge) return offline;
  const result = await bridge.postMessage({ action, args });
  return unwrapBridgeResult(action, result) as Result;
}

export function getLocationContext(requestPermission: boolean, kind?: "shop" | "dance", knownCities: string[] = []) {
  return placeAction<LocationContext>("getLocationContext", { requestPermission, ...(kind ? { kind } : {}), knownCities }, { city: "", nearby: [] });
}

export function completePlaces(query: string, region: SearchRegion) {
  return placeAction<PlaceSuggestion[]>("completePlaces", { query, ...region }, []);
}

export function resolvePlace(suggestion: PlaceSuggestion, context: SearchRegion & PlaceContext) {
  const { id, title, subtitle } = suggestion;
  return placeAction<PlaceResult | null>("resolvePlace", { completionId: id, title, subtitle, ...context }, null);
}

export type HapticStyle = "selection" | "light" | "medium" | "success" | "warning";

export function playNativeHaptic(style: HapticStyle) {
  const bridge = getXcxHandler();
  if (!bridge) return;
  void bridge.postMessage({ action: "haptic", args: { style } }).catch((error) => {
    console.warn("触感反馈不可用", error);
  });
}

export async function searchNativePlaces(query: string, context: PlaceContext): Promise<PlaceResult[] | null> {
  return placeAction<PlaceResult[] | null>("searchPlaces", { query, ...context }, null);
}

export async function readPlaceClipboard(context: PlaceContext): Promise<{ text: string; place?: PlaceResult }> {
  const bridge = getXcxHandler();
  if (!bridge) return { text: await navigator.clipboard?.readText() ?? "" };
  const result = await bridge.postMessage({ action: "readClipboard", args: context });
  return unwrapBridgeResult("readClipboard", result) as { text: string; place?: PlaceResult };
}

export function createActionClient<T extends Record<string, ActionDefLike>>(
  options: { endpoint?: string } = {},
): ActionClient<T> {
  const endpoint = options.endpoint ?? "/api/actions";
  return new Proxy({} as ActionClient<T>, {
    get(_target, name) {
      // Same guard as the SDK client: symbol keys and the promise-protocol
      // names must not resolve to phantom actions.
      if (typeof name !== "string") return undefined;
      if (name === "then" || name === "catch" || name === "finally") {
        return undefined;
      }
      return async (args: unknown) => {
        const xcx = getXcxHandler();
        if (xcx) {
          try {
            const body = await xcx.postMessage({ action: name, args: args ?? {} });
            return unwrapBridgeResult(name, body);
          } catch (e) {
            if (e instanceof RpcError) throw e;
            throw new RpcError(
              `action ${name} error: ${e instanceof Error ? e.message : String(e)}`,
              0,
            );
          }
        }
        // 开发态回落：桌面浏览器没有 `xcx` handler，走原 HTTP mock server。
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: name, args: args ?? {} }),
        });
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
          const detail =
            body !== null &&
            typeof body === "object" &&
            "error" in body &&
            typeof (body as { error?: unknown }).error === "string"
              ? (body as { error: string }).error
              : "";
          throw new RpcError(
            `action ${name} failed: ${res.status}${detail ? ` ${detail}` : ""}`,
            res.status,
          );
        }
        return unwrapBridgeResult(name, body);
      };
    },
  });
}

// ---- 安全中心（重签倒计时 / 备份） ----
// NOTE: 字段语义按需求描述推断，未见原生端实现，等桥接对接时核对字段名/单位是否一致。

export type SafetyStatus = {
  signedAtMs: number;
  signExpiresAtMs: number;
  signDaysLeft: number;
  signReminderOn: boolean;
  lastBackupAtMs: number;
  totalRecords: number;
  newRecordsSinceBackup: number;
  totalBlobBytes: number;
  newBlobBytesSinceBackup: number;
  backupReminderOn: boolean;
  shouldRemindBackup: boolean;
  backupRemindReason: string;
  notifPermission: "unknown" | "granted" | "denied";
};

async function safetyAction<Result>(action: string, args: object, offline: Result): Promise<Result> {
  const bridge = getXcxHandler();
  if (!bridge) return offline;
  const result = await bridge.postMessage({ action, args });
  return unwrapBridgeResult(action, result) as Result;
}

// 非 WKWebView（桌面开发态）下的 mock：83 天前签名、90 天证书周期，模拟还剩约 7 天；
// 备份口径对齐 200 条记录 / 30 天示例，避免误导成「3 天就该弹提醒」。
function mockSafetyStatus(): SafetyStatus {
  const now = Date.now();
  const DAY = 1000 * 60 * 60 * 24;
  const signedAtMs = now - DAY * 83;
  const signExpiresAtMs = signedAtMs + DAY * 90;
  return {
    signedAtMs,
    signExpiresAtMs,
    signDaysLeft: Math.max(0, Math.round((signExpiresAtMs - now) / DAY)),
    signReminderOn: true,
    lastBackupAtMs: now - DAY * 30,
    totalRecords: 200,
    newRecordsSinceBackup: 18,
    totalBlobBytes: 68 * 1024 * 1024,
    newBlobBytesSinceBackup: 6 * 1024 * 1024,
    backupReminderOn: true,
    shouldRemindBackup: true,
    backupRemindReason: "距上次备份已超过 30 天，建议备份一下",
    notifPermission: "unknown",
  };
}

export function getSafetyStatus() {
  return safetyAction<SafetyStatus>("getSafetyStatus", {}, mockSafetyStatus());
}

export function setSafetyReminders(args: { signReminderOn?: boolean; backupReminderOn?: boolean }) {
  return safetyAction<SafetyStatus>("setSafetyReminders", args, {
    ...mockSafetyStatus(),
    ...args,
  });
}

export type ExportBackupResult = {
  exported: boolean;
  cancelled?: boolean;
  status: SafetyStatus;
  error?: string;
};

export function exportBackupZip() {
  return safetyAction<ExportBackupResult>("exportBackupZip", {}, {
    exported: false,
    error: "仅 App 内可用",
    status: mockSafetyStatus(),
  });
}

export type ImportBackupResult = {
  imported: boolean;
  cancelled?: boolean;
  summary?: {
    shops: number;
    wishlist: number;
    cards: number;
    dances: number;
    moods: number;
    photos: number;
  };
  status: SafetyStatus;
  error?: string;
};

export function importBackupZip(args: { path?: string } = {}) {
  return safetyAction<ImportBackupResult>("importBackupZip", args, {
    imported: false,
    error: "仅 App 内可用",
    status: mockSafetyStatus(),
  });
}
