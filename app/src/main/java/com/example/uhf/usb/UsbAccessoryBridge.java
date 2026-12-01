package com.example.uhf.usb;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbAccessory;
import android.hardware.usb.UsbManager;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;

/**
 * Kết nối với app trên máy tính qua Android Open Accessory.
 */
public class UsbAccessoryBridge extends ScannerLink {

    private static final String TAG = "UsbAccessoryBridge";
    private static final String ACTION_USB_PERMISSION = "com.example.uhf.USB_PERMISSION";
    private static final String MANUFACTURER = "Ninety Eight";
    private static final String MODEL = "UHF Bridge";
    private static final int READ_BUFFER_SIZE = 16384;
    private static final int MAX_COMMAND_LENGTH = 256;
    private static final int MAX_PENDING_LINES = 1024;
    private static final String WRITER_STOP = new String("stop");

    private final Context context;
    private final Listener listener;
    private final UsbManager usbManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Connection connection;
    private boolean permissionAsked = false;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            UsbAccessory accessory = intent.getParcelableExtra(UsbManager.EXTRA_ACCESSORY);
            if (ACTION_USB_PERMISSION.equals(intent.getAction())) {
                if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) {
                    open(accessory);
                }
            } else if (UsbManager.ACTION_USB_ACCESSORY_DETACHED.equals(intent.getAction())) {
                permissionAsked = false;
                closeConnection(connection);
            }
        }
    };

    public UsbAccessoryBridge(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
        usbManager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
    }

    public void start() {
        IntentFilter filter = new IntentFilter(ACTION_USB_PERMISSION);
        filter.addAction(UsbManager.ACTION_USB_ACCESSORY_DETACHED);
        context.registerReceiver(receiver, filter);
    }

    public void stop() {
        context.unregisterReceiver(receiver);
        closeConnection(connection);
    }

    /**
     * Mở accessory từ intent USB_ACCESSORY_ATTACHED, hệ thống đã cấp quyền cho intent này.
     */
    public void connect(Intent intent) {
        UsbAccessory accessory = intent == null ? null
                : (UsbAccessory) intent.getParcelableExtra(UsbManager.EXTRA_ACCESSORY);
        if (accessory != null) {
            open(accessory);
        } else {
            connectExisting();
        }
    }

    /**
     * Mở accessory đã cắm sẵn trước khi app chạy.
     */
    public void connectExisting() {
        if (connection != null) {
            return;
        }
        UsbAccessory[] accessories = usbManager.getAccessoryList();
        if (accessories == null) {
            return;
        }
        UsbAccessory accessory = accessories[0];
        if (!MANUFACTURER.equals(accessory.getManufacturer()) || !MODEL.equals(accessory.getModel())) {
            return;
        }
        if (usbManager.hasPermission(accessory)) {
            open(accessory);
        } else if (!permissionAsked) {
            permissionAsked = true;
            Intent intent = new Intent(ACTION_USB_PERMISSION).setPackage(context.getPackageName());
            usbManager.requestPermission(accessory, PendingIntent.getBroadcast(context, 0, intent, 0));
        }
    }

    @Override
    public boolean isConnected() {
        return connection != null;
    }

    @Override
    protected void sendLine(String line) {
        Connection current = connection;
        if (current != null && !current.pendingLines.offer(line)) {
            Log.w(TAG, "Hàng đợi USB đầy, bỏ dòng dữ liệu");
        }
    }

    private void open(UsbAccessory accessory) {
        if (accessory == null || connection != null) {
            return;
        }
        ParcelFileDescriptor descriptor = usbManager.openAccessory(accessory);
        if (descriptor == null) {
            Log.e(TAG, "openAccessory thất bại");
            return;
        }
        connection = new Connection(descriptor);
        connection.start();
        Log.i(TAG, "Đã kết nối USB accessory");
    }

    private void closeConnection(Connection target) {
        if (target == null) {
            return;
        }
        if (connection == target) {
            connection = null;
        }
        target.close();
        Log.i(TAG, "Đã đóng USB accessory");
    }

    private void dispatchCommand(final String command) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                listener.onBridgeCommand(command);
            }
        });
    }

    private class Connection {
        private final ParcelFileDescriptor descriptor;
        private final FileInputStream input;
        private final FileOutputStream output;
        private final BlockingQueue<String> pendingLines = new LinkedBlockingQueue<>(MAX_PENDING_LINES);
        private volatile boolean closed = false;

        Connection(ParcelFileDescriptor descriptor) {
            this.descriptor = descriptor;
            input = new FileInputStream(descriptor.getFileDescriptor());
            output = new FileOutputStream(descriptor.getFileDescriptor());
        }

        void start() {
            startThread("usb-read", new Runnable() {
                @Override
                public void run() {
                    readLoop();
                }
            });
            startThread("usb-write", new Runnable() {
                @Override
                public void run() {
                    writeLoop();
                }
            });
        }

        private void startThread(String name, Runnable runnable) {
            Thread thread = new Thread(runnable, name);
            thread.setDaemon(true);
            thread.start();
        }

        private void readLoop() {
            byte[] buffer = new byte[READ_BUFFER_SIZE];
            ByteArrayOutputStream line = new ByteArrayOutputStream();
            try {
                int count;
                while (!closed && (count = input.read(buffer)) >= 0) {
                    for (int i = 0; i < count; i++) {
                        if (buffer[i] == '\n') {
                            String command = new String(line.toByteArray(), StandardCharsets.UTF_8).trim();
                            line.reset();
                            if (!command.isEmpty()) {
                                dispatchCommand(command);
                            }
                        } else if (line.size() < MAX_COMMAND_LENGTH) {
                            line.write(buffer[i]);
                        }
                    }
                }
            } catch (IOException e) {
                Log.i(TAG, "Dừng đọc USB: " + e.getMessage());
            }
            closeOnMain();
        }

        private void writeLoop() {
            try {
                while (!closed) {
                    String line = pendingLines.take();
                    if (line == WRITER_STOP) {
                        break;
                    }
                    output.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                }
            } catch (IOException e) {
                Log.i(TAG, "Dừng ghi USB: " + e.getMessage());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            closeOnMain();
        }

        private void closeOnMain() {
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    closeConnection(Connection.this);
                }
            });
        }

        void close() {
            if (closed) {
                return;
            }
            closed = true;
            pendingLines.clear();
            pendingLines.offer(WRITER_STOP);
            try {
                descriptor.close();
            } catch (IOException e) {
                Log.e(TAG, "close", e);
            }
        }
    }
}
