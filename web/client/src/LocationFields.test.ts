import { expect, test } from "bun:test";
import { addressCityStatus, filterCityChoices, mergeLocatedCity } from "./LocationFields";

test("离线选城支持省市联合过滤，并包含地图没有标点的已知城市", () => {
  expect(filterCityChoices("")).toHaveLength(32);
  expect(filterCityChoices("广东 深圳").map(({ key, cities }) => [key, cities]))
    .toEqual([["guangdong", ["深圳"]]]);
  expect(filterCityChoices("湘西").map(({ key, cities }) => [key, cities]))
    .toEqual([["hunan", ["湘西"]]]);
});

test("搜直辖市区名可以找到直辖市，选城仍只填入市名", () => {
  expect(filterCityChoices("浦东新区").map(({ key, cities }) => [key, cities]))
    .toEqual([["shanghai", ["上海"]]]);
  expect(filterCityChoices("查不到这个城")).toEqual([]);
});

test("定位延迟回包只改城市，保留等待时修改的名称和地址", async () => {
  const location = Promise.withResolvers<string>();
  let place = { name: "旧店名", city: "杭州", address: "旧地址", province: "zhejiang" };
  const response = location.promise.then((city) => mergeLocatedCity(place, city, 0, 0));

  place = { ...place, name: "刚输入的店名", address: "刚输入的地址" };
  location.resolve("深圳");

  expect(await response).toEqual({ name: "刚输入的店名", city: "深圳", address: "刚输入的地址", province: "guangdong" });
});

test("定位等待期间改过城市，回包不会覆盖手动选择", async () => {
  const location = Promise.withResolvers<string>();
  let revision = 0;
  const requestedRevision = revision;
  let place = { name: "小馆", city: "杭州", address: "龙井路8号", province: "zhejiang" };
  const response = location.promise.then((city) => mergeLocatedCity(place, city, requestedRevision, revision));

  place = { ...place, city: "长沙", province: "hunan" };
  revision++;
  location.resolve("深圳");

  expect(await response).toBeUndefined();
});

test("手填改城沿用地址原城市，改回原城或清空地址后收起提示", () => {
  let place = { city: "杭州市", address: "文三路8号" };
  let original = "";
  const typeCity = (city: string) => {
    original = addressCityStatus(original, place).originalCity;
    place = { ...place, city };
    return addressCityStatus(original, place);
  };

  expect(typeCity("")).toEqual({ originalCity: "杭州", needsReview: false });
  expect(typeCity("深")).toEqual({ originalCity: "杭州", needsReview: true });
  expect(typeCity("深圳市")).toEqual({ originalCity: "杭州", needsReview: true });
  expect(typeCity("杭州")).toEqual({ originalCity: "杭州", needsReview: false });
  expect(typeCity("长沙").needsReview).toBe(true);
  place = { ...place, address: "" };
  expect(addressCityStatus(original, place)).toEqual({ originalCity: "", needsReview: false });
});
