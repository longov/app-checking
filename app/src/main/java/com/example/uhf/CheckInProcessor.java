package com.example.uhf;

import android.os.Handler;
import android.os.Looper;

import com.rscja.deviceapi.RFIDWithUHFUART;
import com.rscja.deviceapi.interfaces.IUHF;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Ghi trạng thái check-in/check-out vào 3 word đầu của vùng USER:
 * word 0 là trạng thái, word 1-2 là thời gian Unix tính bằng giây.
 */
public class CheckInProcessor {

    public interface Listener {
        /**
         * Được gọi trên main thread sau khi xử lý xong một thẻ.
         */
        void onCheckInResult(Result result);
    }

    public static class Result {
        public String epc;
        /** TID của thẻ, null nếu không đọc được. */
        public String tid;
        /** Vùng USER sau khi ghi (trạng thái + thời gian), null nếu thất bại. */
        public String user;
        /** "checkin", "checkout" hoặc null nếu thất bại. */
        public String event;
        /** Unix giây, chỉ có ý nghĩa khi thành công. */
        public long time;
        /** "read_failed", "user_memory_in_use", "write_failed", "verify_failed" hoặc null nếu thành công. */
        public String error;
        public int errorCode;

        public boolean isSuccess() {
            return error == null;
        }
    }

    private static final String ACCESS_PASSWORD = "00000000";
    private static final String STATE_EMPTY = "0000";
    private static final String STATE_CHECK_IN = "0001";
    private static final String STATE_CHECK_OUT = "0002";
    private static final int USER_PTR = 0;
    private static final int USER_WORDS = 3;
    private static final int EPC_FILTER_PTR_BITS = 32;
    private static final long COOLDOWN_MS = 30000;
    private static final long RETRY_MS = 3000;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Map<String, Long> nextAllowedTime = new HashMap<>();
    private final Listener listener;
    private boolean busy = false;

    public CheckInProcessor(Listener listener) {
        this.listener = listener;
    }

    public boolean isBusy() {
        return busy;
    }

    /**
     * Gọi trên main thread cho mỗi lần đọc được thẻ.
     * Việc quét đang chạy sẽ bị dừng, listener quyết định có quét tiếp hay không.
     */
    public void onTag(final RFIDWithUHFUART reader, final String epc) {
        onTag(reader, epc, null);
    }

    /**
     * @param tid TID đã có từ lúc quét, null hoặc rỗng thì đọc lại từ thẻ
     */
    public void onTag(final RFIDWithUHFUART reader, final String epc, final String tid) {
        Long nextAllowed = nextAllowedTime.get(epc);
        if (busy || (nextAllowed != null && System.currentTimeMillis() < nextAllowed)) {
            return;
        }
        busy = true;
        executor.execute(new Runnable() {
            @Override
            public void run() {
                reader.stopInventory();
                final Result result = process(reader, epc);
                if (result.isSuccess()) {
                    result.tid = tid != null && !tid.isEmpty() ? tid : readTid(reader, epc);
                }
                mainHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        busy = false;
                        long delay = result.isSuccess() ? COOLDOWN_MS : RETRY_MS;
                        nextAllowedTime.put(epc, System.currentTimeMillis() + delay);
                        listener.onCheckInResult(result);
                    }
                });
            }
        });
    }

    private Result process(RFIDWithUHFUART reader, String epc) {
        Result result = new Result();
        result.epc = epc;
        String current = read(reader, epc);
        if (current == null || current.length() < 4) {
            return fail(result, "read_failed", reader);
        }
        String state = current.substring(0, 4);
        if (!state.equals(STATE_EMPTY) && !state.equals(STATE_CHECK_IN) && !state.equals(STATE_CHECK_OUT)) {
            result.error = "user_memory_in_use";
            return result;
        }
        boolean checkOut = state.equals(STATE_CHECK_IN);
        long time = System.currentTimeMillis() / 1000;
        String data = (checkOut ? STATE_CHECK_OUT : STATE_CHECK_IN) + String.format(Locale.US, "%08X", time);
        boolean written = reader.writeData(ACCESS_PASSWORD, IUHF.Bank_EPC, EPC_FILTER_PTR_BITS,
                filterBits(epc), epc, IUHF.Bank_USER, USER_PTR, USER_WORDS, data);
        // Lệnh ghi có thể báo lỗi dù dữ liệu đã vào thẻ, nên kết quả dựa vào lần đọc lại.
        if (!data.equalsIgnoreCase(read(reader, epc))) {
            result.errorCode = reader.getErrCode();
            result.error = written ? "verify_failed" : "write_failed";
            return result;
        }
        result.user = data.toUpperCase(Locale.US);
        result.event = checkOut ? "checkout" : "checkin";
        result.time = time;
        return result;
    }

    private String read(RFIDWithUHFUART reader, String epc) {
        return reader.readData(ACCESS_PASSWORD, IUHF.Bank_EPC, EPC_FILTER_PTR_BITS,
                filterBits(epc), epc, IUHF.Bank_USER, USER_PTR, USER_WORDS);
    }

    /** TID thường dài 6 word, một số chip chỉ có 4. */
    private String readTid(RFIDWithUHFUART reader, String epc) {
        for (int words : new int[]{6, 4}) {
            String tid = reader.readData(ACCESS_PASSWORD, IUHF.Bank_EPC, EPC_FILTER_PTR_BITS,
                    filterBits(epc), epc, IUHF.Bank_TID, 0, words);
            if (tid != null && !tid.isEmpty()) {
                return tid.toUpperCase(Locale.US);
            }
        }
        return null;
    }

    private static int filterBits(String epc) {
        return epc.length() * 4;
    }

    private static Result fail(Result result, String error, RFIDWithUHFUART reader) {
        result.error = error;
        result.errorCode = reader.getErrCode();
        return result;
    }
}
