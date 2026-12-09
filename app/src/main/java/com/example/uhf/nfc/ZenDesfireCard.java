package com.example.uhf.nfc;

import android.nfc.Tag;
import android.nfc.tech.IsoDep;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Ghi và đọc ID thẻ MIFARE DESFire theo layout Zen (port từ tools/react-native-nfc-v2, luồng initHeaderCard).
 *
 * <ul>
 *   <li>App NDEF 000001 (ISO D2760000850101): file CC 01 (E103) và file NDEF 02 (E104, 256 byte) chứa link công khai.</li>
 *   <li>App Zen C99801: file info 01 (128 byte, 36 byte đầu là UUID chữ thường, còn lại 0), file ẩn A/B 02, 03 (backup, 512 byte).</li>
 * </ul>
 * Mọi file tạo với quyền tự do (EE EE) và truyền thô: không cần xác thực DESFire, ai cũng sửa được.
 */
public final class ZenDesfireCard {

    public static final String DEFAULT_LINK = "https://profile.zencard.io";

    // Lệnh DESFire native.
    private static final int GET_VERSION = 0x60;
    private static final int SELECT_APPLICATION = 0x5A;
    private static final int GET_APPLICATION_IDS = 0x6A;
    private static final int GET_FILE_IDS = 0x6F;
    private static final int CREATE_APPLICATION = 0xCA;
    private static final int CREATE_STANDARD_DATA_FILE = 0xCD;
    private static final int CREATE_BACKUP_DATA_FILE = 0xCB;
    private static final int READ_DATA = 0xBD;
    private static final int WRITE_DATA = 0x3D;
    private static final int ADDITIONAL_FRAME = 0xAF;

    // Layout.
    private static final String NDEF_APP_AID = "010000";
    private static final byte[] NDEF_APP_AID_CMD = {0x00, 0x00, 0x01};
    private static final byte[] NDEF_ISO_AID = {(byte) 0xD2, 0x76, 0x00, 0x00, (byte) 0x85, 0x01, 0x01};
    private static final int NDEF_APP_ISO_FILE_ID = 0xE110;
    private static final int NDEF_CC_FILE = 0x01;
    private static final int NDEF_DATA_FILE = 0x02;
    private static final int NDEF_CC_ISO_FILE = 0xE103;
    private static final int NDEF_DATA_ISO_FILE = 0xE104;
    private static final int NDEF_CC_SIZE = 15;
    private static final int NDEF_DATA_SIZE = 256;

    private static final String ZEN_APP_AID = "C99801";
    private static final byte[] ZEN_APP_AID_CMD = {0x01, (byte) 0x98, (byte) 0xC9};
    private static final byte[] PICC_AID_CMD = {0x00, 0x00, 0x00};
    private static final int INFO_FILE = 0x01;
    private static final int HIDDEN_A_FILE = 0x02;
    private static final int HIDDEN_B_FILE = 0x03;
    private static final int INFO_SIZE = 128;
    private static final int HIDDEN_SIZE = 512;
    private static final int CARD_ID_BYTES = 36;
    private static final byte[] FREE_ACCESS = {(byte) 0xEE, (byte) 0xEE};
    private static final int PLAIN = 0x00;

    /** Báo tiến độ (0-100) và thông điệp cho giao diện. */
    public interface Progress {
        void onProgress(int percent, String message);
    }

    /** Lỗi khi làm việc với thẻ, code ngắn để hiển thị. */
    public static final class CardException extends Exception {
        public final String code;

        public CardException(String code, String message) {
            super(message);
            this.code = code;
        }

        public CardException(String code, String message, Throwable cause) {
            super(message, cause);
            this.code = code;
        }
    }

    /** Kết quả đọc/ghi. cardId null là thẻ chưa có ID (chưa khởi tạo layout Zen). */
    public static final class Result {
        public String uid;
        public String cardId;
        public String link;
        public boolean hasZenApp;
        public boolean hasNdefApp;
        public boolean createdZenApp;
        public final List<String> createdFiles = new ArrayList<>();
    }

    private final Tag tag;
    private final IsoDep isoDep;

    public ZenDesfireCard(Tag tag, IsoDep isoDep) {
        this.tag = tag;
        this.isoDep = isoDep;
    }

    // ---------- ID ----------

