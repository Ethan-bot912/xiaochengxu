// 晓橙序 actions. All state lives in the artifact DB (the original
// space.html used localStorage in a single file). Dates are plain local
// date strings (YYYY-MM-DD); the client computes "today" in the viewer's
// timezone and passes it in.

import { defineAction, z, type ActionsModule, type Ctx } from "./defineAction";
import { and, asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

function serverTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const shopOut = z.object({
  id: z.number(),
  name: z.string(),
  prov: z.string(),
  city: z.string(),
  address: z.string(),
  cat: z.string(),
  stars: z.number(),
  date: z.string(),
  note: z.string(),
  photoUrl: z.string().nullable(),
  isSeed: z.boolean(),
  dishes: z.array(z.string()),
  photoUrls: z.array(z.string()),
});
const photoUpload = z.object({ base64: z.string().max(2_800_000), type: z.string().max(40).optional() });
const wishOut = z.object({
  id: z.number(),
  name: z.string(),
  city: z.string(),
  prov: z.string(),
  address: z.string(),
  note: z.string(),
  isSeed: z.boolean(),
});
const cardOut = z.object({
  id: z.number(),
  faceIndex: z.number(),
  name: z.string(),
  iso: z.string(),
  tags: z.array(z.string()),
  moodWord: z.string(),
  isSeed: z.boolean(),
});
const danceOut = z.object({
  id: z.number(),
  date: z.string(),
  minutes: z.number(),
  studio: z.string(),
  city: z.string(),
  address: z.string(),
  style: z.string(),
  timeText: z.string(),
  note: z.string(),
  isSeed: z.boolean(),
  photoUrls: z.array(z.string()),
});
const moodOut = z.object({
  id: z.number(),
  date: z.string(),
  word: z.string(),
  note: z.string(),
  createdAt: z.number(),
});
const provOut = z.object({
  key: z.string(),
  short: z.string(),
  full: z.string(),
});
const todayDrawOut = z
  .object({
    date: z.string(),
    faceIndex: z.number(),
    name: z.string(),
    moodWord: z.string(),
  })
  .nullable();

const stateResponse = z.object({
  seeded: z.boolean(),
  shops: z.array(shopOut),
  wishlist: z.array(wishOut),
  cards: z.array(cardOut),
  dances: z.array(danceOut),
  moods: z.array(moodOut),
  customProvs: z.array(provOut),
  todayDraw: todayDrawOut,
});

const okResponse = z.object({ ok: z.literal(true) });

const todayDrawFields = {
  date: schema.todayDraws.date,
  faceIndex: schema.todayDraws.faceIndex,
  name: schema.todayDraws.name,
  moodWord: schema.todayDraws.moodWord,
};

function cardIdentity(iso: string, faceIndex: number, moodWord: string) {
  return and(eq(schema.cards.iso, iso), eq(schema.cards.faceIndex, faceIndex), eq(schema.cards.moodWord, moodWord));
}

function parseTags(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

// Phase-2 data-layer helpers: dishes / multi-photo support shared by shops
// and dances. `parseJSONStringArray` is parseTags under a general name --
// both `dishes` and `photo_keys` columns use the same "JSON array of
// strings, default '[]', tolerate corruption" shape.
const parseJSONStringArray = parseTags;

const MAX_PHOTOS_PER_RECORD = 6;
const MAX_DISHES = 12;
const MAX_DISH_LENGTH = 30;

function sanitizeDishes(dishes: string[] | undefined): string[] | undefined {
  if (dishes === undefined) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of dishes) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > MAX_DISH_LENGTH) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_DISHES) break;
  }
  return out;
}

/** Combines a legacy singular `photoKey` with the `photoKeys` JSON array,
 * deduplicated and mapped to blob URLs via `ctx.blobs.getUrl` -- the single
 * source of truth for every output path that needs a record's photo URLs. */
