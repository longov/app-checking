package com.example.uhf.sync;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.zip.CRC32;

/**
 * Nhật ký điểm danh chỉ thêm, không sửa, không xoá.
 * Mỗi lượt có khoá (origin, seq): origin là máy tạo ra lượt đó, seq tăng dần từ 1 trên máy đó.
 * Vì khoá không bao giờ trùng giữa các máy nên gộp dữ liệu chỉ là lấy hợp, nhận lại bao nhiêu lần cũng không sai.
 */
public class SyncStore extends SQLiteOpenHelper {

    public static class Event {
        public String origin;
        public long seq;
        public String originName;
        /** "rfid": epc là EPC của thẻ. "qr": epc là nội dung mã QR. */
        public String kind = KIND_RFID;
        /** EPC của thẻ hoặc nội dung mã QR, tuỳ kind. */
        public String epc;
        /** TID của thẻ RFID, null với QR hoặc khi không đọc được. */
        public String tid;
        /** Dữ liệu vùng USER của thẻ RFID lúc check-in, null với QR. */
        public String user;
        /** "checkin" hoặc "checkout". */
        public String event;
        /** Unix giây theo đồng hồ của máy tạo ra lượt này. */
        public long time;

        JSONObject toJson() throws JSONException {
            return new JSONObject()
                    .put("origin", origin)
                    .put("seq", seq)
                    .put("name", originName)
                    .put("kind", kind)
                    .put("epc", epc)
                    .put("tid", tid == null ? JSONObject.NULL : tid)
                    .put("user", user == null ? JSONObject.NULL : user)
                    .put("event", event)
                    .put("time", time);
        }

        static Event fromJson(JSONObject json) throws JSONException {
            Event e = new Event();
            e.origin = json.getString("origin");
            e.seq = json.getLong("seq");
            e.originName = json.optString("name", "");
            e.kind = json.optString("kind", KIND_RFID);
            e.epc = json.getString("epc");
            e.tid = json.isNull("tid") ? null : json.optString("tid", null);
            e.user = json.isNull("user") ? null : json.optString("user", null);
            e.event = json.getString("event");
            e.time = json.getLong("time");
            return e;
        }
    }

    public static final String KIND_RFID = "rfid";
    public static final String KIND_QR = "qr";
    public static final String CHECK_IN = "checkin";
    public static final String CHECK_OUT = "checkout";

    private static final String DB_NAME = "peer_sync.db";
    private static final int DB_VERSION = 3;

    public SyncStore(Context context) {
        super(context.getApplicationContext(), DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE events ("
                + "origin TEXT NOT NULL,"
                + "seq INTEGER NOT NULL,"
                + "origin_name TEXT,"
                + "kind TEXT NOT NULL DEFAULT 'rfid',"
                + "epc TEXT NOT NULL,"
                + "tid TEXT,"
                + "user TEXT,"
                + "event TEXT NOT NULL,"
                + "time INTEGER NOT NULL,"
                + "PRIMARY KEY (origin, seq))");
        db.execSQL("CREATE INDEX events_time ON events (time)");
        db.execSQL("CREATE INDEX events_subject ON events (kind, epc, time)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE events ADD COLUMN kind TEXT NOT NULL DEFAULT 'rfid'");
            db.execSQL("CREATE INDEX events_subject ON events (kind, epc, time)");
        }
        if (oldVersion < 3) {
            db.execSQL("ALTER TABLE events ADD COLUMN tid TEXT");
            db.execSQL("ALTER TABLE events ADD COLUMN user TEXT");
        }
    }

    public synchronized Event addLocal(String origin, String originName, String kind, String epc,
                                       String tid, String user, String event, long time) {
        SQLiteDatabase db = getWritableDatabase();
        Event e = new Event();
        e.origin = origin;
        e.seq = maxSeq(db, origin) + 1;
        e.originName = originName;
        e.kind = kind;
        e.epc = epc;
        e.tid = tid;
        e.user = user;
        e.event = event;
        e.time = time;
        db.insertOrThrow("events", null, values(e));
        return e;
    }

    /**
     * Mã QR không ghi được trạng thái như thẻ RFID, nên lượt tiếp theo dựa vào lượt gần nhất
     * đã biết của mã đó trên mọi máy: vừa check-in thì giờ là check-out, còn lại là check-in.
     */
    public synchronized Event addLocalToggle(String origin, String originName, String kind, String epc, long time) {
        String last = null;
        Cursor c = getReadableDatabase().query("events", new String[]{"event"}, "kind = ? AND epc = ?",
                new String[]{kind, epc}, null, null, "time DESC, seq DESC", "1");
        try {
            if (c.moveToFirst()) {
                last = c.getString(0);
            }
        } finally {
            c.close();
        }
        return addLocal(origin, originName, kind, epc, null, null, CHECK_IN.equals(last) ? CHECK_OUT : CHECK_IN, time);
    }

