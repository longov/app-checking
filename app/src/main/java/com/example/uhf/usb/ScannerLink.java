package com.example.uhf.usb;

import android.util.Log;

import com.example.uhf.CheckInProcessor;

import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Kênh nối với app trên máy tính.
 * Dữ liệu gửi đi và lệnh nhận về đều là từng dòng văn bản kết thúc bằng \n.
 */
public abstract class ScannerLink {

    public interface Listener {
        /**
         * Được gọi trên main thread.
         */
        void onBridgeCommand(String command);
    }

    private static final String TAG = "ScannerLink";

    public abstract boolean isConnected();

    /**
     * @param line một dòng JSON, chưa có \n
     */
    protected abstract void sendLine(String line);

    /**
     * Dòng tag của một thẻ. Kênh chậm (BLE) được phép chỉ giữ dòng mới nhất của mỗi thẻ thay vì xếp hàng mọi lượt đọc.
     *
     * @param epc khoá gộp
     */
    protected void sendTagLine(String epc, String line) {
        sendLine(line);
    }

    /**
     * @param reserved vùng Reserved đọc kèm khi quét (kill + access password, hex), null nếu không đọc.
     *                 Agent trên máy tính chỉ hiện trường này, không chuyển lên server.
     */
    public void sendTag(String epc, String tid, String user, String rssi, int count, String reserved) {
        if (!isConnected()) {
            return;
        }
        try {
            JSONObject json = new JSONObject();
            json.put("type", "tag");
            json.put("epc", epc);
            json.put("tid", tid);
            json.put("user", user);
            json.put("rssi", parseRssi(rssi));
            json.put("count", count);
            if (reserved != null && !reserved.isEmpty()) {
                json.put("reserved", reserved);
            }
            json.put("time", formatTime(new Date()));
            sendTagLine(epc, json.toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendTag", e);
        }
    }

    public void sendStatus(boolean scanning) {
        if (!isConnected()) {
            return;
        }
        try {
            sendLine(new JSONObject().put("type", "status").put("scanning", scanning).toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendStatus", e);
        }
    }

    public void sendCheckIn(CheckInProcessor.Result result) {
        if (!isConnected()) {
            return;
        }
        try {
            JSONObject json = new JSONObject();
            json.put("epc", result.epc);
            if (result.isSuccess()) {
                json.put("type", result.event);
                json.put("time", formatTime(new Date(result.time * 1000)));
            } else {
                json.put("type", "checkin_error");
                json.put("error", result.error);
                json.put("code", result.errorCode);
            }
            sendLine(json.toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendCheckIn", e);
        }
    }

    /**
     * @param changed cài đặt vừa ghi thành công, null nếu chỉ đọc
     */
    public void sendSettings(JSONObject settings, String changed) {
        if (!isConnected()) {
            return;
        }
        try {
            JSONObject json = new JSONObject().put("type", "settings").put("settings", settings);
            if (changed != null) {
                json.put("changed", changed);
            }
            sendLine(json.toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendSettings", e);
        }
    }

    /**
     * Kết quả đọc/ghi Reserved cho tab Mật khẩu thẻ. reserved là mật khẩu: agent chỉ hiện, không chuyển lên server.
     */
    /**
     * @param op     read, write, lock hoặc unlock
     * @param locked sau lock/unlock: vùng Reserved đang khoá đọc không, null nếu không rõ (không đọc được thẻ)
     */
    public void sendReservedResult(String op, String tid, boolean ok, String error, String reserved, int errCode, Boolean locked) {
        if (!isConnected()) {
            return;
        }
        try {
            JSONObject json = new JSONObject();
            json.put("type", "reserved_result");
            json.put("op", op);
            if (locked != null) {
                json.put("locked", locked.booleanValue());
            }
            json.put("tid", tid);
            json.put("ok", ok);
            if (error != null) {
                json.put("error", error);
            }
            json.put("reserved", reserved == null ? "" : reserved);
            if (errCode != 0) {
                json.put("err_code", errCode);
            }
            sendLine(json.toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendReservedResult", e);
        }
    }

    /**
     * Kết quả ghi EPC theo TID cho tab Mật khẩu thẻ, gửi chung kiểu reserved_result với op "epc".
     *
     * @param epc EPC đọc lại sau khi ghi, rỗng nếu không đọc được
     */
    public void sendEpcResult(String tid, boolean ok, String error, String epc, int errCode) {
        if (!isConnected()) {
            return;
        }
        try {
            JSONObject json = new JSONObject();
            json.put("type", "reserved_result");
            json.put("op", "epc");
            json.put("tid", tid);
            json.put("ok", ok);
            if (error != null) {
                json.put("error", error);
            }
            json.put("reserved", "");
            json.put("epc", epc == null ? "" : epc);
            if (errCode != 0) {
                json.put("err_code", errCode);
            }
            sendLine(json.toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendEpcResult", e);
        }
    }

    /**
     * Kết quả ghi cardId vào chip NFC theo lệnh "nfc write CARD_ID".
     *
     * @param error cancelled, timeout, tag_lost, write_failed…; null khi ok
     */
    public void sendNfcResult(String cardId, boolean ok, String uid, String error, String message) {
        if (!isConnected()) {
            return;
        }
        try {
            JSONObject json = new JSONObject();
            json.put("type", "nfc_result");
            json.put("card_id", cardId);
            json.put("ok", ok);
            if (uid != null) {
                json.put("uid", uid);
            }
            if (error != null) {
                json.put("error", error);
            }
            if (message != null) {
                json.put("message", message);
            }
            sendLine(json.toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendNfcResult", e);
        }
    }

    public void sendSettingsError(String key, String error) {
        if (!isConnected()) {
            return;
        }
        try {
            sendLine(new JSONObject().put("type", "settings_error").put("key", key).put("error", error).toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendSettingsError", e);
        }
    }

    public void sendError(String message) {
        if (!isConnected()) {
            return;
        }
        try {
            sendLine(new JSONObject().put("type", "error").put("message", message).toString());
        } catch (JSONException e) {
            Log.e(TAG, "sendError", e);
        }
    }

    // SDK định dạng RSSI theo locale của máy nên có thể dùng dấu phẩy, ví dụ -62,90.
    private static Object parseRssi(String rssi) {
        if (rssi == null) {
            return JSONObject.NULL;
        }
        try {
            return Double.valueOf(rssi.trim().replace(',', '.'));
        } catch (NumberFormatException e) {
            return JSONObject.NULL;
        }
    }

    private static String formatTime(Date date) {
        String time = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US).format(date);
        return time.substring(0, time.length() - 2) + ":" + time.substring(time.length() - 2);
    }
}
