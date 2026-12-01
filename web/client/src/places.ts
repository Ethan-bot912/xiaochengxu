export type PlaceResult = {
  name: string;
  city: string;
  district: string;
  address: string;
  subtitle: string;
};

const MUNICIPALITY = /^(北京|上海|天津|重庆)市?/u;
const AUTONOMOUS_REGION = /^(内蒙古自治区|广西壮族自治区|西藏自治区|宁夏回族自治区|新疆维吾尔自治区)/u;
const CITY_PREFIX = /^(?:神农架林区|(?:(?![区县旗])\p{Script=Han}){2,22}?(?:自治州|地区|市|盟)(?!区))/u;
const ADDRESS_PREFIX = /^(?:中国(?:大陆)?[\s,，·]*)?/u;
const DISTRICT = /^([\p{Script=Han}]{1,12}?(?:自治县|新区|林区|矿区|特区|区|县|旗|市))/u;
const SEPARATOR = /^[\s,，、·:：-]+/u;
const SHORT_PROVINCE = /^(河北|山西|内蒙古|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|广西|海南|四川|贵州|云南|西藏|陕西|甘肃|青海|宁夏|新疆)[\s,，·]*/u;
const AUTONOMOUS_SUFFIX = /(?:土家族|傈僳族|景颇族|哈尼族|朝鲜族|布依族|柯尔克孜|哈萨克|蒙古|回族|藏族|羌族|苗族|侗族|白族|彝族|傣族|壮族)+自治州$/u;
const CITY_ALIASES = new Map([
  ["兴安", "兴安盟"], ["锡林郭勒", "锡林郭勒盟"], ["阿拉善", "阿拉善盟"],
  ["博尔塔拉", "博州"], ["巴音郭楞", "巴州"], ["克孜勒苏", "克州"],
]);

export function normalizeCity(value: string): string {
  const name = value.trim().replace(/^臺/u, "台");
  if (name === "海南藏族自治州") return "海南州";
  if (name === "神农架林区") return "神农架";
  const city = name.replace(AUTONOMOUS_SUFFIX, "").replace(/(自治州|地区|市|盟)$/u, "");
  if (/(区|县|旗|街道|镇|乡|路|号)$/u.test(city) && !["景德镇", "萍乡", "新乡"].includes(city)) return "";
  return CITY_ALIASES.get(city) ?? city;
}

function addressParts(raw: string, cityHint: string, knownCities: readonly string[]) {
  let text = raw.trim().replace(ADDRESS_PREFIX, "");
  text = text.replace(AUTONOMOUS_REGION, "").replace(/^[\p{Script=Han}]{2,3}省/u, "").replace(SEPARATOR, "");
  const withoutShortProvince = text.replace(SHORT_PROVINCE, "");
  if (withoutShortProvince !== text && (CITY_PREFIX.test(withoutShortProvince)
    || knownCities.some((city) => withoutShortProvince.startsWith(city)))) text = withoutShortProvince;
  const explicit = text.match(MUNICIPALITY) ?? text.match(CITY_PREFIX);
  const hint = normalizeCity(cityHint);
  const cityName = knownCities.find((city) => text.startsWith(city));
  const prefix = explicit?.[0] ?? cityName;
  const city = prefix ? normalizeCity(prefix) : hint;
  const address = (prefix ? text.slice(prefix.length) : text).replace(SEPARATOR, "").trim();
  return { city, district: address.match(DISTRICT)?.[0] ?? "", address };
}

const NAME_LABEL = /^(?:店名|名称|商户|商家|店铺|地点|舞房|POI)\s*[:：]\s*/iu;
const ADDRESS_LABEL = /^(?:详细)?(?:地址|位置)\s*[:：]\s*/u;
const CITY_LABEL = /^城市\s*[:：]\s*/u;
const SHARE_CUE = /打开|查看|复制|分享|点击|快来|一起去|推荐|高德地图|大众点评/u;
const ADDRESS_CUE = /(?:省|市|区|县|街道|路|街|巷|号|大厦|广场|商场|楼|乡|镇)/u;

export function parsePlaceShare(raw: string, knownCities: readonly string[], fallbackCity = ""): PlaceResult | null {
  const clean = raw.replace(/https?:\/\/[^\s<>《》【】「」]+/giu, "");
  const lines = clean.replace(/([^\n])\s*((?:详细)?(?:地址|位置|城市)\s*[:：])/gu, "$1\n$2")
    .split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  const quoted = clean.match(/[【「『“]([^】」』”\n]+)[】」』”]/u)?.[1];
  const labeledName = lines.find((line) => NAME_LABEL.test(line))?.replace(NAME_LABEL, "");
  const nameLine = lines.find((line) => !ADDRESS_LABEL.test(line) && !CITY_LABEL.test(line) && !SHARE_CUE.test(line));
  const name = (labeledName ?? (quoted && !SHARE_CUE.test(quoted) ? quoted : nameLine) ?? "")
    .replace(/^[\s【「『“《]+|[\s】」』”》]+$/gu, "").trim();
  const labeledCity = lines.find((line) => CITY_LABEL.test(line))?.replace(CITY_LABEL, "");
  const fullAddress = lines.find((line) => ADDRESS_LABEL.test(line))?.replace(ADDRESS_LABEL, "")
    ?? lines.find((line) => line !== nameLine && !NAME_LABEL.test(line) && !CITY_LABEL.test(line)
      && !SHARE_CUE.test(line) && ADDRESS_CUE.test(line));
  if (!name || !fullAddress || name === fullAddress) return null;
  const parts = addressParts(fullAddress, labeledCity || fallbackCity, knownCities);
  if (!parts.address) return null;
  return { name, ...parts, subtitle: [parts.city, parts.address].filter(Boolean).join(" · ") };
}