    /**
     * Chỉ nhận lượt nối tiếp ngay sau seq đang có của từng máy, để dữ liệu mỗi máy luôn liền mạch từ 1.
     * Nhờ vậy seq lớn nhất của từng máy là đủ mô tả mình đang có những gì.
     *
     * @param events đã sắp theo origin rồi seq
     * @return số lượt mới thật sự được thêm
     */
    public synchronized int insertRemote(List<Event> events) {
        if (events.isEmpty()) {
            return 0;
        }
        SQLiteDatabase db = getWritableDatabase();
        Map<String, Long> max = new TreeMap<>();
        int added = 0;
        db.beginTransaction();
        try {
            for (Event e : events) {
                Long current = max.get(e.origin);
                if (current == null) {
                    current = maxSeq(db, e.origin);
                }
                if (e.seq != current + 1) {
                    max.put(e.origin, current);
                    continue;
                }
                db.insertOrThrow("events", null, values(e));
                max.put(e.origin, e.seq);
                added++;
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        return added;
    }

    /** seq lớn nhất đang có của từng máy. */
    public synchronized Map<String, Long> vector() {
        Map<String, Long> vector = new TreeMap<>();
        Cursor c = getReadableDatabase().rawQuery("SELECT origin, MAX(seq) FROM events GROUP BY origin", null);
        try {
            while (c.moveToNext()) {
                vector.put(c.getString(0), c.getLong(1));
            }
        } finally {
            c.close();
        }
        return vector;
    }

    /** Mã ngắn đại diện cho vector, hai máy có cùng mã là đang có cùng dữ liệu. */
    public static long digest(Map<String, Long> vector) {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, Long> entry : new TreeMap<>(vector).entrySet()) {
            sb.append(entry.getKey()).append(':').append(entry.getValue()).append(';');
        }
        CRC32 crc = new CRC32();
        crc.update(sb.toString().getBytes());
        return crc.getValue();
    }

    /** Những lượt mà bên có vector kia còn thiếu, sắp theo origin rồi seq. */
    public synchronized List<Event> missingFor(Map<String, Long> theirVector, int limit) {
        List<Event> result = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        for (Map.Entry<String, Long> mine : vector().entrySet()) {
            Long theirs = theirVector.get(mine.getKey());
            long after = theirs == null ? 0 : theirs;
            if (mine.getValue() <= after) {
                continue;
            }
            Cursor c = db.query("events", null, "origin = ? AND seq > ?",
                    new String[]{mine.getKey(), String.valueOf(after)}, null, null, "seq",
                    String.valueOf(limit - result.size()));
            try {
                while (c.moveToNext()) {
                    result.add(read(c));
                }
            } finally {
                c.close();
            }
            if (result.size() >= limit) {
                break;
            }
        }
        return result;
    }

    /** @param limit 0 để lấy hết */
    public synchronized List<Event> recent(int limit) {
        List<Event> result = new ArrayList<>();
        Cursor c = getReadableDatabase().query("events", null, null, null, null, null,
                "time DESC, origin, seq DESC", limit > 0 ? String.valueOf(limit) : null);
        try {
            while (c.moveToNext()) {
                result.add(read(c));
            }
        } finally {
            c.close();
        }
        return result;
    }

    public synchronized long count() {
        Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM events", null);
        try {
            return c.moveToFirst() ? c.getLong(0) : 0;
        } finally {
            c.close();
        }
    }

    public List<Event> all() {
        List<Event> events = recent(0);
        Collections.reverse(events);
        return events;
    }

    private static long maxSeq(SQLiteDatabase db, String origin) {
        Cursor c = db.rawQuery("SELECT MAX(seq) FROM events WHERE origin = ?", new String[]{origin});
        try {
            return c.moveToFirst() && !c.isNull(0) ? c.getLong(0) : 0;
        } finally {
            c.close();
        }
    }

    private static ContentValues values(Event e) {
        ContentValues v = new ContentValues();
        v.put("origin", e.origin);
        v.put("seq", e.seq);
        v.put("origin_name", e.originName);
        v.put("kind", e.kind);
        v.put("epc", e.epc);
        v.put("tid", e.tid);
        v.put("user", e.user);
        v.put("event", e.event);
        v.put("time", e.time);
        return v;
    }

    private static Event read(Cursor c) {
        Event e = new Event();
        e.origin = c.getString(c.getColumnIndexOrThrow("origin"));
        e.seq = c.getLong(c.getColumnIndexOrThrow("seq"));
        e.originName = c.getString(c.getColumnIndexOrThrow("origin_name"));
        e.kind = c.getString(c.getColumnIndexOrThrow("kind"));
        e.epc = c.getString(c.getColumnIndexOrThrow("epc"));
        e.tid = c.getString(c.getColumnIndexOrThrow("tid"));
        e.user = c.getString(c.getColumnIndexOrThrow("user"));
        e.event = c.getString(c.getColumnIndexOrThrow("event"));
        e.time = c.getLong(c.getColumnIndexOrThrow("time"));
        return e;
    }
}
