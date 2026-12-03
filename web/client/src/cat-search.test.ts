import { expect, test } from "bun:test";
import { CATS, filterFoodCats } from "./data";

const searchKeys = (query: string) => filterFoodCats(query).map(({ key }) => key);

test("46 个品类的 key、名称和图标各不重复，常用品类排在前 12 个", () => {
  expect(CATS).toHaveLength(46);
  for (const field of ["key", "name", "img"] as const) {
    expect(new Set(CATS.map((cat) => cat[field])).size).toBe(46);
  }
  expect(CATS.slice(0, 12).map(({ key }) => key)).toEqual([
    "milktea", "cantonese", "dimsum", "roast", "changfen", "claypot_rice",
    "beef_hotpot", "hotpot", "bbq", "dessert", "noodle", "other",
  ]);
});

test("广东菜和常用口味可以用别名一起搜", () => {
  expect(searchKeys(" 广东 ")).toEqual(expect.arrayContaining([
    "cantonese", "dimsum", "roast", "changfen", "claypot_rice", "beef_hotpot", "wonton", "niuzha",
  ]));
  expect(searchKeys("粤")).toContain("dimsum");
  expect(searchKeys("广式")).toContain("wonton");
  expect(searchKeys(" 烧鹅 ")).toEqual(["roast"]);
  expect(searchKeys("煲仔")).toEqual(["claypot_rice", "soup_pot"]);
  expect(searchKeys("甜品")).toEqual(expect.arrayContaining(["dessert", "cantonese", "icecream"]));
  expect(searchKeys("辣")).toEqual(expect.arrayContaining(["sichuan", "malatang", "hotpot"]));
  expect(searchKeys("面")).toEqual(expect.arrayContaining(["noodle", "wonton", "ramen"]));
});

test("搜索支持忽略大小写的名称和 key，空白还原所有品类", () => {
  expect(searchKeys(" bRuNc ")).toEqual(["brunch"]);
  expect(searchKeys(" BEEF_HOT ")).toEqual(["beef_hotpot"]);
  expect(filterFoodCats("  ")).toBe(CATS);
  expect(filterFoodCats("不存在的品类")).toEqual([]);
});