async function photoUrlsFor(
  ctx: Ctx,
  photoKey: string | null,
  photoKeysRaw: string,
): Promise<string[]> {
  const seen = new Set<string>();
  const keys: string[] = [];
  if (photoKey && !seen.has(photoKey)) {
    seen.add(photoKey);
    keys.push(photoKey);
  }
  for (const key of parseJSONStringArray(photoKeysRaw)) {
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  const urls = await Promise.all(keys.map((key) => ctx.blobs.getUrl(key)));
  return urls.filter((u): u is string => u !== null);
}

function extractBlobKey(url: string): string {
  const raw = url.replace(/^(?:\.?\/blobs\/)/, "");
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function writePhotos(
  ctx: Ctx,
  photos: { base64: string; type?: string }[],
  existingCount: number,
): Promise<string[]> {
  const out: string[] = [];
  try {
    for (const p of photos) {
      if (existingCount + out.length >= MAX_PHOTOS_PER_RECORD) break;
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(p.base64), (c) => c.charCodeAt(0));
      } catch {
        throw new Error("照片数据不是合法的 base64");
      }
      const key = `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await ctx.blobs.put(key, bytes, { contentType: p.type ?? "image/jpeg" });
      out.push(key);
    }
    return out;
  } catch (err) {
    for (const k of out) await ctx.blobs.delete(k).catch(() => {});
    throw err;
  }
}

// ---- Seed data, copied verbatim from the original space.html ----
// Every row was flagged `seed: true` in the original and renders with a
// 「示例」 tag. Dance seed rows are rebuilt from the original's heatWeeks
// grid (level -> minutes) plus the five detailed records that were
// hardcoded in its 舞蹈历 list.

const SEED_SHOPS = [
  { name: "半勺抹茶", prov: "guangdong", city: "广州", cat: "dessert", stars: 5, date: "2026-10-18" },
  { name: "鮨·小屿", prov: "guangdong", city: "广州", cat: "sushi", stars: 4, date: "2026-10-12" },
  { name: "炭火小串", prov: "guangdong", city: "广州", cat: "bbq", stars: 4, date: "2026-09-28" },
  { name: "山茶花奶茶", prov: "guangdong", city: "深圳", cat: "milktea", stars: 4, date: "2026-10-08" },
  { name: "小丘西餐", prov: "guangdong", city: "深圳", cat: "western", stars: 4, date: "2026-09-20" },
  { name: "顺德双皮奶", prov: "guangdong", city: "佛山", cat: "dessert", stars: 5, date: "2026-10-03" },
  { name: "阿伯牛肉火锅", prov: "guangdong", city: "汕头", cat: "hotpot", stars: 5, date: "2026-08-30" },
  { name: "老牌粿条汤", prov: "guangdong", city: "汕头", cat: "noodle", stars: 4, date: "2026-08-29" },
  { name: "巷子口奶茶", prov: "hunan", city: "长沙", cat: "milktea", stars: 5, date: "2026-07-19" },
  { name: "桥香园米线", prov: "yunnan", city: "昆明", cat: "noodle", stars: 4, date: "2026-06-14" },
  { name: "巷子老火锅", prov: "chongqing", city: "重庆", cat: "hotpot", stars: 5, date: "2026-05-25" },
];

const SEED_WISHLIST = [
  { name: "杏花吴记牛肉火锅", city: "汕头", note: "" },
  { name: "抹茶千层", city: "广州", note: "" },
  { name: "顺德双皮奶", city: "佛山", note: "" },
];

// faceIndex refers to the client card pool order from the original file.
const SEED_CARDS = [
  { faceIndex: 0, name: "坐着的橘猫", iso: "2026-10-20", tags: ["撸猫", "平静"] },
  { faceIndex: 7, name: "Good Night", iso: "2026-10-19", tags: ["累"] },
  { faceIndex: 1, name: "睡着的橘猫", iso: "2026-10-17", tags: ["平静"] },
];

const HEAT_WEEKS: { start: string; days: number[] }[] = [
  { start: "2026-08-31", days: [0, 0, 2, 0, 0, 1, 0] },
  { start: "2026-09-07", days: [0, 1, 3, 0, 0, 0, 2] },
  { start: "2026-09-14", days: [1, 0, 3, 0, 2, 0, 0] },
  { start: "2026-09-21", days: [0, 0, 3, 0, 0, 1, 0] },
  { start: "2026-09-28", days: [0, 2, 3, 1, 0, 0, 0] },
  { start: "2026-10-05", days: [0, 0, 4, 0, 0, 2, 1] },
  { start: "2026-10-12", days: [1, 0, 4, 0, 1, 0, 0] },
  { start: "2026-10-19", days: [3, 0, 4, 0, 0, 0, 0] },
];
const LEVEL_MINUTES = [0, 30, 60, 90, 120];
const DANCE_DETAILS: Record<
  string,
  { minutes: number; studio: string; style: string; timeText: string }
> = {
  "2026-10-21": { minutes: 120, studio: "学校舞蹈社团课", style: "编舞", timeText: "20:00–22:00" },
  "2026-10-19": { minutes: 90, studio: "广州 Sister", style: "Jazz", timeText: "19:30–21:00" },
  "2026-10-14": { minutes: 120, studio: "学校舞蹈社团课", style: "编舞", timeText: "20:00–22:00" },
  "2026-10-11": { minutes: 90, studio: "广州 Killers", style: "Jazz", timeText: "15:00–16:30" },
  "2026-10-07": { minutes: 60, studio: "深圳 2R", style: "Hiphop", timeText: "19:00–20:00" },
};

function addDaysIso(startIso: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = startIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  const p = (v: number) => String(v).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`;
}

function seedDanceRows(): {
  date: string;
  minutes: number;
  studio: string;
  style: string;
  timeText: string;
  note: string;
  isSeed: number;
}[] {
  const rows: ReturnType<typeof seedDanceRows> = [];
  for (const week of HEAT_WEEKS) {
    week.days.forEach((level, i) => {
      if (!level) return;
      const iso = addDaysIso(week.start, i);
      const detail = DANCE_DETAILS[iso];
      rows.push({
        date: iso,
        minutes: detail ? detail.minutes : (LEVEL_MINUTES[level] ?? 60),
        studio: detail ? detail.studio : "",
        style: detail ? detail.style : "",
        timeText: detail ? detail.timeText : "",
        note: "",
        isSeed: 1,
      });
    });
  }
  return rows;
}

export const Actions = {
  getState: defineAction({
    description: "读取晓橙序的全部记录：吃过的店、想吃清单、今日卡、跳舞和心情记录。",
    request: z.object({}),
    response: stateResponse,
    async handler(ctx): Promise<z.infer<typeof stateResponse>> {
      const db = ctx.db<typeof schema>();
      const metaRows = await db.select().from(schema.meta);
      const seeded = metaRows.some((r) => r.key === "seeded" && r.value === "1");
      const todayDraw = db.select(todayDrawFields).from(schema.todayDraws)
        .where(eq(schema.todayDraws.date, serverTodayIso())).get() ?? null;
      const [shopRows, wishRows, cardRows, danceRows, moodRows, provRows] =
        await Promise.all([
          db.select().from(schema.shops).orderBy(desc(schema.shops.date), desc(schema.shops.id)),
          db.select().from(schema.wishlist).orderBy(desc(schema.wishlist.id)),
          db.select().from(schema.cards).orderBy(desc(schema.cards.iso), desc(schema.cards.id)),
          db.select().from(schema.dances).orderBy(desc(schema.dances.date), desc(schema.dances.id)),
          db.select().from(schema.moods).orderBy(desc(schema.moods.date), desc(schema.moods.id)),
          db.select().from(schema.customProvs).orderBy(asc(schema.customProvs.key)),
        ]);
      const shops = await Promise.all(
        shopRows.map(async (s) => {
          const photoUrls = await photoUrlsFor(ctx, s.photoKey, s.photoKeys);
          return {
            id: s.id,
            name: s.name,
            prov: s.prov,
            city: s.city,
            address: s.address,
            cat: s.cat,
            stars: s.stars,
            date: s.date,
            note: s.note,
            photoUrl: photoUrls[0] ?? null,
            isSeed: s.isSeed === 1,
            dishes: parseJSONStringArray(s.dishes),
            photoUrls,
          };
        }),
      );
      const dances = await Promise.all(
        danceRows.map(async (d) => ({
          id: d.id,
          date: d.date,
          minutes: d.minutes,
          studio: d.studio,
          city: d.city,
          address: d.address,
          style: d.style,
          timeText: d.timeText,
          note: d.note,
          isSeed: d.isSeed === 1,
          photoUrls: await photoUrlsFor(ctx, null, d.photoKeys),
        })),
      );
      return {
        seeded,
        shops,
        wishlist: wishRows.map((w) => ({
          id: w.id,
          name: w.name,
          city: w.city,
          prov: w.prov,
          address: w.address,
          note: w.note,
          isSeed: w.isSeed === 1,
        })),
        cards: cardRows.map((c) => ({
          id: c.id,
          faceIndex: c.faceIndex,
          name: c.name,
          iso: c.iso,
          tags: parseTags(c.tags),
          moodWord: c.moodWord,
          isSeed: c.isSeed === 1,
        })),
        dances,
        moods: moodRows.map((m) => ({
          id: m.id,
          date: m.date,
          word: m.word,
          note: m.note,
          createdAt: m.createdAt.getTime(),
        })),
        customProvs: provRows.map((p) => ({ key: p.key, short: p.short, full: p.full })),
        todayDraw,
      };
    },
  }),

  importSeed: defineAction({
    description: "首次打开时一次性导入原版带「示例」标记的种子数据，已导入则跳过。",
    request: z.object({}),
    response: z.object({ ok: z.literal(true), already: z.boolean() }),
    async handler(ctx): Promise<{ ok: true; already: boolean }> {
      const db = ctx.db<typeof schema>();
      const metaRows = await db.select().from(schema.meta);
      if (metaRows.some((r) => r.key === "seeded")) return { ok: true, already: true };
      // The space version used the platform DB's `db.batch([...])` here.
      // bun:sqlite's typed surface has no `batch`, so the same five
      // inserts run inside one transaction instead (same atomicity).
      db.transaction((tx) => {
        tx.insert(schema.shops)
          .values(SEED_SHOPS.map((s) => ({ ...s, note: "", isSeed: 1 })))
          .run();
        tx.insert(schema.wishlist)
          .values(SEED_WISHLIST.map((w) => ({ ...w, prov: "", isSeed: 1 })))
          .run();
        tx.insert(schema.cards)
          .values(
            SEED_CARDS.map((c) => ({
              faceIndex: c.faceIndex,
              name: c.name,
              iso: c.iso,
              tags: JSON.stringify(c.tags),
              moodWord: "",
              isSeed: 1,
            })),
          )
          .run();
        tx.insert(schema.dances).values(seedDanceRows()).run();
        tx.insert(schema.meta).values({ key: "seeded", value: "1" }).run();
      });
      ctx.invalidateQueries();
      return { ok: true, already: false };
    },
  }),

  addShop: defineAction({
    description: "记一家吃过的店，可带照片；若来自想吃清单会同时把那条想吃划掉。",
    request: z.object({
      name: z.string().min(1).max(60),
      prov: z.string().min(1).max(40),
      city: z.string().min(1).max(40),
      address: z.string().max(160).optional(),
      cat: z.string().min(1).max(40),
      stars: z.number().int().min(0).max(5),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      note: z.string().max(500).default(""),
      photoBase64: z.string().max(2_800_000).optional(),
      photoType: z.string().max(40).optional(),
      wishId: z.number().int().positive().optional(),
      dishes: z.array(z.string()).max(MAX_DISHES).optional(),
      photos: z.array(photoUpload).max(MAX_PHOTOS_PER_RECORD).optional(),
    }),
    response: z.object({ id: z.number(), milestone: z.string().nullable() }),
    async handler(ctx, args) {
      if (args.date > serverTodayIso()) throw new Error("日期不能是未来");
      const db = ctx.db<typeof schema>();
      const before = await db.select().from(schema.shops);
      const provCount = before.filter((s) => s.prov === args.prov).length;
      const cityCount = before.filter((s) => s.city === args.city).length;
      const totalAfter = before.length + 1;
      let milestone: string | null = null;
      if (provCount === 0) milestone = "新点亮一个省啦";
      else if (cityCount === 0) milestone = `新城市 · ${args.city}`;
      else if (totalAfter % 10 === 0) milestone = `第 ${totalAfter} 家店啦`;

      // Compatibility merge: a legacy photoBase64 (if present) is treated as
      // the FIRST photo, followed by `photos`, capped at 6 total. The first
      // written key becomes the legacy singular `photoKey`; the rest go into
      // `photoKeys`.
      const combinedPhotos = [
        ...(args.photoBase64 ? [{ base64: args.photoBase64, type: args.photoType }] : []),
        ...(args.photos ?? []),
      ];
      const writtenKeys = await writePhotos(ctx, combinedPhotos, 0);
      const photoKey = writtenKeys[0] ?? null;
      const extraPhotoKeys = JSON.stringify(writtenKeys.slice(1));
      const dishesJSON = JSON.stringify(sanitizeDishes(args.dishes) ?? []);
      const inserted = await db
        .insert(schema.shops)
        .values({
          name: args.name,
          prov: args.prov,
          city: args.city,
          address: args.address,
          cat: args.cat,
          stars: args.stars,
          date: args.date,
          note: args.note,
          photoKey,
          photoKeys: extraPhotoKeys,
          dishes: dishesJSON,
          isSeed: 0,
        })
        .returning({ id: schema.shops.id });
      const row = inserted[0];
      if (!row) throw new Error("addShop: insert returned no rows");
      if (args.wishId) {
        await db.delete(schema.wishlist).where(eq(schema.wishlist.id, args.wishId));
      }
      ctx.invalidateQueries();
      return { id: row.id, milestone };
    },
  }),

  updateShop: defineAction({
    description: "修复已知问题#4：更正一家已保存的店铺记录（原版只能删除，不能编辑）。",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(60),
      prov: z.string().min(1).max(40),
      city: z.string().min(1).max(40),
      address: z.string().max(160).optional(),
      cat: z.string().min(1).max(40),
      stars: z.number().int().min(0).max(5),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      note: z.string().max(500).default(""),
      photoBase64: z.string().max(2_800_000).optional(),
      photoType: z.string().max(40).optional(),
      removePhoto: z.boolean().optional(),
      dishes: z.array(z.string()).max(MAX_DISHES).optional(),
      keptPhotoUrls: z.array(z.string()).optional(),
      newPhotos: z.array(photoUpload).max(MAX_PHOTOS_PER_RECORD).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      if (args.date > serverTodayIso()) throw new Error("日期不能是未来");
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.shops).where(eq(schema.shops.id, args.id));
      const existing = rows[0];
      if (!existing) throw new Error("updateShop: 记录不存在");

      let photoKey: string | null;
      let photoKeysJSON: string;
      let addedKeys: string[] = [];
      let staleKeys: string[] = [];
      if (args.keptPhotoUrls !== undefined || args.newPhotos !== undefined) {
        // Multi-photo path: `keptPhotoUrls` must reference THIS shop's own
        // existing keys -- any URL not matching an old key is dropped rather
        // than trusted, so a stale/foreign URL can't adopt someone else's blob.
        const oldKeys = new Set<string>(parseJSONStringArray(existing.photoKeys));
        if (existing.photoKey) oldKeys.add(existing.photoKey);
        const keptKeys = (args.keptPhotoUrls ?? [])
          .map(extractBlobKey)
          .filter((key) => oldKeys.has(key));
        const keptSet = new Set(keptKeys);
        staleKeys = [...oldKeys].filter((k) => !keptSet.has(k));
        addedKeys = await writePhotos(ctx, args.newPhotos ?? [], keptKeys.length);
        const allKeys = [...keptKeys, ...addedKeys].slice(0, MAX_PHOTOS_PER_RECORD);
        photoKey = allKeys[0] ?? null;
        photoKeysJSON = JSON.stringify(allKeys.slice(1));
      } else {
        // Legacy compatibility branch: photoBase64 / removePhoto only ever
        // touch the singular photoKey; photoKeys is left untouched.
        let legacyKey = existing.photoKey;
        if (args.photoBase64) {
          const newKey = `shop-photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          let bytes: Uint8Array;
          try {
            bytes = Uint8Array.from(atob(args.photoBase64), (c) => c.charCodeAt(0));
          } catch {
            throw new Error("照片数据不是合法的 base64");
          }
          await ctx.blobs.put(newKey, bytes, { contentType: args.photoType ?? "image/jpeg" });
          addedKeys = [newKey];
          if (existing.photoKey) staleKeys = [existing.photoKey];
          legacyKey = newKey;
        } else if (args.removePhoto && existing.photoKey) {
          staleKeys = [existing.photoKey];
          legacyKey = null;
        }
        photoKey = legacyKey;
        photoKeysJSON = existing.photoKeys;
      }
      const dishesJSON = args.dishes !== undefined ? JSON.stringify(sanitizeDishes(args.dishes)) : existing.dishes;

      try {
        await db
          .update(schema.shops)
          .set({
            name: args.name,
            prov: args.prov,
            city: args.city,
            address: args.address,
            cat: args.cat,
            stars: args.stars,
            date: args.date,
            note: args.note,
            photoKey,
            photoKeys: photoKeysJSON,
            dishes: dishesJSON,
          })
          .where(eq(schema.shops.id, args.id));
      } catch (err) {
        for (const k of addedKeys) await ctx.blobs.delete(k).catch(() => {});
        throw err;
      }
      for (const staleKey of staleKeys) {
        await ctx.blobs.delete(staleKey).catch(() => {});
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteShop: defineAction({
    description: "删除一家吃过的店记录及其照片。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.shops)
        .where(eq(schema.shops.id, args.id));
      const row = rows[0];
      if (row?.photoKey) await ctx.blobs.delete(row.photoKey);
      if (row) for (const key of parseJSONStringArray(row.photoKeys)) await ctx.blobs.delete(key);
      await db.delete(schema.shops).where(eq(schema.shops.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addWish: defineAction({
    description: "往想吃清单里加一家店，带城市和省份（省份用来在地图上钉灰色图钉）。",
    request: z.object({
      name: z.string().min(1).max(60),
      city: z.string().max(40).default(""),
      prov: z.string().max(40).default(""),
      address: z.string().max(160).optional(),
      note: z.string().max(300).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.wishlist)
        .values({ name: args.name, city: args.city, prov: args.prov, address: args.address, note: args.note, isSeed: 0 })
        .returning({ id: schema.wishlist.id });
      const row = inserted[0];
      if (!row) throw new Error("addWish: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteWish: defineAction({
    description: "从想吃清单里删掉一家店。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.wishlist).where(eq(schema.wishlist.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateWish: defineAction({
    description: "修改想吃清单里的一条记录。",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(60),
      city: z.string().max(40).optional(),
      prov: z.string().max(40).optional(),
      address: z.string().max(160).optional(),
      note: z.string().max(300).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.wishlist).where(eq(schema.wishlist.id, args.id));
      const existing = rows[0];
      if (!existing) throw new Error("updateWish: 记录不存在");
      await db
        .update(schema.wishlist)
        .set({
          name: args.name,
          city: args.city ?? existing.city,
          prov: args.prov ?? existing.prov,
          address: args.address ?? existing.address,
          note: args.note ?? existing.note,
        })
        .where(eq(schema.wishlist.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  drawTodayCard: defineAction({
    description:
      "按本地自然日抽卡并存入卡包，同一天重复调用只重播。",
    request: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      faceIndex: z.number().int().min(0).max(29),
      name: z.string().min(1).max(60),
      moodWord: z.string().max(20).default(""),
    }),
    response: z.object({
      date: z.string(),
      faceIndex: z.number(),
      name: z.string(),
      moodWord: z.string(),
      alreadyDrawn: z.boolean(),
    }),
    async handler(ctx, args) {
      if (args.date > serverTodayIso()) throw new Error("日期不能是未来");
      const db = ctx.db<typeof schema>();
      const result = db.transaction((tx) => {
        const existing = tx.select(todayDrawFields).from(schema.todayDraws)
          .where(eq(schema.todayDraws.date, args.date)).get();
        if (existing) return { ...existing, alreadyDrawn: true };

        tx.insert(schema.todayDraws).values(args).run();
        const { date, faceIndex, name, moodWord } = args;
        const card = tx.select({ id: schema.cards.id }).from(schema.cards)
          .where(cardIdentity(date, faceIndex, moodWord)).limit(1).get();
        if (!card) tx.insert(schema.cards).values({ iso: date, faceIndex, name, moodWord, tags: "[]" }).run();
        return { ...args, alreadyDrawn: false };
      }, { behavior: "immediate" });
      if (!result.alreadyDrawn) ctx.invalidateQueries();
      return result;
    },
  }),

  collectCard: defineAction({
    description: "更新盒内卡片标签，也可以手动把未收藏的卡片收进盒子。",
    request: z.object({
      faceIndex: z.number().int().min(0).max(29),
      name: z.string().min(1).max(60),
      iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      tags: z.array(z.string().max(20)).max(8),
      moodWord: z.string().max(20).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const card = schema.cards;
      const tags = JSON.stringify(args.tags);
      const row = db.transaction((tx) => {
        const existing = tx.select({ id: card.id }).from(card)
          .where(cardIdentity(args.iso, args.faceIndex, args.moodWord)).orderBy(asc(card.id)).limit(1).get();
        if (existing) {
          tx.update(card).set({ tags }).where(eq(card.id, existing.id)).run();
          return existing;
        }
        return tx.insert(card).values({ ...args, tags }).returning({ id: card.id }).get();
      }, { behavior: "immediate" });
      if (!row) throw new Error("collectCard: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteCard: defineAction({
    description: "从盒子里删掉一张今日卡。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.cards).where(eq(schema.cards.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addDance: defineAction({
    description: "记一次跳舞：日期、时长、舞房、舞种和时间段。",
    request: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      minutes: z.number().int().min(1).max(600),
      studio: z.string().max(60).default(""),
      city: z.string().max(40).default(""),
      address: z.string().max(160).optional(),
      style: z.string().max(40).default(""),
      timeText: z.string().max(40).default(""),
      note: z.string().max(300).default(""),
      photos: z.array(photoUpload).max(MAX_PHOTOS_PER_RECORD).optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      if (args.date > serverTodayIso()) throw new Error("日期不能是未来");
      const db = ctx.db<typeof schema>();
      const photoKeys = await writePhotos(ctx, args.photos ?? [], 0);
      const inserted = await db
        .insert(schema.dances)
        .values({
          date: args.date,
          minutes: args.minutes,
          studio: args.studio,
          city: args.city,
          address: args.address,
          style: args.style,
          timeText: args.timeText,
          note: args.note,
          photoKeys: JSON.stringify(photoKeys),
          isSeed: 0,
        })
        .returning({ id: schema.dances.id });
      const row = inserted[0];
      if (!row) throw new Error("addDance: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateDance: defineAction({
    description: "修改一条跳舞记录。",
    request: z.object({
      id: z.number().int().positive(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      minutes: z.number().int().min(1).max(600),
      studio: z.string().max(60).optional(),
      city: z.string().max(40).optional(),
      address: z.string().max(160).optional(),
      style: z.string().max(40).optional(),
      timeText: z.string().max(40).optional(),
      note: z.string().max(300).optional(),
      keptPhotoUrls: z.array(z.string()).optional(),
      newPhotos: z.array(photoUpload).max(MAX_PHOTOS_PER_RECORD).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      if (args.date > serverTodayIso()) throw new Error("日期不能是未来");
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.dances).where(eq(schema.dances.id, args.id));
      const existing = rows[0];
      if (!existing) throw new Error("updateDance: 记录不存在");

      let photoKeysJSON = existing.photoKeys;
      let addedKeys: string[] = [];
      let staleKeys: string[] = [];
      if (args.keptPhotoUrls !== undefined || args.newPhotos !== undefined) {
        const oldKeys = new Set<string>(parseJSONStringArray(existing.photoKeys));
        const keptKeys = (args.keptPhotoUrls ?? [])
          .map(extractBlobKey)
          .filter((key) => oldKeys.has(key));
        const keptSet = new Set(keptKeys);
        staleKeys = [...oldKeys].filter((k) => !keptSet.has(k));
        addedKeys = await writePhotos(ctx, args.newPhotos ?? [], keptKeys.length);
        const allKeys = [...keptKeys, ...addedKeys].slice(0, MAX_PHOTOS_PER_RECORD);
        photoKeysJSON = JSON.stringify(allKeys);
      }

      try {
        await db
          .update(schema.dances)
          .set({
            date: args.date,
            minutes: args.minutes,
            studio: args.studio ?? existing.studio,
            city: args.city ?? existing.city,
            address: args.address ?? existing.address,
            style: args.style ?? existing.style,
            timeText: args.timeText ?? existing.timeText,
            note: args.note ?? existing.note,
            photoKeys: photoKeysJSON,
          })
          .where(eq(schema.dances.id, args.id));
      } catch (err) {
        for (const k of addedKeys) await ctx.blobs.delete(k).catch(() => {});
        throw err;
      }
      for (const staleKey of staleKeys) {
        await ctx.blobs.delete(staleKey).catch(() => {});
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  openExternalMap: defineAction({
    description: "用设备上的地图或点评 App 搜索地点。",
    request: z.object({
      app: z.enum(["apple", "amap", "dianping"]),
      query: z.string().trim(),
      city: z.string().trim().optional(),
      address: z.string().trim().optional(),
    }).refine(({ query, city }) => Boolean(query || city), "先填写地点"),
    response: z.object({
      opened: z.boolean(),
      fallbackUrl: z.string().optional(),
      message: z.string().optional(),
    }),
    async handler() {
      return { opened: false, message: "请在晓橙序 App 里打开地图" };
    },
  }),

  deleteDance: defineAction({
    description: "删除一条跳舞记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.dances).where(eq(schema.dances.id, args.id));
      const row = rows[0];
      if (row) for (const key of parseJSONStringArray(row.photoKeys)) await ctx.blobs.delete(key);
      await db.delete(schema.dances).where(eq(schema.dances.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addMood: defineAction({
    description: "记一条心情记录：日期、心情词和一句话。同一天可保存多条，互不覆盖。",
    request: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      word: z.string().min(1).max(20),
      note: z.string().max(300).default(""),
    }),
    response: z.object({ id: z.number(), createdAt: z.number() }),
    async handler(ctx, args) {
      if (args.date > serverTodayIso()) throw new Error("日期不能是未来");
      const db = ctx.db<typeof schema>();
      // 修复已知问题#2：直接 INSERT，不再先 DELETE WHERE date=?。首页
      // 快速选心情和「记一笔-心情」各自写各自的一行，同一天可以有
      // 多条记录，互不覆盖；每条各自保留精确到秒的 createdAt。
      const inserted = await db
        .insert(schema.moods)
        .values({ date: args.date, word: args.word, note: args.note })
        .returning({ id: schema.moods.id, createdAt: schema.moods.createdAt });
      const row = inserted[0];
      if (!row) throw new Error("addMood: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, createdAt: row.createdAt.getTime() };
    },
  }),

  updateMood: defineAction({
    description: "修改一条心情记录。",
    request: z.object({
      id: z.number().int().positive(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      word: z.string().min(1).max(20),
      note: z.string().max(300).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      if (args.date > serverTodayIso()) throw new Error("日期不能是未来");
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.moods).where(eq(schema.moods.id, args.id));
      const existing = rows[0];
      if (!existing) throw new Error("updateMood: 记录不存在");
      await db
        .update(schema.moods)
        .set({
          date: args.date,
          word: args.word,
          note: args.note ?? existing.note,
        })
        .where(eq(schema.moods.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteMood: defineAction({
    description: "删除一条心情记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.moods).where(eq(schema.moods.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addCustomProv: defineAction({
    description: "登记一个内置列表之外的省份，供记店时选用。",
    request: z.object({
      key: z.string().min(1).max(40),
      short: z.string().min(1).max(20),
      full: z.string().min(1).max(30),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.customProvs)
        .values({ key: args.key, short: args.short, full: args.full })
        .onConflictDoNothing();
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