    /** Chuẩn hoá cardId: bỏ khoảng trắng, chữ thường; null nếu không phải UUID 36 ký tự. */
    public static String normalizeCardId(String value) {
        if (value == null) return null;
        String id = value.trim().toLowerCase(Locale.US);
        if (id.length() != CARD_ID_BYTES) return null;
        try {
            UUID.fromString(id);
        } catch (IllegalArgumentException e) {
            return null;
        }
        return id.getBytes(StandardCharsets.US_ASCII).length == CARD_ID_BYTES ? id : null;
    }

    // ---------- Ghi (initHeaderCard) ----------

    /**
     * Tạo layout nếu thiếu (app NDEF + link, app Zen + file) rồi ghi cardId vào file info, đọc lại để kiểm tra.
     * Ghi đè cardId cũ nếu thẻ đã có.
     */
    public Result writeCardId(String rawCardId, String rawLink, Progress progress) throws CardException {
        String cardId = normalizeCardId(rawCardId);
        if (cardId == null) throw new CardException("INVALID_DATA", "cardId phải là UUID 36 ký tự");
        String link = rawLink == null || rawLink.trim().isEmpty() || rawLink.trim().equals("0") ? DEFAULT_LINK : rawLink.trim();
        byte[] ndefMessage = encodeUriMessage(link);

        Result result = new Result();
        result.uid = hex(tag.getId());

        progress.onProgress(18, "Đang kiểm tra thông tin DESFire. Giữ nguyên thẻ.");
        sendNative(GET_VERSION, new byte[0]);
        progress.onProgress(30, "Đang đọc danh sách application trên thẻ.");
        List<String> appIds = readApplicationIds();
        result.hasNdefApp = appIds.contains(NDEF_APP_AID);
        result.hasZenApp = appIds.contains(ZEN_APP_AID);

        // NDEF: link công khai.
        if (!result.hasNdefApp) {
            progress.onProgress(38, "Đang tạo vùng NDEF public link. Giữ nguyên thẻ.");
            selectQuietly(PICC_AID_CMD);
            try {
                sendNative(CREATE_APPLICATION, concat(NDEF_APP_AID_CMD, new byte[]{0x0F, 0x21}, le16(NDEF_APP_ISO_FILE_ID), NDEF_ISO_AID));
            } catch (CardException e) {
                throw new CardException("WRITE_ERROR", "Tạo app NDEF thất bại: " + e.getMessage(), e);
            }
        }
        select(NDEF_APP_AID_CMD, "NDEF");
        Set<Integer> ndefFiles = fileIds();
        if (!ndefFiles.contains(NDEF_CC_FILE)) {
            progress.onProgress(42, "Đang tạo file NDEF trên thẻ. Giữ nguyên thẻ.");
            createStandardFileIso(NDEF_CC_FILE, NDEF_CC_ISO_FILE, NDEF_CC_SIZE);
            result.createdFiles.add("ndefCC");
        }
        if (!ndefFiles.contains(NDEF_DATA_FILE)) {
            progress.onProgress(46, "Đang tạo file NDEF trên thẻ. Giữ nguyên thẻ.");
            createStandardFileIso(NDEF_DATA_FILE, NDEF_DATA_ISO_FILE, NDEF_DATA_SIZE);
            result.createdFiles.add("ndefData");
        }
        progress.onProgress(48, "Đang ghi link vào vùng NDEF. Không di chuyển thẻ.");
        writeData(NDEF_CC_FILE, 0, ndefCcFile());
        writeNdefMessageSafely(ndefMessage);
        progress.onProgress(54, "Đang kiểm tra lại link vừa ghi.");
        byte[] expected = concat(new byte[]{(byte) (ndefMessage.length >>> 8), (byte) ndefMessage.length}, ndefMessage);
        if (!Arrays.equals(readData(NDEF_DATA_FILE, 0, expected.length), expected)) {
            throw new CardException("WRITE_ERROR", "Kiểm tra NDEF thất bại: dữ liệu đọc lại không khớp");
        }

        // Zen: app + file.
        if (!result.hasZenApp) {
            progress.onProgress(65, "Đang tạo Zen application. Giữ nguyên thẻ.");
            selectQuietly(PICC_AID_CMD);
            try {
                sendNative(CREATE_APPLICATION, concat(ZEN_APP_AID_CMD, new byte[]{0x0F, 0x03}));
            } catch (CardException e) {
                throw new CardException("WRITE_ERROR",
                        "Tạo app Zen thất bại (91AE/919D: thẻ yêu cầu xác thực PICC trước khi tạo app): " + e.getMessage(), e);
            }
            result.createdZenApp = true;
        }
        progress.onProgress(70, "Đang chọn Zen application.");
        select(ZEN_APP_AID_CMD, "Zen");
        Set<Integer> zenFiles = fileIds();
        if (!zenFiles.contains(INFO_FILE)) {
            progress.onProgress(72, "Đang tạo file layout trên thẻ. Giữ nguyên thẻ.");
            createFile(CREATE_STANDARD_DATA_FILE, INFO_FILE, INFO_SIZE);
            result.createdFiles.add("info");
        }
        if (!zenFiles.contains(HIDDEN_A_FILE)) {
            progress.onProgress(77, "Đang tạo file layout trên thẻ. Giữ nguyên thẻ.");
            createFile(CREATE_BACKUP_DATA_FILE, HIDDEN_A_FILE, HIDDEN_SIZE);
            result.createdFiles.add("hiddenA");
        }
        if (!zenFiles.contains(HIDDEN_B_FILE)) {
            progress.onProgress(82, "Đang tạo file layout trên thẻ. Giữ nguyên thẻ.");
            createFile(CREATE_BACKUP_DATA_FILE, HIDDEN_B_FILE, HIDDEN_SIZE);
            result.createdFiles.add("hiddenB");
        }

        progress.onProgress(86, "Đang ghi ID vào file info. Không di chuyển thẻ.");
        writeData(INFO_FILE, 0, encodeInfo(cardId));
        progress.onProgress(90, "Đang kiểm tra lại ID vừa ghi. Giữ nguyên thẻ.");
        String written = decodeInfo(readData(INFO_FILE, 0, INFO_SIZE));
        if (!cardId.equals(written)) {
            throw new CardException("WRITE_ERROR", "Kiểm tra ID thất bại: đọc lại " + written + ", cần " + cardId);
        }

        progress.onProgress(94, "Đang kiểm tra lại layout vừa tạo.");
        if (!fileIds().containsAll(Arrays.asList(INFO_FILE, HIDDEN_A_FILE, HIDDEN_B_FILE))) {
            throw new CardException("WRITE_ERROR", "Kiểm tra layout thất bại: thiếu file Zen");
        }
        result.hasZenApp = true;
        result.hasNdefApp = true;
        result.cardId = written;
        result.link = link;
        return result;
    }

