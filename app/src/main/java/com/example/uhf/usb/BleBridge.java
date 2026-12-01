package com.example.uhf.usb;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Map;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Arrays;
import java.util.UUID;

/**
 * Kết nối với app trên máy tính qua BLE theo chuẩn Nordic UART.
 * Máy quét là peripheral, các characteristic yêu cầu mã hoá nên máy tính phải ghép nối
 * trước khi đọc được thẻ hay gửi được lệnh.
 */
public class BleBridge extends ScannerLink {

    private static final String TAG = "BleBridge";
    private static final UUID SERVICE_UUID = UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e");
    private static final UUID RX_UUID = UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e");
    private static final UUID TX_UUID = UUID.fromString("6e400003-b5a3-f393-e0a9-e50e24dcca9e");
    private static final UUID CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    private static final int DEFAULT_PAYLOAD = 20;
    private static final int ATT_HEADER = 3;
    private static final int MAX_PAYLOAD = 512;
    private static final int MAX_COMMAND_LENGTH = 256;
    private static final int MAX_PENDING_LINES = 1024;
    private static final long RETRY_MS = 10;

    private final Context context;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ArrayDeque<byte[]> pending = new ArrayDeque<>();
    /**
     * Dòng tag chờ gửi, mỗi EPC chỉ giữ dòng mới nhất. BLE chậm hơn tốc độ đọc khi quét lặp: xếp mọi lượt đọc vào
     * một hàng chung làm hàng đợi dồn tới hơn 80 giây và thẻ nào cũng trễ theo. Gộp theo thẻ thì hàng đợi không dài
     * quá số thẻ trong vùng quét và các thẻ được gửi luân phiên.
     */
    private final LinkedHashMap<String, byte[]> pendingTags = new LinkedHashMap<>();
    /** EPC có dòng chờ gửi kèm Reserved. */
    private final HashSet<String> reservedPending = new HashSet<>();
    private final ByteArrayOutputStream command = new ByteArrayOutputStream();
    private BluetoothManager manager;
    private BluetoothGattServer server;
    private BluetoothGattCharacteristic tx;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothDevice subscriber;
    private byte[] unsent;
    private byte[] current;
    private int currentOffset;
    private int payloadSize = DEFAULT_PAYLOAD;
    private boolean sending = false;
    private boolean advertising = false;

    private final AdvertiseCallback advertiseCallback = new AdvertiseCallback() {
        @Override
        public void onStartSuccess(AdvertiseSettings settings) {
            Log.i(TAG, "Đang phát BLE");
        }

        @Override
        public void onStartFailure(int errorCode) {
            advertising = false;
            Log.e(TAG, "Không phát được BLE: " + errorCode);
        }
    };

    private final BluetoothGattServerCallback callback = new BluetoothGattServerCallback() {
        @Override
        public void onServiceAdded(int status, BluetoothGattService service) {
            post(BleBridge.this::startAdvertising);
        }

        @Override
        public void onConnectionStateChange(final BluetoothDevice device, int status, final int newState) {
            post(new Runnable() {
                @Override
                public void run() {
                    if (newState == BluetoothProfile.STATE_CONNECTED) {
                        stopAdvertising();
                    } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                        resetConnection();
                        startAdvertising();
                    }
                }
            });
        }

        @Override
        public void onMtuChanged(BluetoothDevice device, final int mtu) {
            post(new Runnable() {
                @Override
                public void run() {
                    payloadSize = Math.min(mtu - ATT_HEADER, MAX_PAYLOAD);
                }
            });
        }

