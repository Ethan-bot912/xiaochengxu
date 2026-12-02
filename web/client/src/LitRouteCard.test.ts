import { describe, expect, test } from "bun:test";
import { buildLitRouteNodes, pickNextWishCity } from "./LitRouteCard";

type Rec = { id: number; city: string; prov: string; createdAt?: number };

const provOf = (city: string, fallbackProv?: string) => fallbackProv ?? city;

describe("buildLitRouteNodes", () => {
  test("空库：shops 和 wishlist 都为空时返回空数组", () => {
    expect(buildLitRouteNodes([], [], provOf)).toEqual([]);
  });

  test("纯吃过：按最近记录排序，count 正确", () => {
    const shops: Rec[] = [
      { id: 1, city: "广州", prov: "guangdong", createdAt: 100 },
      { id: 2, city: "深圳", prov: "guangdong", createdAt: 300 },
      { id: 3, city: "深圳", prov: "guangdong", createdAt: 200 },
    ];
    const nodes = buildLitRouteNodes(shops, [], provOf);
    expect(nodes.map((n) => n.city)).toEqual(["深圳", "广州"]);
    expect(nodes[0]).toMatchObject({ city: "深圳", prov: "guangdong", litCount: 2, wishCount: 0, status: "lit" });
    expect(nodes[1]).toMatchObject({ city: "广州", litCount: 1, status: "lit" });
  });

  test("吃过+想吃混合：吃过的城市排前面，想吃未打卡城市补在后面", () => {
    const shops: Rec[] = [{ id: 1, city: "广州", prov: "guangdong", createdAt: 100 }];
    const wishlist: Rec[] = [
      { id: 2, city: "长沙", prov: "hunan", createdAt: 50 },
      { id: 3, city: "广州", prov: "guangdong", createdAt: 60 }, // 已吃过城市的想吃记录，不应重复出现
    ];
    const nodes = buildLitRouteNodes(shops, wishlist, provOf);
    expect(nodes.map((n) => n.city)).toEqual(["广州", "长沙"]);
    expect(nodes[0]).toMatchObject({ city: "广州", litCount: 1, wishCount: 1, status: "lit" });
    expect(nodes[1]).toMatchObject({ city: "长沙", litCount: 0, wishCount: 1, status: "wish" });
  });

  test("超过 5 个节点时只精选前 5 个（吃过优先，再按想吃补齐）", () => {
    const shops: Rec[] = [
      { id: 1, city: "A", prov: "p", createdAt: 10 },
      { id: 2, city: "B", prov: "p", createdAt: 20 },
      { id: 3, city: "C", prov: "p", createdAt: 30 },
    ];
    const wishlist: Rec[] = [
      { id: 4, city: "D", prov: "p", createdAt: 40 },
      { id: 5, city: "E", prov: "p", createdAt: 50 },
      { id: 6, city: "F", prov: "p", createdAt: 60 },
    ];
    const nodes = buildLitRouteNodes(shops, wishlist, provOf);
    expect(nodes.length).toBe(5);
    // 吃过的三个必须都在（按最近排序 C,B,A），想吃按最近排序补 2 个（F,E）
    expect(nodes.map((n) => n.city)).toEqual(["C", "B", "A", "F", "E"]);
  });

  test("只有想吃、没有吃过的城市", () => {
    const wishlist: Rec[] = [
      { id: 1, city: "汕头", prov: "guangdong", createdAt: 10 },
      { id: 2, city: "佛山", prov: "guangdong", createdAt: 20 },
    ];
    const nodes = buildLitRouteNodes([], wishlist, provOf);
    expect(nodes.every((n) => n.status === "wish")).toBe(true);
    expect(nodes.map((n) => n.city)).toEqual(["佛山", "汕头"]);
  });

  test("同一城市即使同时出现在 shops 和 wishlist，也只生成一个节点", () => {
    const shops: Rec[] = [{ id: 1, city: "深圳", prov: "guangdong", createdAt: 10 }];
    const wishlist: Rec[] = [{ id: 2, city: "深圳", prov: "guangdong", createdAt: 20 }];
    const nodes = buildLitRouteNodes(shops, wishlist, provOf);
    expect(nodes.length).toBe(1);
    expect(nodes[0]).toMatchObject({ city: "深圳", status: "lit", litCount: 1, wishCount: 1 });
  });
});

describe("pickNextWishCity", () => {
  test("空库返回空数组", () => {
    expect(pickNextWishCity([], [])).toEqual([]);
  });

  test("只有想吃清单时，按最近加入排序返回全部", () => {
    const wishlist: Rec[] = [
      { id: 1, city: "广州", prov: "guangdong", createdAt: 10 },
      { id: 2, city: "深圳", prov: "guangdong", createdAt: 30 },
      { id: 3, city: "佛山", prov: "guangdong", createdAt: 20 },
    ];
    expect(pickNextWishCity([], wishlist)).toEqual(["深圳", "佛山", "广州"]);
  });

  test("想吃城市已经转为吃过后，应从候选中剔除（回退到其余想吃城市）", () => {
    const shops: Rec[] = [{ id: 1, city: "广州", prov: "guangdong", createdAt: 100 }];
    const wishlist: Rec[] = [
      { id: 2, city: "广州", prov: "guangdong", createdAt: 10 },
      { id: 3, city: "深圳", prov: "guangdong", createdAt: 20 },
    ];
    expect(pickNextWishCity(shops, wishlist)).toEqual(["深圳"]);
  });

  test("想吃清单全部转为吃过后，返回空数组（供组件回退到兜底文案）", () => {
    const shops: Rec[] = [
      { id: 1, city: "广州", prov: "guangdong", createdAt: 100 },
      { id: 2, city: "深圳", prov: "guangdong", createdAt: 200 },
    ];
    const wishlist: Rec[] = [
      { id: 3, city: "广州", prov: "guangdong", createdAt: 10 },
      { id: 4, city: "深圳", prov: "guangdong", createdAt: 20 },
    ];
    expect(pickNextWishCity(shops, wishlist)).toEqual([]);
  });

  test("重复想吃同一城市多次，只去重取最近一次的时间排序", () => {
    const wishlist: Rec[] = [
      { id: 1, city: "长沙", prov: "hunan", createdAt: 10 },
      { id: 2, city: "长沙", prov: "hunan", createdAt: 50 },
      { id: 3, city: "汕头", prov: "guangdong", createdAt: 30 },
    ];
    expect(pickNextWishCity([], wishlist)).toEqual(["长沙", "汕头"]);
  });
});