    // ---------- Đọc ----------

    /** Đọc ID (file info) và link NDEF. Thẻ chưa khởi tạo thì cardId/link null. */
    public Result read(Progress progress) throws CardException {
        Result result = new Result();
        result.uid = hex(tag.getId());
        progress.onProgress(20, "Đang kiểm tra thông tin DESFire. Giữ nguyên thẻ.");
        sendNative(GET_VERSION, new byte[0]);
        progress.onProgress(40, "Đang đọc danh sách application trên thẻ.");
        List<String> appIds = readApplicationIds();
        result.hasNdefApp = appIds.contains(NDEF_APP_AID);
        result.hasZenApp = appIds.contains(ZEN_APP_AID);
        if (result.hasZenApp) {
            progress.onProgress(60, "Đang đọc file info.");
            select(ZEN_APP_AID_CMD, "Zen");
            result.cardId = decodeInfo(readData(INFO_FILE, 0, INFO_SIZE));
        }
        if (result.hasNdefApp) {
            progress.onProgress(80, "Đang đọc link NDEF.");
            select(NDEF_APP_AID_CMD, "NDEF");
            byte[] bytes = readData(NDEF_DATA_FILE, 0, NDEF_DATA_SIZE);
            if (bytes.length >= 2) {
                int length = ((bytes[0] & 0xFF) << 8) | (bytes[1] & 0xFF);
                if (length > 0 && 2 + length <= bytes.length) {
                    result.link = decodeUriMessage(Arrays.copyOfRange(bytes, 2, 2 + length));
                }
            }
        }
        return result;
    }

    // ---------- Codec ----------

    private static byte[] encodeInfo(String cardId) {
        byte[] out = new byte[INFO_SIZE];
        System.arraycopy(cardId.getBytes(StandardCharsets.US_ASCII), 0, out, 0, CARD_ID_BYTES);
        return out;
    }

