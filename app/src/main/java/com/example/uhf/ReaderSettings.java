package com.example.uhf;

import com.rscja.deviceapi.RFIDWithUHFUART;
import com.rscja.deviceapi.entity.Gen2Entity;
import com.rscja.deviceapi.entity.InventoryModeEntity;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Đọc và ghi cài đặt đầu đọc theo lệnh từ server, giống tab Cài đặt trong app.
 * Lệnh: "settings" để đọc hết, "set &lt;key&gt; &lt;giá trị...&gt;" để ghi một cài đặt.
 * Gọi ngoài main thread vì mỗi lệnh SDK chờ module UHF trả lời.
 */
public final class ReaderSettings {

    /** Mã vùng tần số SDK dùng, cùng giá trị với tab Cài đặt. */
    private static final int[] REGIONS = {0x01, 0x02, 0x04, 0x08, 0x16, 0x32, 0x33, 0x34, 0x80};
    private static final String[] INVENTORY = {"epc", "epc_tid", "epc_tid_user"};
    private static final int MIN_POWER = 1;
    private static final int MAX_POWER = 30;
    /** Module UHF đôi khi không trả lời kịp, nhất là ngay sau lệnh khác, nên đọc lỗi thì thử lại. */
    private static final int READ_ATTEMPTS = 3;
    private static final long RETRY_DELAY_MS = 80;

    private interface IntGetter {
        int get();
    }

    private interface Getter<T> {
        T get();
    }

    private ReaderSettings() {
    }

    /** Giá trị đọc không được thì để null. */
    public static JSONObject read(RFIDWithUHFUART reader) throws JSONException {
        JSONObject json = new JSONObject();
        json.put("power", positive(readInt(reader::getPower, 1)));
        json.put("region", positive(readInt(reader::getFrequencyMode, 1)));
        json.put("protocol", atLeastZero(readInt(reader::getProtocol, 0)));
        json.put("rfLink", atLeastZero(readInt(reader::getRFLink, 0)));
        Gen2Entity gen2 = read(reader::getGen2);
        json.put("session", gen2 == null ? JSONObject.NULL : gen2.getQuerySession());
        json.put("target", gen2 == null ? JSONObject.NULL : gen2.getQueryTarget());
        InventoryModeEntity inventory = read(reader::getEPCAndTIDUserMode);
        int mode = inventory == null ? -1 : inventory.getMode();
        json.put("inventory", mode >= 0 && mode < INVENTORY.length ? INVENTORY[mode] : JSONObject.NULL);
        json.put("userOffset", inventory == null ? JSONObject.NULL : inventory.getUserOffset());
        json.put("userLength", inventory == null ? JSONObject.NULL : inventory.getUserLength());
        json.put("fastId", flag(readInt(reader::getFastId, 0)));
        json.put("tagFocus", flag(readInt(reader::getTagFocus, 0)));
        return json;
    }

    /** @param min giá trị nhỏ nhất hợp lệ, nhỏ hơn là đọc lỗi */
    private static int readInt(IntGetter getter, int min) {
        int value = -1;
        for (int attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
            value = getter.get();
            if (value >= min) {
                return value;
            }
            pause();
        }
        return value;
    }

    private static <T> T read(Getter<T> getter) {
        for (int attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
            T value = getter.get();
            if (value != null) {
                return value;
            }
            pause();
        }
        return null;
    }

    private static void pause() {
        try {
            Thread.sleep(RETRY_DELAY_MS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /**
     * @param args phần sau "set ", ví dụ "power 20" hoặc "session 1 0"
     * @return tên cài đặt đã ghi
     * @throws IllegalArgumentException lệnh sai, kèm mã lỗi
     * @throws IllegalStateException module UHF từ chối
     */
    public static String apply(RFIDWithUHFUART reader, String args) {
        String[] parts = args.trim().split("\\s+");
        String key = parts[0];
        boolean ok;
        switch (key) {
            case "power":
                ok = reader.setPower(range(parts, 1, MIN_POWER, MAX_POWER));
                break;
            case "region":
                ok = reader.setFrequencyMode(region(parts));
                break;
            case "protocol":
                ok = reader.setProtocol(range(parts, 1, 0, 3));
                break;
            case "rfLink":
                ok = reader.setRFLink(range(parts, 1, 0, 3));
                break;
            case "session": {
                Gen2Entity gen2 = reader.getGen2();
                if (gen2 == null) {
                    throw new IllegalStateException();
                }
                gen2.setQuerySession(range(parts, 1, 0, 3));
                gen2.setQueryTarget(range(parts, 2, 0, 2));
                ok = reader.setGen2(gen2);
                break;
            }
            case "inventory":
                ok = setInventory(reader, parts);
                break;
            case "fastId":
                ok = reader.setFastID(range(parts, 1, 0, 1) == 1);
                break;
            case "tagFocus":
                ok = reader.setTagFocus(range(parts, 1, 0, 1) == 1);
                break;
            default:
                throw new IllegalArgumentException("unknown_setting");
        }
        if (!ok) {
            throw new IllegalStateException();
        }
        return key;
    }

    private static boolean setInventory(RFIDWithUHFUART reader, String[] parts) {
        String mode = parts.length > 1 ? parts[1] : "";
        switch (mode) {
            case "epc":
                return reader.setEPCMode();
            case "epc_tid":
                return reader.setEPCAndTIDMode();
            case "epc_tid_user":
                return reader.setEPCAndTIDUserMode(range(parts, 2, 0, 255), range(parts, 3, 1, 32));
            default:
                throw new IllegalArgumentException("invalid_setting_value");
        }
    }

    private static int region(String[] parts) {
        int value = range(parts, 1, 0, 0xFF);
        for (int region : REGIONS) {
            if (region == value) {
                return value;
            }
        }
        throw new IllegalArgumentException("invalid_setting_value");
    }

    private static int range(String[] parts, int index, int min, int max) {
        try {
            int value = Integer.parseInt(parts[index]);
            if (value >= min && value <= max) {
                return value;
            }
        } catch (NumberFormatException | ArrayIndexOutOfBoundsException ignored) {
            // Báo lỗi bên dưới.
        }
        throw new IllegalArgumentException("invalid_setting_value");
    }

    private static Object positive(int value) {
        return value > 0 ? value : JSONObject.NULL;
    }

    private static Object atLeastZero(int value) {
        return value >= 0 ? value : JSONObject.NULL;
    }

    private static Object flag(int value) {
        return value < 0 ? JSONObject.NULL : value == 1;
    }
}
