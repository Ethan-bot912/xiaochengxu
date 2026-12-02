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
  const folder = mkdtempSync(join(tmpdir(), "xcx-photo-test-"));
  resources.push(() => rmSync(folder, { recursive: true }));
  const { sqlite, db } = openDb(join(folder, "app.db"), join(import.meta.dir, "../../drizzle"));
  resources.push(() => sqlite.close());
  const blobs = createBlobStore(join(folder, "blobs"));
  const ctx: Ctx = { db: () => db as never, blobs, invalidateQueries: () => {} };
  return { ctx, blobs };
}

const SAMPLE_B64 = Buffer.from("fake-png-bytes").toString("base64");

test("Web 端编辑店铺与跳舞记录时，保留 /blobs/ 前缀的 keptPhotoUrls 不会被误删", async () => {
  const { ctx } = fixture();
  const { id: shopId } = await Actions.addShop.handler(ctx, {
    name: "毛肚火锅",
    prov: "beijing",
    city: "北京",
    cat: "hotpot",
    stars: 5,
    date: "2026-12-01",
    note: "",
    dishes: ["鲜毛肚"],
    photos: [{ base64: SAMPLE_B64 }, { base64: SAMPLE_B64 }],
  });
  const s1 = (await Actions.getState.handler(ctx, {})).shops.find((s) => s.id === shopId)!;
  expect(s1.photoUrls).toHaveLength(2);
  expect(s1.photoUrls[0]).toStartWith("/blobs/");

  await Actions.updateShop.handler(ctx, {
    id: shopId,
    name: "毛肚火锅",
    prov: "beijing",
    city: "北京",
    cat: "hotpot",
    stars: 5,
    date: "2026-12-01",
    note: "",
    dishes: ["鲜毛肚", "黄喉"],
    keptPhotoUrls: [s1.photoUrls[0]!],
    newPhotos: [{ base64: SAMPLE_B64 }],
  });
  const s2 = (await Actions.getState.handler(ctx, {})).shops.find((s) => s.id === shopId)!;
  expect(s2.photoUrls).toHaveLength(2);
  expect(s2.photoUrls[0]).toBe(s1.photoUrls[0]);
  expect(s2.photoUrls[1]).not.toBe(s1.photoUrls[1]);

  const { id: danceId } = await Actions.addDance.handler(ctx, {
    date: "2026-12-01",
    minutes: 90,
    studio: "SISTER",
    city: "广州",
    style: "编舞",
    timeText: "",
    note: "",
    photos: [{ base64: SAMPLE_B64 }],
  });
  const d1 = (await Actions.getState.handler(ctx, {})).dances.find((d) => d.id === danceId)!;
  expect(d1.photoUrls).toHaveLength(1);

  await Actions.updateDance.handler(ctx, {
    id: danceId,
    date: "2026-12-01",
    minutes: 120,
    keptPhotoUrls: d1.photoUrls,
    newPhotos: [],
  });
  const d2 = (await Actions.getState.handler(ctx, {})).dances.find((d) => d.id === danceId)!;
  expect(d2.photoUrls).toEqual(d1.photoUrls);
});

test("非法 base64 在新增或编辑时报错且不会删掉原有保留照片", async () => {
  const { ctx } = fixture();
  const { id: shopId } = await Actions.addShop.handler(ctx, {
    name: "测试店",
    prov: "guangdong",
    city: "深圳",
    cat: "milktea",
    stars: 4,
    date: "2026-12-01",
    note: "",
    photos: [{ base64: SAMPLE_B64 }],
  });
  const before = (await Actions.getState.handler(ctx, {})).shops.find((s) => s.id === shopId)!;
  await expect(
    Actions.updateShop.handler(ctx, {
      id: shopId,
      name: "测试店",
      prov: "guangdong",
      city: "深圳",
      cat: "milktea",
      stars: 4,
      date: "2026-12-01",
      note: "",
      keptPhotoUrls: [],
      newPhotos: [{ base64: "%%%not-valid-base64%%%" }],
    }),
  ).rejects.toThrow("base64");
  const after = (await Actions.getState.handler(ctx, {})).shops.find((s) => s.id === shopId)!;
  expect(after.photoUrls).toEqual(before.photoUrls);
});
