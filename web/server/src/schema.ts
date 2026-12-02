// Drizzle schema for 晓橙序. All record dates are plain local dates
// (YYYY-MM-DD strings, Asia/Shanghai); created_at is an insert instant.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const shops = sqliteTable("shops", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  prov: text("prov").notNull(),
  city: text("city").notNull(),
  address: text("address").notNull().default(""),
  cat: text("cat").notNull().default("other"),
  stars: integer("stars").notNull().default(0),
  date: text("date").notNull(),
  note: text("note").notNull().default(""),
  photoKey: text("photo_key"),
  photoKeys: text("photo_keys").notNull().default("[]"),
  dishes: text("dishes").notNull().default("[]"),
  isSeed: integer("is_seed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const wishlist = sqliteTable("wishlist", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  city: text("city").notNull().default(""),
  prov: text("prov").notNull().default(""),
  address: text("address").notNull().default(""),
  note: text("note").notNull().default(""),
  isSeed: integer("is_seed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const cards = sqliteTable("cards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  faceIndex: integer("face_index").notNull(),
  name: text("name").notNull(),
  iso: text("iso").notNull(),
  tags: text("tags").notNull().default("[]"),
  moodWord: text("mood_word").notNull().default(""),
  isSeed: integer("is_seed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const todayDraws = sqliteTable("today_draws", {
  date: text("date").primaryKey(),
  faceIndex: integer("face_index").notNull(),
  name: text("name").notNull(),
  moodWord: text("mood_word").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const dances = sqliteTable("dances", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  minutes: integer("minutes").notNull().default(60),
  studio: text("studio").notNull().default(""),
  city: text("city").notNull().default(""),
  address: text("address").notNull().default(""),
  style: text("style").notNull().default(""),
  timeText: text("time_text").notNull().default(""),
  note: text("note").notNull().default(""),
  photoKeys: text("photo_keys").notNull().default("[]"),
  isSeed: integer("is_seed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const moods = sqliteTable("moods", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  word: text("word").notNull(),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const customProvs = sqliteTable("custom_provs", {
  key: text("key").primaryKey(),
  short: text("short").notNull(),
  full: text("full").notNull(),
});