    /** null nếu file info trống (toàn 0). */
    private static String decodeInfo(byte[] bytes) throws CardException {
        if (bytes.length < INFO_SIZE) throw new CardException("READ_ERROR", "File info quá ngắn");
        boolean empty = true;
        for (int i = 0; i < INFO_SIZE; i++) {
            if (bytes[i] != 0) {
                empty = false;
                break;
            }
        }
        if (empty) return null;
        String id = normalizeCardId(new String(bytes, 0, CARD_ID_BYTES, StandardCharsets.US_ASCII));
        if (id == null) throw new CardException("INVALID_DATA", "File info không chứa UUID 36 ký tự hợp lệ");
        for (int i = CARD_ID_BYTES; i < INFO_SIZE; i++) {
            if (bytes[i] != 0) throw new CardException("INVALID_DATA", "File info có dữ liệu lạ sau cardId");
        }
        return id;
    }

    static byte[] encodeUriMessage(String url) throws CardException {
        String lower = url.toLowerCase(Locale.US);
        int prefix;
        String body;
        if (lower.startsWith("https://www.")) {
            prefix = 0x02;
            body = url.substring(12);
        } else if (lower.startsWith("http://www.")) {
            prefix = 0x01;
            body = url.substring(11);
        } else if (lower.startsWith("https://")) {
            prefix = 0x04;
            body = url.substring(8);
        } else if (lower.startsWith("http://")) {
            prefix = 0x03;
            body = url.substring(7);
        } else {
            prefix = 0x00;
            body = url;
        }
        byte[] payload = concat(new byte[]{(byte) prefix}, body.getBytes(StandardCharsets.UTF_8));
        if (payload.length > 255) throw new CardException("INVALID_DATA", "Link quá dài");
        byte[] message = concat(new byte[]{(byte) 0xD1, 0x01, (byte) payload.length, 0x55}, payload);
        if (message.length > NDEF_DATA_SIZE - 2) throw new CardException("INVALID_DATA", "Link quá dài so với file NDEF");
        return message;
    }

    static String decodeUriMessage(byte[] message) {
        if (message.length < 5) return null;
        int header = message[0] & 0xFF;
        if ((header & 0x10) == 0 || (header & 0x07) != 0x01) return null;
        if ((message[1] & 0xFF) != 1 || (message[3] & 0xFF) != 0x55) return null;
        int payloadLength = message[2] & 0xFF;
        if (payloadLength == 0 || 4 + payloadLength > message.length) return null;
        int prefix = message[4] & 0xFF;
        String body = new String(message, 5, payloadLength - 1, StandardCharsets.UTF_8);
        switch (prefix) {
            case 0x01:
                return "http://www." + body;
            case 0x02:
                return "https://www." + body;
            case 0x03:
                return "http://" + body;
            case 0x04:
                return "https://" + body;
            default:
                return body;
        }
    }

    private static byte[] ndefCcFile() {
        return new byte[]{
                0x00, 0x0F, // CCLEN
                0x20,       // phiên bản mapping 2.0
                0x00, 0x3B, // MLe
                0x00, 0x34, // MLc
                0x04, 0x06, // TLV điều khiển file NDEF
                (byte) 0xE1, 0x04,
                (byte) (NDEF_DATA_SIZE >>> 8), (byte) NDEF_DATA_SIZE,
                0x00,       // đọc tự do
                0x00,       // ghi tự do
        };
    }

    // ---------- File IO ----------

    private void writeNdefMessageSafely(byte[] message) throws CardException {
        // NLEN = 0 trong lúc ghi để đầu đọc khác không thấy message dở dang.
        writeData(NDEF_DATA_FILE, 0, new byte[]{0x00, 0x00});
        writeData(NDEF_DATA_FILE, 2, message);
        writeData(NDEF_DATA_FILE, 0, new byte[]{(byte) (message.length >>> 8), (byte) message.length});
    }

    private void createStandardFileIso(int fileId, int isoFileId, int size) throws CardException {
        sendNative(CREATE_STANDARD_DATA_FILE, concat(new byte[]{(byte) fileId}, le16(isoFileId), new byte[]{PLAIN}, FREE_ACCESS, le24(size)));
    }

    private void createFile(int command, int fileId, int size) throws CardException {
        sendNative(command, concat(new byte[]{(byte) fileId, PLAIN}, FREE_ACCESS, le24(size)));
    }

    private byte[] readData(int fileId, int offset, int length) throws CardException {
        return sendNative(READ_DATA, concat(new byte[]{(byte) fileId}, le24(offset), le24(length)));
    }

