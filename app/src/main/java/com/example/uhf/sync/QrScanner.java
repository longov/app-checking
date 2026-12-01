package com.example.uhf.sync;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.rscja.barcode.BarcodeDecoder;
import com.rscja.barcode.BarcodeFactory;
import com.rscja.deviceapi.entity.BarcodeEntity;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Quét QR bằng đầu đọc 2D có sẵn trên máy (SDK Chainway).
 * Mở đầu đọc lần đầu mất khoảng 1 giây nên làm trên luồng riêng, mở một lần rồi giữ tới khi {@link #close()}.
 */
public class QrScanner {

    public interface Listener {
        /** Được gọi trên main thread với nội dung mã đã bỏ khoảng trắng hai đầu. */
        void onQrScanned(String code);

        /** Được gọi trên main thread: "open_failed", "start_failed", "timeout", "decode_failed", "cooldown". */
        void onQrError(String error);
    }

    private static final String TAG = "QrScanner";
    private static final int TIMEOUT_S = 5;
    /** Cùng một mã trong khoảng này chỉ tính một lần, giống thẻ RFID. */
    private static final long COOLDOWN_MS = 30000;

    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Map<String, Long> nextAllowedTime = new HashMap<>();
    private BarcodeDecoder decoder;
    private volatile Listener listener;
    private volatile boolean scanning;

    public QrScanner(Context context) {
        this.context = context.getApplicationContext();
    }

    public void setListener(Listener listener) {
        this.listener = listener;
    }

    public boolean isScanning() {
        return scanning;
    }

    /** Bắt đầu một lần quét, tự dừng khi đọc được mã hoặc hết {@link #TIMEOUT_S} giây. Gọi lại khi đang quét thì dừng. */
    public void scan() {
        if (scanning) {
            stopScan();
            return;
        }
        scanning = true;
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (!ensureOpen()) {
                    finish(null, "open_failed");
                    return;
                }
                if (!decoder.startScan()) {
                    finish(null, "start_failed");
                }
            }
        });
    }

    public void stopScan() {
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (decoder != null) {
                    decoder.stopScan();
                }
                scanning = false;
            }
        });
    }

    public void close() {
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (decoder != null) {
                    decoder.stopScan();
                    decoder.close();
                    decoder = null;
                }
            }
        });
        executor.shutdown();
    }

    private boolean ensureOpen() {
        if (decoder != null && decoder.isOpen()) {
            return true;
        }
        try {
            decoder = BarcodeFactory.getInstance().getBarcodeDecoder();
            if (decoder == null || !decoder.open(context)) {
                Log.e(TAG, "open failed");
                return false;
            }
            decoder.setTimeOut(TIMEOUT_S);
            decoder.setDecodeCallback(new BarcodeDecoder.DecodeCallback() {
                @Override
                public void onDecodeComplete(BarcodeEntity entity) {
                    onDecoded(entity);
                }
            });
            return true;
        } catch (RuntimeException e) {
            Log.e(TAG, "open", e);
            return false;
        }
    }

    private void onDecoded(BarcodeEntity entity) {
        if (entity.getResultCode() == BarcodeDecoder.DECODE_CANCEL) {
            finish(null, null);
        } else if (entity.getResultCode() == BarcodeDecoder.DECODE_TIMEOUT) {
            finish(null, "timeout");
        } else if (entity.getResultCode() != BarcodeDecoder.DECODE_SUCCESS
                || entity.getBarcodeData() == null || entity.getBarcodeData().trim().isEmpty()) {
            finish(null, "decode_failed");
        } else {
            finish(entity.getBarcodeData().trim(), null);
        }
    }

    private void finish(final String code, final String error) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                scanning = false;
                Listener l = listener;
                if (l == null) {
                    return;
                }
                if (code != null) {
                    Long nextAllowed = nextAllowedTime.get(code);
                    long now = System.currentTimeMillis();
                    if (nextAllowed != null && now < nextAllowed) {
                        l.onQrError("cooldown");
                        return;
                    }
                    nextAllowedTime.put(code, now + COOLDOWN_MS);
                    l.onQrScanned(code);
                } else if (error != null) {
                    l.onQrError(error);
                }
            }
        });
    }
}
