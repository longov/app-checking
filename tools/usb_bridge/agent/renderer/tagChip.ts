/**
 * Tên chip từ TID theo chuẩn EPC Gen2, cùng bảng với TagChip.java của app Android.
 * 32 bit đầu: 8 bit class (E2), 3 bit cờ, 9 bit MDID (hãng), 12 bit TMN (model).
 */
const VENDORS: Record<number, string> = {
  0x001: "Impinj",
  0x002: "Texas Instruments",
  0x003: "Alien",
  0x004: "Intelleflex",
  0x005: "Atmel",
  0x006: "NXP",
  0x007: "STMicroelectronics",
  0x008: "EP Microelectronics",
  0x009: "Motorola",
  0x00b: "EM Microelectronic",
  0x00c: "Renesas",
  0x00f: "Quanray",
  0x010: "Fujitsu",
  0x015: "ON Semiconductor",
  0x017: "Tego",
  0x018: "Ceitec",
};

const MODELS: Record<string, string> = {
  "1:093": "Monza 3",
  "1:100": "Monza 4D",
  "1:104": "Monza 4U",
  "1:105": "Monza 4QT",
  "1:10c": "Monza 4E",
  "1:130": "Monza 5",
  "1:160": "Monza R6",
  "1:170": "Monza R6-P",
  "1:190": "M750",
  "1:191": "M730",
  "3:412": "Higgs 3",
  "3:414": "Higgs 4",
  "3:811": "Higgs 9",
  "6:003": "UCODE G2XM",
  "6:004": "UCODE G2XL",
  "6:810": "UCODE 7",
  "6:894": "UCODE 8",
  "6:915": "UCODE 9",
};

/** @returns ví dụ "Alien Higgs 3", "Impinj (0x1B0)"; null nếu TID trống hoặc không phải Gen2. */
export function chipName(tid: string): string | null {
  if (!/^[0-9a-f]{8}/i.test(tid)) return null;
  const head = parseInt(tid.slice(0, 8), 16);
  if (head >>> 24 !== 0xe2) return null;
  const mdid = (head >>> 12) & 0x1ff;
  const tmn = head & 0xfff;
  const vendor = VENDORS[mdid];
  const tmnHex = tmn.toString(16).padStart(3, "0");
  if (!vendor) return `0x${mdid.toString(16).toUpperCase()} / 0x${tmnHex.toUpperCase()}`;
  const model = MODELS[`${mdid}:${tmnHex}`];
  return model ? `${vendor} ${model}` : `${vendor} (0x${tmnHex.toUpperCase()})`;
}