    private void writeData(int fileId, int offset, byte[] bytes) throws CardException {
        int cursor = 0;
        while (cursor < bytes.length) {
            int end = Math.min(bytes.length, cursor + 16);
            byte[] chunk = Arrays.copyOfRange(bytes, cursor, end);
            sendNative(WRITE_DATA, concat(new byte[]{(byte) fileId}, le24(offset + cursor), le24(chunk.length), chunk));
            cursor = end;
        }
    }

    private Set<Integer> fileIds() throws CardException {
        Set<Integer> ids = new HashSet<>();
        try {
            for (byte b : sendNative(GET_FILE_IDS, new byte[0])) ids.add(b & 0xFF);
        } catch (CardException e) {
            if (e.getMessage() == null || !e.getMessage().contains("91F0")) throw e;
        }
        return ids;
    }

    private List<String> readApplicationIds() throws CardException {
        selectQuietly(PICC_AID_CMD);
        byte[] data = sendNative(GET_APPLICATION_IDS, new byte[0]);
        List<String> ids = new ArrayList<>();
        for (int i = 0; i + 2 < data.length; i += 3) {
            ids.add(String.format(Locale.US, "%02X%02X%02X", data[i + 2] & 0xFF, data[i + 1] & 0xFF, data[i] & 0xFF));
        }
        return ids;
    }

    private void select(byte[] aid, String name) throws CardException {
        try {
            sendNative(SELECT_APPLICATION, aid);
        } catch (CardException e) {
            throw new CardException("WRITE_ERROR", "Chọn app " + name + " thất bại: " + e.getMessage(), e);
        }
    }

    private void selectQuietly(byte[] aid) {
        try {
            sendNative(SELECT_APPLICATION, aid);
        } catch (CardException ignored) {
        }
    }

    // ---------- Transport: lệnh native DESFire gói trong APDU ISO (CLA 90) ----------

    private byte[] sendNative(int ins, byte[] data) throws CardException {
        int[] status = new int[2];
        byte[] frame = transceive(ins, data, status);
        if (status[0] != 0x91) {
            throw new CardException("DESFIRE_STATUS_ERROR", String.format(Locale.US,
                    "Lệnh 0x%02X trả trạng thái %02X%02X (thẻ không phải DESFire?)", ins, status[0], status[1]));
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(frame, 0, frame.length);
        int frames = 0;
        while (status[1] == ADDITIONAL_FRAME) {
            if (++frames > 8) throw new CardException("READ_ERROR", "Quá nhiều frame bổ sung");
            frame = transceive(ADDITIONAL_FRAME, new byte[0], status);
            if (status[0] != 0x91) {
                throw new CardException("DESFIRE_STATUS_ERROR", String.format(Locale.US, "Frame bổ sung trả %02X%02X", status[0], status[1]));
            }
            out.write(frame, 0, frame.length);
        }
        if (status[1] != 0x00) {
            throw new CardException("DESFIRE_STATUS_ERROR", String.format(Locale.US,
                    "Lệnh 0x%02X thất bại, trạng thái %02X%02X", ins, status[0], status[1]));
        }
        return out.toByteArray();
    }

    private byte[] transceive(int ins, byte[] data, int[] status) throws CardException {
        byte[] apdu = data.length == 0
                ? new byte[]{(byte) 0x90, (byte) ins, 0x00, 0x00, 0x00}
                : concat(new byte[]{(byte) 0x90, (byte) ins, 0x00, 0x00, (byte) data.length}, data, new byte[]{0x00});
        byte[] response;
        try {
            response = isoDep.transceive(apdu);
        } catch (IOException e) {
            throw new CardException("TAG_LOST", "Mất kết nối thẻ (giữ thẻ yên cho đến khi xong): " + e.getMessage(), e);
        }
        if (response == null || response.length < 2) throw new CardException("READ_ERROR", "Phản hồi APDU thiếu status word");
        status[0] = response[response.length - 2] & 0xFF;
        status[1] = response[response.length - 1] & 0xFF;
        return Arrays.copyOfRange(response, 0, response.length - 2);
    }

    // ---------- Byte helpers ----------

    private static byte[] le16(int value) {
        return new byte[]{(byte) value, (byte) (value >>> 8)};
    }

    private static byte[] le24(int value) {
        return new byte[]{(byte) value, (byte) (value >>> 8), (byte) (value >>> 16)};
    }

    private static byte[] concat(byte[]... arrays) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (byte[] a : arrays) out.write(a, 0, a.length);
        return out.toByteArray();
    }

    public static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02X", b & 0xFF));
        return sb.toString();
    }
}
