import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Actions } from "./actions";
import { createBlobStore } from "./blobs";
import { openDb } from "./db";
import type { Ctx } from "./defineAction";

const resources: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of resources.splice(0).reverse()) cleanup();
});

function fixture() {
  const folder = mkdtempSync(join(tmpdir(), "xcx-card-test-"));
  resources.push(() => rmSync(folder, { recursive: true }));
  const path = join(folder, "app.db");
  const reopen = () => openDb(path, join(import.meta.dir, "../../drizzle"));
  const { sqlite, db } = reopen();
  resources.push(() => sqlite.close());
  const ctx: Ctx = {
    db: () => db as never,
    blobs: createBlobStore(join(folder, "blobs")),
    invalidateQueries: () => {},
  };
  return { sqlite, ctx, reopen };
}

const draw = { date: "2026-11-29", faceIndex: 14, name: "再跳一支舞", moodWord: "开心" };
const collect = { iso: draw.date, faceIndex: draw.faceIndex, name: "新版名称", moodWord: draw.moodWord, tags: ["跳舞"] };

test("抽卡立即入盒，跨日后也只重播并保留卡片原位", async () => {
  const { ctx } = fixture();
  expect(await Actions.drawTodayCard.handler(ctx, draw)).toMatchObject({ alreadyDrawn: false });
  const [first] = (await Actions.getState.handler(ctx, {})).cards;
  expect(first).toMatchObject({ faceIndex: 14, iso: draw.date, tags: [], moodWord: "开心" });
  expect(await Actions.collectCard.handler(ctx, collect)).toEqual({ id: first!.id });
  expect((await Actions.getState.handler(ctx, {})).cards).toEqual([{ ...first!, tags: ["跳舞"] }]);

  await Actions.drawTodayCard.handler(ctx, { ...draw, date: "2026-11-30" });
  await Actions.deleteCard.handler(ctx, { id: first!.id });
  expect(await Actions.drawTodayCard.handler(ctx, { ...draw, faceIndex: 7 })).toMatchObject({ alreadyDrawn: true, faceIndex: 14 });
  expect((await Actions.getState.handler(ctx, {})).cards.map((card) => card.iso)).toEqual(["2026-11-30"]);
});

test("入盒失败时抽卡记录一起回滚", async () => {
  const { ctx, sqlite } = fixture();
  sqlite.exec("CREATE TEMP TRIGGER fail_card_insert BEFORE INSERT ON cards BEGIN SELECT RAISE(ABORT, 'test'); END;");
  await expect(Actions.drawTodayCard.handler(ctx, draw)).rejects.toThrow();
  expect(sqlite.query("SELECT * FROM today_draws").all()).toEqual([]);
  expect((await Actions.getState.handler(ctx, {})).cards).toEqual([]);
});

test("旧 Bun 抽卡记录迁入日期账本，只恢复重播资格", async () => {
  const { sqlite, ctx, reopen } = fixture();
  sqlite.exec("DROP TABLE today_draws;");
  sqlite.query("INSERT INTO meta (key, value) VALUES ('todayDraw', ?)").run(JSON.stringify(draw));
  const reopened = reopen();
  resources.push(() => reopened.sqlite.close());
  expect(await Actions.drawTodayCard.handler(ctx, { ...draw, faceIndex: 7 })).toMatchObject({ alreadyDrawn: true, faceIndex: 14 });
  expect((await Actions.getState.handler(ctx, {})).cards).toEqual([]);
});
