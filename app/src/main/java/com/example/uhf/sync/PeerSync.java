package com.example.uhf.sync;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Đồng bộ điểm danh ngang hàng trong cùng mạng Wi-Fi, không cần Internet hay server.
 *
 * Mỗi máy:
 *  - cứ {@link #BEACON_MS} lại phát UDP broadcast ở cổng {@link #UDP_PORT}: id, tên, cổng TCP, mã dữ liệu (digest);
 *  - mở TCP ở cổng {@link #TCP_PORT}, ai gửi vector (seq lớn nhất theo từng máy) thì trả về các lượt họ còn thiếu;
 *  - thấy máy khác có digest khác mình thì kéo dữ liệu từ máy đó.
 * Hai máy đều kéo của nhau nên dữ liệu lan dần ra cả nhóm, kể cả lượt của máy đã tắt.
 */
public class PeerSync {

    public interface Listener {
        /** Được gọi trên main thread khi dữ liệu hoặc danh sách máy thay đổi. */
        void onSyncChanged();
    }

    public static class Peer {
        public String id;
        public String name;
        public String address;
        public int port;
        public long lastSeen;
        /** Đồng hồ máy kia trừ đồng hồ máy này, mili giây. */
        public long clockOffsetMs;
        long digest;
        long lastPullAt;
        volatile boolean pulling;
        public String lastError;

        public boolean isOnline() {
            return System.currentTimeMillis() - lastSeen < OFFLINE_MS;
        }
    }

    private static final String TAG = "PeerSync";
    private static final String APP = "uhf-sync";
    private static final int VERSION = 1;
    public static final int UDP_PORT = 47811;
    public static final int TCP_PORT = 47812;
    private static final long BEACON_MS = 3000;
    private static final long OFFLINE_MS = 10000;
    private static final long MIN_PULL_GAP_MS = 1500;
    private static final int CONNECT_TIMEOUT_MS = 3000;
    private static final int READ_TIMEOUT_MS = 10000;
    private static final int BATCH = 500;
    private static final String PREFS = "peer_sync";

    private final Context context;
    private final SyncStore store;
    private final String deviceId;
    private volatile String deviceName;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<Listener> listeners = new CopyOnWriteArrayList<>();
    private final Map<String, Peer> peers = new ConcurrentHashMap<>();
    private volatile long myDigest;

    private ScheduledExecutorService scheduler;
    private ExecutorService workers;
    private DatagramSocket udp;
    private ServerSocket server;
    private WifiManager.MulticastLock multicastLock;
    private volatile boolean running;

    public PeerSync(Context context) {
        this.context = context.getApplicationContext();
        this.store = new SyncStore(this.context);
        SharedPreferences prefs = this.context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String id = prefs.getString("device_id", null);
        if (id == null) {
            id = UUID.randomUUID().toString().replace("-", "");
            prefs.edit().putString("device_id", id).apply();
        }
        deviceId = id;
        deviceName = prefs.getString("device_name", Build.MODEL + "-" + id.substring(0, 4).toUpperCase());
    }

    public SyncStore getStore() {
        return store;
    }

    public String getDeviceId() {
        return deviceId;
    }

    public String getDeviceName() {
        return deviceName;
    }

    public void setDeviceName(String name) {
        name = name.trim();
        if (name.isEmpty()) {
            return;
        }
        deviceName = name;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("device_name", name).apply();
        notifyChanged();
    }

    public List<Peer> getPeers() {
        List<Peer> list = new ArrayList<>(peers.values());
        Collections.sort(list, (a, b) -> a.name.compareToIgnoreCase(b.name));
        return list;
    }

    public void addListener(Listener listener) {
        listeners.add(listener);
    }

    public void removeListener(Listener listener) {
        listeners.remove(listener);
    }

    public synchronized void start() {
        if (running) {
            return;
        }
        running = true;
        scheduler = Executors.newSingleThreadScheduledExecutor();
        workers = Executors.newFixedThreadPool(4);
        WifiManager wifi = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            // Một số máy Android lọc bỏ gói broadcast khi không giữ khoá này.
            multicastLock = wifi.createMulticastLock(TAG);
            multicastLock.setReferenceCounted(false);
            multicastLock.acquire();
        }
        workers.execute(new Runnable() {
            @Override
            public void run() {
                myDigest = SyncStore.digest(store.vector());
            }
        });
        startThread("PeerSync-udp", new Runnable() {
            @Override
            public void run() {
                receiveBeacons();
            }
        });
        startThread("PeerSync-tcp", new Runnable() {
            @Override
            public void run() {
                serve();
            }
        });
        scheduler.scheduleWithFixedDelay(new Runnable() {
            @Override
            public void run() {
                sendBeacon();
                notifyChanged();
            }
        }, 500, BEACON_MS, TimeUnit.MILLISECONDS);
    }

    public synchronized void stop() {
        if (!running) {
            return;
        }
        running = false;
        scheduler.shutdownNow();
        workers.shutdownNow();
        closeQuietly(udp);
        if (server != null) {
            try {
                server.close();
            } catch (IOException ignored) {
            }
        }
        if (multicastLock != null && multicastLock.isHeld()) {
            multicastLock.release();
        }
        store.close();
    }

    public interface RecordCallback {
        /** Được gọi trên main thread, event null nếu không lưu được. */
        void onRecorded(SyncStore.Event event);
    }

    /** Lưu một lượt quét thẻ RFID của máy này rồi báo cho các máy khác. Gọi được từ main thread. */
    public void recordLocal(final String epc, final String tid, final String user, final String event, final long time) {
        if (!running) {
            return;
        }
        workers.execute(new Runnable() {
            @Override
            public void run() {
                store.addLocal(deviceId, deviceName, SyncStore.KIND_RFID, epc, tid, user, event, time);
                afterLocalChange();
            }
        });
    }

    /** Lưu lượt quét QR, tự chọn check-in hay check-out theo lượt gần nhất của mã đó. Gọi được từ main thread. */
    public void recordQr(final String code, final RecordCallback callback) {
        if (!running) {
            callback.onRecorded(null);
            return;
        }
        workers.execute(new Runnable() {
            @Override
            public void run() {
                SyncStore.Event event = null;
                try {
                    event = store.addLocalToggle(deviceId, deviceName, SyncStore.KIND_QR, code,
                            System.currentTimeMillis() / 1000);
                    afterLocalChange();
                } catch (RuntimeException e) {
                    Log.e(TAG, "recordQr", e);
                }
                final SyncStore.Event result = event;
                mainHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        callback.onRecorded(result);
                    }
                });
            }
        });
    }

    private void afterLocalChange() {
        myDigest = SyncStore.digest(store.vector());
        sendBeacon();
        notifyChanged();
    }

    // ---------- UDP: tìm nhau ----------

    private void receiveBeacons() {
        try {
            udp = new DatagramSocket(null);
            udp.setReuseAddress(true);
            udp.setBroadcast(true);
            udp.bind(new InetSocketAddress(UDP_PORT));
        } catch (SocketException e) {
            Log.e(TAG, "bind udp", e);
            return;
        }
        byte[] buffer = new byte[2048];
        while (running) {
            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
            try {
                udp.receive(packet);
                onBeacon(new String(packet.getData(), 0, packet.getLength(), "UTF-8"),
                        packet.getAddress().getHostAddress());
            } catch (IOException e) {
                if (running) {
                    Log.w(TAG, "receive", e);
                }
            }
        }
    }

    private void sendBeacon() {
        DatagramSocket socket = udp;
        if (!running || socket == null || socket.isClosed()) {
            return;
        }
        byte[] data;
        try {
            data = new JSONObject()
                    .put("app", APP)
                    .put("v", VERSION)
                    .put("id", deviceId)
                    .put("name", deviceName)
                    .put("port", TCP_PORT)
                    .put("digest", myDigest)
                    .put("now", System.currentTimeMillis())
                    .toString().getBytes("UTF-8");
        } catch (JSONException | IOException e) {
            return;
        }
        for (InetAddress address : broadcastAddresses()) {
            try {
                socket.send(new DatagramPacket(data, data.length, address, UDP_PORT));
            } catch (IOException e) {
                Log.d(TAG, "send beacon " + address + ": " + e.getMessage());
            }
        }
    }

    private void onBeacon(String text, String address) {
        JSONObject json;
        try {
            json = new JSONObject(text);
        } catch (JSONException e) {
            return;
        }
        if (!APP.equals(json.optString("app")) || json.optInt("v") != VERSION) {
            return;
        }
        String id = json.optString("id");
        if (id.isEmpty() || id.equals(deviceId)) {
            return;
        }
        Peer peer = peers.get(id);
        boolean isNew = peer == null;
        if (isNew) {
            peer = new Peer();
            peer.id = id;
            peers.put(id, peer);
        }
        long now = System.currentTimeMillis();
        peer.name = json.optString("name", id.substring(0, 4));
        peer.address = address;
        peer.port = json.optInt("port", TCP_PORT);
        peer.lastSeen = now;
        peer.digest = json.optLong("digest");
        peer.clockOffsetMs = json.optLong("now", now) - now;
        if (isNew) {
            notifyChanged();
        }
        if (peer.digest != myDigest && !peer.pulling && now - peer.lastPullAt >= MIN_PULL_GAP_MS) {
            pull(peer);
        }
    }

    // ---------- TCP: trao đổi dữ liệu ----------

    private void pull(final Peer peer) {
        peer.pulling = true;
        peer.lastPullAt = System.currentTimeMillis();
        try {
            workers.execute(new Runnable() {
                @Override
                public void run() {
                    try {
                        int added;
                        do {
                            added = pullOnce(peer);
                        } while (added >= BATCH && running);
                        peer.lastError = null;
                    } catch (IOException | JSONException e) {
                        peer.lastError = e.getMessage();
                        Log.w(TAG, "pull from " + peer.name + ": " + e.getMessage());
                    } finally {
                        peer.pulling = false;
                    }
                }
            });
        } catch (RuntimeException e) {
            peer.pulling = false;
        }
    }

    /** @return số lượt máy kia gửi về */
    private int pullOnce(Peer peer) throws IOException, JSONException {
        Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(peer.address, peer.port), CONNECT_TIMEOUT_MS);
            socket.setSoTimeout(READ_TIMEOUT_MS);
            BufferedWriter out = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), "UTF-8"));
            JSONObject vector = new JSONObject();
            for (Map.Entry<String, Long> entry : store.vector().entrySet()) {
                vector.put(entry.getKey(), entry.getValue());
            }
            out.write(new JSONObject()
                    .put("app", APP)
                    .put("v", VERSION)
                    .put("id", deviceId)
                    .put("vector", vector)
                    .put("limit", BATCH)
                    .toString());
            out.write('\n');
            out.flush();

            BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), "UTF-8"));
            List<SyncStore.Event> events = new ArrayList<>();
            String line;
            while ((line = in.readLine()) != null) {
                if (!line.isEmpty()) {
                    events.add(SyncStore.Event.fromJson(new JSONObject(line)));
                }
            }
            int added = store.insertRemote(events);
            if (added > 0) {
                myDigest = SyncStore.digest(store.vector());
                Log.i(TAG, "pulled " + added + " from " + peer.name);
                // Báo ngay để các máy khác kéo tiếp dữ liệu vừa nhận.
                sendBeacon();
                notifyChanged();
            }
            return events.size();
        } finally {
            closeQuietly(socket);
        }
    }

    private void serve() {
        try {
            server = new ServerSocket();
            server.setReuseAddress(true);
            server.bind(new InetSocketAddress(TCP_PORT));
        } catch (IOException e) {
            Log.e(TAG, "bind tcp", e);
            return;
        }
        while (running) {
            final Socket socket;
            try {
                socket = server.accept();
            } catch (IOException e) {
                if (running) {
                    Log.w(TAG, "accept", e);
                }
                continue;
            }
            try {
                workers.execute(new Runnable() {
                    @Override
                    public void run() {
                        answer(socket);
                    }
                });
            } catch (RuntimeException e) {
                closeQuietly(socket);
            }
        }
    }

    private void answer(Socket socket) {
        try {
            socket.setSoTimeout(READ_TIMEOUT_MS);
            BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), "UTF-8"));
            String line = in.readLine();
            if (line == null) {
                return;
            }
            JSONObject request = new JSONObject(line);
            if (!APP.equals(request.optString("app")) || request.optInt("v") != VERSION) {
                return;
            }
            Map<String, Long> theirs = new HashMap<>();
            JSONObject vector = request.optJSONObject("vector");
            if (vector != null) {
                Iterator<String> keys = vector.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    theirs.put(key, vector.getLong(key));
                }
            }
            int limit = Math.max(1, Math.min(BATCH, request.optInt("limit", BATCH)));
            BufferedWriter out = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), "UTF-8"));
            for (SyncStore.Event e : store.missingFor(theirs, limit)) {
                out.write(e.toJson().toString());
                out.write('\n');
            }
            out.flush();
        } catch (IOException | JSONException e) {
            Log.w(TAG, "answer", e);
        } finally {
            closeQuietly(socket);
        }
    }

    // ---------- Tiện ích ----------

    /** Địa chỉ broadcast của mọi mạng IPv4 đang bật, gồm cả hotspot do chính máy này phát. */
    private static Set<InetAddress> broadcastAddresses() {
        Set<InetAddress> result = new LinkedHashSet<>();
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
                NetworkInterface ni = interfaces.nextElement();
                if (!ni.isUp() || ni.isLoopback()) {
                    continue;
                }
                for (InterfaceAddress address : ni.getInterfaceAddresses()) {
                    if (address.getAddress() instanceof Inet4Address && address.getBroadcast() != null) {
                        result.add(address.getBroadcast());
                    }
                }
            }
        } catch (SocketException e) {
            Log.w(TAG, "interfaces", e);
        }
        try {
            result.add(InetAddress.getByName("255.255.255.255"));
        } catch (IOException ignored) {
        }
        return result;
    }

    private void notifyChanged() {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                for (Listener listener : listeners) {
                    listener.onSyncChanged();
                }
            }
        });
    }

    private static void startThread(String name, Runnable runnable) {
        Thread thread = new Thread(runnable, name);
        thread.setDaemon(true);
        thread.start();
    }

    private static void closeQuietly(java.io.Closeable closeable) {
        if (closeable == null) {
            return;
        }
        try {
            closeable.close();
        } catch (IOException ignored) {
        }
    }

    private static void closeQuietly(DatagramSocket socket) {
        if (socket != null) {
            socket.close();
        }
    }
}
