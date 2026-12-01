import { expect, test } from "bun:test";
import { normalizeCity, parsePlaceShare } from "./places";

const cities = ["深圳", "杭州", "成都", "上海", "吉林"];

test("高德分享里的地级市和详细街道分别保留", () => {
  expect(parsePlaceShare("【海岸茶铺（海岸城店）】\n地址：广东省深圳市南山区文心五路33号\n打开高德地图 https://surl.amap.com/example", cities)).toEqual({
    name: "海岸茶铺（海岸城店）", city: "深圳", district: "南山区",
    address: "南山区文心五路33号", subtitle: "深圳 · 南山区文心五路33号",
  });
});

test("点评分享里的直辖市和新区分别保留", () => {
  expect(parsePlaceShare("我在大众点评发现了「一口小馆」\n地址：上海市浦东新区世纪大道100号\n快来看看 https://m.dianping.com/shop/example", cities)).toEqual({
    name: "一口小馆", city: "上海", district: "浦东新区",
    address: "浦东新区世纪大道100号", subtitle: "上海 · 浦东新区世纪大道100号",
  });
});

test("区县地址可以借用城市提示，短链接不会生成地点", () => {
  const districtOnly = "店名：小面店\n地址：武侯区橙子路8号";
  expect(parsePlaceShare(districtOnly, cities)?.city).toBe("");
  expect(parsePlaceShare(districtOnly, cities, "成都市")?.city).toBe("成都");
  expect(parsePlaceShare("快来看 https://surl.amap.com/example", cities)).toBeNull();
});

test("市、地区和自治州规范成短名，区不会当成市", () => {
  expect(normalizeCity(" 杭州市 ")).toBe("杭州");
  expect(normalizeCity("阿里地区")).toBe("阿里");
  expect(normalizeCity("大理白族自治州")).toBe("大理");
  expect(normalizeCity("恩施土家族苗族自治州")).toBe("恩施");
  expect(normalizeCity("南山区")).toBe("");
  expect(parsePlaceShare("舞房：小橙\n地址：浙江省杭州，西湖区黄龙路1号", cities)).toMatchObject({ city: "杭州", address: "西湖区黄龙路1号" });
  expect(parsePlaceShare("店名：小馆\n地址：吉林省吉林市船营区北京路1号", cities)?.city).toBe("吉林");
  expect(parsePlaceShare("店名：小馆\n地址：广东深圳南山区文心五路33号", cities)?.city).toBe("深圳");
});

test("地图短名与正式行政区名命中同一个城市", () => {
  expect(normalizeCity("兴安盟")).toBe("兴安盟");
  expect(normalizeCity("博尔塔拉蒙古自治州")).toBe("博州");
  expect(normalizeCity("巴音郭楞蒙古自治州")).toBe("巴州");
  expect(normalizeCity("克孜勒苏柯尔克孜自治州")).toBe("克州");
  expect(normalizeCity("海南藏族自治州")).toBe("海南州");
  expect(normalizeCity("臺北市")).toBe("台北");
  expect(["景德镇市", "萍乡", "新乡市"].map(normalizeCity)).toEqual(["景德镇", "萍乡", "新乡"]);
  expect(parsePlaceShare("店名：山里小吃\n地址：湖北省神农架林区松柏镇1号", cities)).toMatchObject({
    city: "神农架", address: "松柏镇1号",
  });
});
