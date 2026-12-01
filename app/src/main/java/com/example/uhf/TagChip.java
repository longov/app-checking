package com.example.uhf;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Nhận biết loại chip của thẻ UHF từ TID theo chuẩn EPC Gen2.
 *
 * 32 bit đầu của TID: 8 bit class (E2 = Gen2), 3 bit cờ (XTID, S, F), 9 bit MDID (hãng làm chip),
 * 12 bit TMN (model chip). Ví dụ E2801160: hãng 0x001 (Impinj), model 0x160 (Monza R6).
 * Model chưa có trong bảng thì vẫn hiện tên hãng kèm mã model.
 */
public final class TagChip {

    private static final Map<Integer, String> VENDORS = new HashMap<>();
    private static final Map<Integer, String> MODELS = new HashMap<>();

    static {
        VENDORS.put(0x001, "Impinj");
        VENDORS.put(0x002, "Texas Instruments");
        VENDORS.put(0x003, "Alien");
        VENDORS.put(0x004, "Intelleflex");
        VENDORS.put(0x005, "Atmel");
        VENDORS.put(0x006, "NXP");
        VENDORS.put(0x007, "STMicroelectronics");
        VENDORS.put(0x008, "EP Microelectronics");
        VENDORS.put(0x009, "Motorola");
        VENDORS.put(0x00B, "EM Microelectronic");
        VENDORS.put(0x00C, "Renesas");
        VENDORS.put(0x00F, "Quanray");
        VENDORS.put(0x010, "Fujitsu");
        VENDORS.put(0x015, "ON Semiconductor");
        VENDORS.put(0x017, "Tego");
        VENDORS.put(0x018, "Ceitec");

        model(0x001, 0x093, "Monza 3");
        model(0x001, 0x100, "Monza 4D");
        model(0x001, 0x104, "Monza 4U");
        model(0x001, 0x105, "Monza 4QT");
        model(0x001, 0x10C, "Monza 4E");
        model(0x001, 0x130, "Monza 5");
        model(0x001, 0x160, "Monza R6");
        model(0x001, 0x170, "Monza R6-P");
        model(0x001, 0x190, "M750");
        model(0x001, 0x191, "M730");

        model(0x003, 0x412, "Higgs 3");
        model(0x003, 0x414, "Higgs 4");
        model(0x003, 0x811, "Higgs 9");

        model(0x006, 0x003, "UCODE G2XM");
        model(0x006, 0x004, "UCODE G2XL");
        model(0x006, 0x810, "UCODE 7");
        model(0x006, 0x894, "UCODE 8");
        model(0x006, 0x915, "UCODE 9");
    }

    private TagChip() {
    }

    private static void model(int mdid, int tmn, String name) {
        MODELS.put((mdid << 12) | tmn, name);
    }

    /**
     * @return tên chip để hiện, ví dụ "Impinj Monza R6" hoặc "NXP (model 0x8A1)";
     * null nếu TID rỗng hoặc quá ngắn
     */
    public static String describe(String tid) {
        if (tid == null) {
            return null;
        }
        tid = tid.trim();
        if (tid.length() < 8) {
            return null;
        }
        long head;
        try {
            head = Long.parseLong(tid.substring(0, 8), 16);
        } catch (NumberFormatException e) {
            return null;
        }
        int classId = (int) (head >>> 24);
        if (classId != 0xE2) {
            return String.format(Locale.US, "Không phải chip Gen2 (class 0x%02X)", classId);
        }
        int mdid = (int) ((head >>> 12) & 0x1FF);
        int tmn = (int) (head & 0xFFF);
        String vendor = VENDORS.get(mdid);
        String model = MODELS.get((mdid << 12) | tmn);
        if (vendor == null) {
            return String.format(Locale.US, "Hãng 0x%03X, model 0x%03X", mdid, tmn);
        }
        if (model == null) {
            return String.format(Locale.US, "%s (model 0x%03X)", vendor, tmn);
        }
        return vendor + " " + model;
    }
}
