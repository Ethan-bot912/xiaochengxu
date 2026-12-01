import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installHandFont } from "./fonts";
import { installBodyFont } from "./fonts-body";
import "./standalone.css";
import "./theme.css";

// Standalone build: the space version shared the SDK's singleton
// `spaceQueryClient`; here each page load owns a plain QueryClient with
// the same conservative defaults (30s stale time, no refetch on focus).
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

// 字体全部自托管注入，页面不发任何外部请求。标题（.hand）霞鹜文楷：
// 原版字体栈靠 Google Fonts + cursive 回退，在用户设备上回退落成黑体、
// 和原版实际渲染的楷味对不上（马善政自托管也试过，笔触太重同样不对）。
// 正文 Noto Sans SC：原先靠 index.html 的 Google Fonts 样式表链接，
// 它阻塞渲染，在连不上 Google 的网络上请求长时间挂起、页面打不开
// （壳报「无法加载此空间」）。两种字体都分片打包进构件，按
// unicode-range 懒加载，渲染不依赖外部网络、各设备一致。
installHandFont();
installBodyFont();

// 图片自愈：用户设备（Ferdium/Electron 壳 + 大陆网络）上，首屏几十个图片
// 请求里有一批会被中途丢弃，<img> 一旦 error 就永久空在那里（2026-11-11
// 实测：跳舞/心情图标、五张心情图、两只猫、卡盒图全灭，文件和 URL 都没
// 问题）。这里在捕获阶段全局兜底：图片加载失败就隔一小段时间带个递增
// 参数重新拉，最多 4 次。重试状态按元素当前的 src 地址追踪，React 给
// 同一个元素换了新图就重新计数，不会拿旧图的地址去重试。
const IMG_RETRY_MAX = 4;
document.addEventListener(
  "error",
  (ev) => {
    const el = ev.target;
    if (!(el instanceof HTMLImageElement)) return;
    const attr = el.getAttribute("src");
    if (!attr || attr.startsWith("data:")) return;
    if (el.dataset.retryFor !== attr) {
      el.dataset.retryFor = attr;
      el.dataset.retryCount = "0";
    }
    const tried = Number(el.dataset.retryCount ?? "0");
    if (tried >= IMG_RETRY_MAX || !el.isConnected) return;
    el.dataset.retryCount = String(tried + 1);
    const base = attr.split("?")[0] ?? attr;
    const next = `${base}?retry=${tried + 1}`;
    el.dataset.retryFor = next;
    const delay = 600 * (tried + 1) + Math.floor(Math.random() * 300);
    window.setTimeout(() => {
      const now = el.getAttribute("src");
      if (el.isConnected && (now === attr || now === next)) el.src = next;
    }, delay);
  },
  true,
);

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// If you edit this file: keep `<QueryClientProvider client={queryClient}>`
// wrapping the app, and keep BOTH the `hatch-space-root` class AND the
// `data-hatch-space-root` attribute on the outer div. `standalone.css`
// selects on `.hatch-space-root[data-hatch-space-root]` to apply mobile
// safe-area insets (notches, gesture bars, etc.) and correct viewport
// sizing — dropping either breaks layout silently.
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