        @Override
        public void onDescriptorReadRequest(BluetoothDevice device, int requestId, int offset,
                                            BluetoothGattDescriptor descriptor) {
            byte[] value = subscriber != null ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                    : BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE;
            server.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, value);
        }

        @Override
        public void onDescriptorWriteRequest(final BluetoothDevice device, int requestId,
                                             BluetoothGattDescriptor descriptor, boolean preparedWrite,
                                             boolean responseNeeded, int offset, final byte[] value) {
            if (responseNeeded) {
                server.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, null);
            }
            post(new Runnable() {
                @Override
                public void run() {
                    boolean enabled = Arrays.equals(value, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    subscriber = enabled ? device : null;
                    Log.i(TAG, enabled ? "Máy tính đã kết nối BLE" : "Máy tính đã tắt nhận dữ liệu BLE");
                }
            });
        }

        @Override
        public void onCharacteristicWriteRequest(BluetoothDevice device, int requestId,
                                                 BluetoothGattCharacteristic characteristic, boolean preparedWrite,
                                                 boolean responseNeeded, int offset, final byte[] value) {
            if (responseNeeded) {
                server.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, null);
            }
            post(new Runnable() {
                @Override
                public void run() {
                    readCommand(value);
                }
            });
        }

        @Override
        public void onNotificationSent(BluetoothDevice device, int status) {
            post(new Runnable() {
                @Override
                public void run() {
                    sending = false;
                    sendNext();
                }
            });
        }
    };

    public BleBridge(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
    }

    /**
     * Gọi lại được, để bắt đầu phát sau khi người dùng bật Bluetooth.
     */
    public void start() {
        if (server != null || Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
            return;
        }
        manager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null || !adapter.isEnabled() || !adapter.isMultipleAdvertisementSupported()) {
            Log.w(TAG, "Bluetooth chưa sẵn sàng để phát BLE");
            return;
        }
        advertiser = adapter.getBluetoothLeAdvertiser();
        server = manager.openGattServer(context, callback);
        if (advertiser == null || server == null) {
            Log.e(TAG, "Không mở được GATT server");
            stop();
            return;
        }
        server.addService(createService());
    }

    public void stop() {
        stopAdvertising();
        if (server != null) {
            if (subscriber != null) {
                server.cancelConnection(subscriber);
            }
            server.close();
            server = null;
        }
        resetConnection();
    }

    @Override
    public boolean isConnected() {
        return subscriber != null;
    }

    @Override
    protected void sendTagLine(String epc, String line) {
        // Dòng đang chờ có Reserved (đọc được mật khẩu) thì không để lượt đọc thiếu Reserved đè lên:
        // agent cần ít nhất một dòng có Reserved để đối chiếu mật khẩu.
        if (!line.contains("\"reserved\"") && reservedPending.contains(epc)) {
            return;
        }
        if (line.contains("\"reserved\"")) {
            reservedPending.add(epc);
        } else {
            reservedPending.remove(epc);
        }
        // Xoá rồi thêm lại để thẻ vừa đọc xếp cuối, thẻ chờ lâu nhất được gửi trước.
        pendingTags.remove(epc);
        if (pendingTags.size() >= MAX_PENDING_LINES) {
            Log.w(TAG, "Hàng đợi tag BLE đầy, bỏ dòng dữ liệu");
            return;
        }
        pendingTags.put(epc, (line + "\n").getBytes(StandardCharsets.UTF_8));
        sendNext();
    }

    @Override
    protected void sendLine(String line) {
        if (pending.size() >= MAX_PENDING_LINES) {
            Log.w(TAG, "Hàng đợi BLE đầy, bỏ dòng dữ liệu");
            return;
        }
        pending.add((line + "\n").getBytes(StandardCharsets.UTF_8));
        sendNext();
    }

    private BluetoothGattService createService() {
        BluetoothGattService service = new BluetoothGattService(SERVICE_UUID, BluetoothGattService.SERVICE_TYPE_PRIMARY);
        BluetoothGattCharacteristic rx = new BluetoothGattCharacteristic(RX_UUID,
                BluetoothGattCharacteristic.PROPERTY_WRITE, BluetoothGattCharacteristic.PERMISSION_WRITE_ENCRYPTED);
        tx = new BluetoothGattCharacteristic(TX_UUID, BluetoothGattCharacteristic.PROPERTY_NOTIFY, 0);
        tx.addDescriptor(new BluetoothGattDescriptor(CCCD_UUID, BluetoothGattDescriptor.PERMISSION_READ_ENCRYPTED
                | BluetoothGattDescriptor.PERMISSION_WRITE_ENCRYPTED));
        service.addCharacteristic(rx);
        service.addCharacteristic(tx);
        return service;
    }

    private void startAdvertising() {
        if (advertising || server == null || advertiser == null) {
            return;
        }
        advertising = true;
        AdvertiseSettings settings = new AdvertiseSettings.Builder()
                .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                .setConnectable(true)
                .build();
        AdvertiseData data = new AdvertiseData.Builder()
                .addServiceUuid(new ParcelUuid(SERVICE_UUID))
                .build();
        AdvertiseData response = new AdvertiseData.Builder()
                .setIncludeDeviceName(true)
                .build();
        advertiser.startAdvertising(settings, data, response, advertiseCallback);
    }

    private void stopAdvertising() {
        if (advertising && advertiser != null) {
            advertiser.stopAdvertising(advertiseCallback);
        }
        advertising = false;
    }

    private void resetConnection() {
        subscriber = null;
        pending.clear();
        pendingTags.clear();
        reservedPending.clear();
        unsent = null;
        current = null;
        currentOffset = 0;
        sending = false;
        payloadSize = DEFAULT_PAYLOAD;
        command.reset();
    }

    private void readCommand(byte[] value) {
        for (byte item : value) {
            if (item == '\n') {
                final String line = new String(command.toByteArray(), StandardCharsets.UTF_8).trim();
                command.reset();
                if (!line.isEmpty()) {
                    listener.onBridgeCommand(line);
                }
            } else if (command.size() < MAX_COMMAND_LENGTH) {
                command.write(item);
            }
        }
    }

    /**
     * Mỗi lần chỉ gửi một notification, lần sau chờ onNotificationSent.
     * Các dòng được nối liền nhau để tận dụng hết payload, phía nhận tách lại theo \n.
     */
    private void sendNext() {
        if (sending || subscriber == null || server == null) {
            return;
        }
        byte[] chunk = unsent != null ? unsent : takeChunk();
        unsent = null;
        if (chunk.length == 0) {
            return;
        }
        tx.setValue(chunk);
        sending = true;
        if (!server.notifyCharacteristicChanged(subscriber, tx, false)) {
            sending = false;
            unsent = chunk;
            mainHandler.postDelayed(this::sendNext, RETRY_MS);
        }
    }

    private byte[] takeChunk() {
        ByteArrayOutputStream chunk = new ByteArrayOutputStream(payloadSize);
        while (chunk.size() < payloadSize) {
            if (current == null) {
                // Dòng trạng thái, cài đặt, check-in trước; rồi tới dòng tag mới nhất của từng thẻ.
                current = pending.poll();
                if (current == null && !pendingTags.isEmpty()) {
                    Iterator<Map.Entry<String, byte[]>> first = pendingTags.entrySet().iterator();
                    Map.Entry<String, byte[]> entry = first.next();
                    current = entry.getValue();
                    reservedPending.remove(entry.getKey());
                    first.remove();
                }
                currentOffset = 0;
                if (current == null) {
                    break;
                }
            }
            int length = Math.min(payloadSize - chunk.size(), current.length - currentOffset);
            chunk.write(current, currentOffset, length);
            currentOffset += length;
            if (currentOffset == current.length) {
                current = null;
            }
        }
        return chunk.toByteArray();
    }

    private void post(Runnable runnable) {
        mainHandler.post(runnable);
    }
}
