package com.example.uhf.activity;


import com.rscja.deviceapi.interfaces.IUHF;
import java.util.Locale;
import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.media.SoundPool;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.util.Log;

import androidx.appcompat.widget.Toolbar;
import androidx.lifecycle.Lifecycle;
import androidx.fragment.app.Fragment;
import androidx.fragment.app.FragmentManager;
import androidx.fragment.app.FragmentTransaction;


import com.example.uhf.R;
import com.example.uhf.ReaderSettings;
import com.example.uhf.UhfInfo;
import com.example.uhf.fragment.UHFReadFragment;
import com.example.uhf.fragment.UHFReadTagFragment;
import com.example.uhf.fragment.UHFSetFragment;
import com.example.uhf.fragment.UHFWriteFragment;
import com.example.uhf.sync.PeerSync;
import com.example.uhf.sync.QrScanner;
import com.example.uhf.tools.ExportExcelAsyncTask;
import com.example.uhf.tools.UIHelper;
import com.example.uhf.usb.BleBridge;
import com.example.uhf.usb.LinkGroup;
import com.example.uhf.usb.ScannerLink;
import com.example.uhf.usb.UsbAccessoryBridge;
import com.google.android.material.tabs.TabLayout;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Demo sử dụng UHF
 * 1. Trước khi thao tác với thiết bị cần gọi init() để mở thiết bị, dùng xong gọi free() để đóng thiết bị
 * Xem thêm cách dùng các hàm khác trong tài liệu hướng dẫn API
 *
 * @author zhopin
 * Cập nhật ngày 23/07/2020
 */
public class UHFMainActivity extends BaseTabFragmentActivity implements ScannerLink.Listener {

    private final static String TAG = "MainActivity";
    private TabLayout mTabLayout;
    private final ArrayList<String> tabTitles = new ArrayList<String>();
    private final ArrayList<Class<?>> tabClasses = new ArrayList<Class<?>>();
    private FragmentManager fm;
    public UhfInfo uhfInfo=new UhfInfo();
    public ArrayList<HashMap<String, String>> tagList = new ArrayList<HashMap<String, String>>();;
    public boolean loopFlag = false;
    public ScannerLink bridge;
    private UsbAccessoryBridge usbBridge;
    private BleBridge bleBridge;
    /** Đồng bộ điểm danh ngang hàng qua Wi-Fi giữa các máy quét. */
    public PeerSync peerSync;
    /** Đầu đọc QR, dùng ở tab Đồng bộ. */
    public QrScanner qrScanner;
    private final ExecutorService settingsExecutor = Executors.newSingleThreadExecutor();
    /** Agent và server cùng hỏi cài đặt khi app vừa nối, chỉ cần đọc một lần. Chỉ dùng trên main thread. */
    private boolean settingsReadQueued = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        setSupportActionBar((Toolbar) findViewById(R.id.toolbar));
        checkReadWritePermission();
        setTitle(String.format(getString(R.string.app_name) + "(v%s)", getVerName()));
        initSound();
        initUHF();
        peerSync = new PeerSync(this);
        peerSync.start();
        qrScanner = new QrScanner(this);
        usbBridge = new UsbAccessoryBridge(this, this);
        bleBridge = new BleBridge(this, this);
        bridge = new LinkGroup(usbBridge, bleBridge);
        usbBridge.start();
        bleBridge.start();
        initViewPageData();
        usbBridge.connect(getIntent());

    }

    protected void initViewPageData() {

        fm = getSupportFragmentManager();
        mTabLayout = (TabLayout) findViewById(R.id.tabLayout);

        addTab(getString(R.string.uhf_msg_tab_scan), UHFReadTagFragment.class);
        addTab(getString(R.string.uhf_msg_tab_read), UHFReadFragment.class);
        addTab(getString(R.string.uhf_msg_tab_write), UHFWriteFragment.class);
        addTab(getString(R.string.nfc_tab), com.example.uhf.fragment.NfcWriteFragment.class);

        mTabLayout.addOnTabSelectedListener(new TabLayout.OnTabSelectedListener() {
            @Override
            public void onTabSelected(TabLayout.Tab tab) {
                showTab(tab.getPosition());
            }

            @Override
            public void onTabUnselected(TabLayout.Tab tab) {
            }

            @Override
            public void onTabReselected(TabLayout.Tab tab) {
                // Đang mở Thiết lập thì bấm lại tab đang chọn cũng quay về tab đó.
                showTab(tab.getPosition());
            }
        });
        showTab(0);
    }

    @Override
    public boolean onOptionsItemSelected(android.view.MenuItem item) {
        if (item.getItemId() == R.id.action_settings) {
            showSettings();
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    /** Mở màn Thiết lập từ icon trên toolbar; bấm một tab bất kỳ để quay lại. */
    private void showSettings() {
        if (loopFlag) {
            UIHelper.ToastMessage(this, R.string.uhf_msg_scaning);
            return;
        }
        showFragment(SETTINGS_TAG, UHFSetFragment.class);
        mTabLayout.selectTab(null);
    }

    private static final String SETTINGS_TAG = "settings";

    private void addTab(String title, Class<?> fragmentClass) {
        tabTitles.add(title);
        tabClasses.add(fragmentClass);
        mTabLayout.addTab(mTabLayout.newTab().setText(title));
    }

    private void showTab(int position) {
        showFragment(tabTitles.get(position), tabClasses.get(position));
    }

    private void showFragment(String title, Class<?> fragmentClass) {
        Fragment current = fm.findFragmentById(R.id.realtabcontent);
        Fragment next = fm.findFragmentByTag(title);
        if (current != null && current == next) {
            return;
        }
        FragmentTransaction transaction = fm.beginTransaction();
        if (current != null) {
            transaction.detach(current);
        }
        if (next != null) {
            transaction.attach(next);
        } else {
            next = fm.getFragmentFactory().instantiate(getClassLoader(), fragmentClass.getName());
            transaction.add(R.id.realtabcontent, next, title);
        }
        transaction.commit();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        usbBridge.connect(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        usbBridge.connectExisting();
        bleBridge.start();
    }

    @Override
    public void onBridgeCommand(String command) {
        switch (command) {
            case "start":
                startInventoryFromUsb(null);
                break;
            case "start tid":
                // Check-in tự động cần TID: tắt Reserved, bật EPC + TID.
                startInventoryFromUsb("TID");
                break;
            case "stop":
                stopInventoryFromUsb();
                break;
            case "status":
                bridge.sendStatus(loopFlag);
                break;
            case "checkin on":
                setCheckInModeFromUsb(true);
                break;
            case "checkin off":
                setCheckInModeFromUsb(false);
                break;
            case "settings":
                runSettingsCommand(null);
                break;
            default:
                if (command.startsWith("set ")) {
                    runSettingsCommand(command.substring("set ".length()));
                } else if (command.startsWith("read reserved ") || command.startsWith("write reserved ")
                        || command.startsWith("lock reserved ") || command.startsWith("unlock reserved ")) {
                    runReservedCommand(command);
                } else if (command.startsWith("write epc ")) {
                    runEpcWrite(command);
                } else if (command.startsWith("nfc write ") || command.equals("nfc cancel")) {
                    // Lệnh BLE đến từ thread của Bluetooth: đổi tab phải chạy trên main.
                    runOnUiThread(() -> runNfcCommand(command));
                } else if (command.startsWith("start reserved ")) {
                    String arg = command.substring("start reserved ".length()).trim().toUpperCase(java.util.Locale.US);
                    if (arg.equals("OFF") || arg.matches("[0-9A-F]{8}")) {
                        startInventoryFromUsb(arg);
                    } else {
                        bridge.sendError("invalid_password");
                    }
                } else {
                    bridge.sendError("unknown_command");
                }
                break;
        }
    }

    /**
     * Đọc, hoặc ghi một cài đặt rồi đọc lại, trên luồng riêng vì SDK chờ module UHF.
     *
     * @param setArgs phần sau "set ", null để chỉ đọc
     */
    /**
     * Đọc hoặc ghi vùng Reserved (kill + access password) của một thẻ chọn theo TID, cho tab Mật khẩu thẻ trên máy tính.
     * "read reserved TID PWD", "write reserved TID PWD_HIỆN_TẠI KILL_MỚI ACCESS_MỚI",
     * "lock reserved TID PWD" hoặc "unlock reserved TID PWD".
     * Ghi xong luôn đọc lại bằng access mới: module ghi từng word nên có thể dừng nửa chừng.
     */
    private void runReservedCommand(String command) {
        final String[] parts = command.trim().toUpperCase(Locale.US).split("\\s+");
        final String op = parts[0].toLowerCase(Locale.US);
        final boolean write = op.equals("write");
        final boolean lockOp = op.equals("lock") || op.equals("unlock");
        final String tid = parts.length > 2 ? parts[2] : "";
        boolean valid = tid.matches("[0-9A-F]{8,64}") && tid.length() % 4 == 0 && parts.length == (write ? 6 : 4);
        for (int i = 3; valid && i < parts.length; i++) {
            valid = parts[i].matches("[0-9A-F]{8}");
        }
        if (!valid) {
            bridge.sendReservedResult(op, tid, false, "invalid_command", "", 0, null);
            return;
        }
        if (mReader == null) {
            bridge.sendReservedResult(op, tid, false, "reader_unavailable", "", 0, null);
            return;
        }
        if (loopFlag) {
            bridge.sendReservedResult(op, tid, false, "busy_scanning", "", 0, null);
            return;
        }
        if (lockOp) {
            runLockCommand(op.equals("lock"), tid, parts[3]);
            return;
        }
        settingsExecutor.execute(new Runnable() {
            @Override
            public void run() {
                int filterBits = tid.length() * 4;
                String pwd = parts[3];
                String error = null;
                String reserved;
                int errCode = 0;
                if (write) {
                    String data = parts[4] + parts[5];
                    boolean written = mReader.writeData(pwd, IUHF.Bank_TID, 0, filterBits, tid,
                            IUHF.Bank_RESERVED, 0, 4, data);
                    if (!written) {
                        errCode = mReader.getErrCode();
                    }
                    // Kết quả dựa vào lần đọc lại bằng access mới, không dựa vào lệnh ghi.
                    reserved = readReserved(parts[5], tid, filterBits);
                    if (!data.equalsIgnoreCase(reserved)) {
                        error = written ? "verify_failed" : "write_failed";
                        // Không đọc được bằng mật khẩu mới thì xem thẻ còn giữ mật khẩu cũ không.
                        if (reserved.isEmpty()) {
                            reserved = readReserved(pwd, tid, filterBits);
                        }
                    }
                } else {
                    reserved = readReserved(pwd, tid, filterBits);
                    if (reserved.isEmpty()) {
                        error = "read_failed";
                        errCode = mReader.getErrCode();
                    }
                }
                // Trạng thái khoá: đọc được bằng mật khẩu mà đọc bằng 00000000 thì trượt là đang khoá.
                Boolean locked = null;
                if (!write && !reserved.isEmpty()) {
                    locked = !pwd.equals("00000000") && readReserved("00000000", tid, filterBits).isEmpty();
                }
                final Boolean finalLocked = locked;
                final String finalError = error;
                final String finalReserved = reserved;
                final int finalErrCode = errCode;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        bridge.sendReservedResult(op, tid, finalError == null, finalError, finalReserved, finalErrCode, finalLocked);
                    }
                });
            }
        });
    }

    /**
     * Ghi EPC mới cho một thẻ chọn theo TID: "write epc TID PWD EPC_MỚI".
     * writeDataToEpc của SDK tự sửa độ dài trong PC theo EPC mới. Kết quả dựa vào lần đọc lại EPC theo TID.
     */
    private void runEpcWrite(String command) {
        final String[] parts = command.trim().toUpperCase(Locale.US).split("\\s+");
        final String tid = parts.length > 2 ? parts[2] : "";
        final boolean valid = parts.length == 5
                && tid.matches("[0-9A-F]{8,64}") && tid.length() % 4 == 0
                && parts[3].matches("[0-9A-F]{8}")
                && parts[4].matches("[0-9A-F]{4,64}") && parts[4].length() % 4 == 0;
        if (!valid) {
            bridge.sendEpcResult(tid, false, "invalid_command", "", 0);
            return;
        }
        if (mReader == null) {
            bridge.sendEpcResult(tid, false, "reader_unavailable", "", 0);
            return;
        }
        if (loopFlag) {
            bridge.sendEpcResult(tid, false, "busy_scanning", "", 0);
            return;
        }
        settingsExecutor.execute(new Runnable() {
            @Override
            public void run() {
                int filterBits = tid.length() * 4;
                String pwd = parts[3];
                String epc = parts[4];
                boolean written = false;
                int errCode = 0;
                long deadline = System.currentTimeMillis() + LOCK_CONTACT_MS;
                while (!written && System.currentTimeMillis() < deadline) {
                    written = mReader.writeDataToEpc(pwd, IUHF.Bank_TID, 0, filterBits, tid, epc);
                }
                if (!written) {
                    errCode = mReader.getErrCode();
                }
                String back = "";
                for (int i = 0; i < 3 && back.isEmpty(); i++) {
                    String data = mReader.readData(pwd, IUHF.Bank_TID, 0, filterBits, tid, IUHF.Bank_EPC, 2, epc.length() / 4);
                    if (data != null && data.length() >= epc.length()) {
                        back = data.toUpperCase(Locale.US);
                    }
                }
                final boolean ok = epc.equals(back);
                final String error = ok ? null : back.isEmpty() && !written ? "write_failed" : "verify_failed";
                final String finalBack = back;
                final int finalErrCode = errCode;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        bridge.sendEpcResult(tid, ok, error, finalBack, finalErrCode);
                    }
                });
            }
        });
    }

    /** Thử khoá/mở khoá trong khoảng này: thẻ ở rìa vùng đọc thường phải vài lần mới nhận. */
    private static final long LOCK_CONTACT_MS = 3000;

    /**
     * Khoá (pwd-read/write, không permalock) hoặc mở khoá Kill + Access của thẻ theo TID, rồi kiểm tra:
     * đã khoá thì đọc bằng 00000000 phải trượt; đã mở thì đọc bằng 00000000 phải được.
     */
    private void runLockCommand(final boolean lock, final String tid, final String pwd) {
        if (lock && pwd.equals("00000000")) {
            // Access 0 thì ai cũng vào được trạng thái secured, khoá không bảo vệ gì.
            bridge.sendReservedResult("lock", tid, false, "zero_password", "", 0, null);
            return;
        }
        settingsExecutor.execute(new Runnable() {
            @Override
            public void run() {
                int filterBits = tid.length() * 4;
                ArrayList<Integer> banks = new ArrayList<>();
                banks.add(IUHF.LockBank_ACCESS);
                banks.add(IUHF.LockBank_KILL);
                String code = mReader.generateLockCode(banks, lock ? IUHF.LockMode_LOCK : IUHF.LockMode_OPEN);
                boolean ok = false;
                int errCode = 0;
                long deadline = System.currentTimeMillis() + LOCK_CONTACT_MS;
                while (!ok && System.currentTimeMillis() < deadline) {
                    ok = mReader.lockMem(pwd, IUHF.Bank_TID, 0, filterBits, tid, code);
                }
                if (!ok) {
                    errCode = mReader.getErrCode();
                }
                // Lệnh khoá có thể báo lỗi dù thẻ đã nhận, nên kết quả dựa vào đọc thử.
                String open = readReserved("00000000", tid, filterBits);
                String withPwd = readReserved(pwd, tid, filterBits);
                boolean locked = open.isEmpty() && !withPwd.isEmpty();
                boolean unlocked = !open.isEmpty();
                String error = null;
                if (lock ? !locked : !unlocked) {
                    error = withPwd.isEmpty() && open.isEmpty() ? "no_contact" : ok ? "verify_failed" : "lock_failed";
                }
                final String finalError = error;
                final String reserved = withPwd.isEmpty() ? open : withPwd;
                final int finalErrCode = errCode;
                final Boolean state = withPwd.isEmpty() && open.isEmpty() ? null : locked;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        bridge.sendReservedResult(lock ? "lock" : "unlock", tid, finalError == null, finalError, reserved, finalErrCode, state);
                    }
                });
            }
        });
    }

    /** Đọc 4 word Reserved, thử lại vài lần vì thẻ ở rìa vùng đọc hay trượt. Rỗng nếu không đọc được. */
    private String readReserved(String pwd, String tid, int filterBits) {
        for (int i = 0; i < 3; i++) {
            String data = mReader.readData(pwd, IUHF.Bank_TID, 0, filterBits, tid, IUHF.Bank_RESERVED, 0, 4);
            if (data != null && data.length() >= 16) {
                return data.toUpperCase(Locale.US);
            }
        }
        return "";
    }

    private void runSettingsCommand(final String setArgs) {
        final String key = setArgs == null ? "" : setArgs.trim().split("\\s+")[0];
        if (mReader == null) {
            bridge.sendSettingsError(key, "reader_unavailable");
            return;
        }
        // Module UHF không nhận lệnh cài đặt khi đang quét.
        if (setArgs != null && loopFlag) {
            bridge.sendSettingsError(key, "busy_scanning");
            return;
        }
        if (setArgs == null) {
            if (settingsReadQueued) {
                return;
            }
            settingsReadQueued = true;
        }
        settingsExecutor.execute(new Runnable() {
            @Override
            public void run() {
                if (setArgs == null) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            settingsReadQueued = false;
                        }
                    });
                }
                String changed = null;
                String error = null;
                JSONObject settings = null;
                try {
                    if (setArgs != null) {
                        changed = ReaderSettings.apply(mReader, setArgs);
                    }
                } catch (IllegalArgumentException e) {
                    error = e.getMessage();
                } catch (IllegalStateException e) {
                    error = "set_failed";
                }
                try {
                    settings = ReaderSettings.read(mReader);
                } catch (JSONException e) {
                    Log.e(TAG, "read settings", e);
                }
                final String finalChanged = changed;
                final String finalError = error;
                final JSONObject finalSettings = settings;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (finalError != null) {
                            bridge.sendSettingsError(key, finalError);
                        }
                        if (finalSettings != null) {
                            bridge.sendSettings(finalSettings, finalChanged);
                        }
                    }
                });
            }
        });
    }

    /**
     * @param reserved null giữ nguyên tuỳ chọn "Kèm Reserved" trên máy, "OFF" tắt nó,
     *                 "TID" tắt nó và bật EPC + TID,
     *                 8 ký tự hex thì bật và dùng làm access password để đọc kill/access (kèm TID).
     */
    private void startInventoryFromUsb(String reserved) {
        if (loopFlag) {
            bridge.sendStatus(true);
            return;
        }
        // Đổi tab khi activity không ở foreground sẽ crash vì FragmentTabHost commit sau onSaveInstanceState.
        if (!getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
            bridge.sendError("app_not_in_foreground");
            return;
        }
        mTabLayout.getTabAt(0).select();
        fm.executePendingTransactions();
        UHFReadTagFragment fragment = getReadTagFragment();
        if (fragment != null && reserved != null) {
            boolean off = reserved.equals("OFF") || reserved.equals("TID");
            fragment.setReservedFromRemote(off ? null : reserved);
            if (reserved.equals("TID")) {
                fragment.setTidMode(true);
            }
        }
        if (fragment == null || !fragment.startLoopInventory()) {
            bridge.sendError("start_failed");
        }
    }

    private void setCheckInModeFromUsb(boolean enabled) {
        UHFReadTagFragment fragment = getReadTagFragment();
        if (fragment == null || !fragment.isResumed() || loopFlag) {
            bridge.sendError("checkin_mode_unavailable");
            return;
        }
        fragment.setCheckInMode(enabled);
        bridge.sendStatus(false);
    }

    private void stopInventoryFromUsb() {
        UHFReadTagFragment fragment = getReadTagFragment();
        if (loopFlag && fragment != null) {
            fragment.stopLoopInventory();
        } else {
            bridge.sendStatus(loopFlag);
        }
    }

    /**
     * "nfc write CARD_ID": mở tab Ghi NFC, chờ chạm thẻ rồi ghi cardId vào chip DESFire; kết quả về qua nfc_result.
     * "nfc cancel": huỷ lượt đang chờ.
     */
    private void runNfcCommand(String command) {
        Fragment existing = fm.findFragmentByTag(getString(R.string.nfc_tab));
        if (command.equals("nfc cancel")) {
            if (existing instanceof com.example.uhf.fragment.NfcWriteFragment) {
                ((com.example.uhf.fragment.NfcWriteFragment) existing).cancelRemote();
            }
            return;
        }
        String cardId = com.example.uhf.nfc.ZenDesfireCard.normalizeCardId(command.substring("nfc write ".length()));
        if (cardId == null) {
            bridge.sendNfcResult(command.substring("nfc write ".length()).trim(), false, null, "invalid_card_id", null);
            return;
        }
        if (loopFlag) {
            bridge.sendNfcResult(cardId, false, null, "busy_scanning", null);
            return;
        }
        if (!getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
            bridge.sendNfcResult(cardId, false, null, "app_not_in_foreground", null);
            return;
        }
        int index = tabTitles.indexOf(getString(R.string.nfc_tab));
        mTabLayout.getTabAt(index).select();
        fm.executePendingTransactions();
        Fragment fragment = fm.findFragmentByTag(getString(R.string.nfc_tab));
        if (!(fragment instanceof com.example.uhf.fragment.NfcWriteFragment)) {
            bridge.sendNfcResult(cardId, false, null, "nfc_unavailable", null);
            return;
        }
        ((com.example.uhf.fragment.NfcWriteFragment) fragment).startRemoteWrite(cardId,
                (ok, uid, error, message) -> bridge.sendNfcResult(cardId, ok, uid, error, message));
    }

    private UHFReadTagFragment getReadTagFragment() {
        Fragment fragment = fm.findFragmentByTag(getString(R.string.uhf_msg_tab_scan));
        return fragment instanceof UHFReadTagFragment ? (UHFReadTagFragment) fragment : null;
    }

    @Override
    protected void onDestroy() {
        Log.e("zz_pp","onDestroy()");
        usbBridge.stop();
        bleBridge.stop();
        peerSync.stop();
        qrScanner.close();
        settingsExecutor.shutdownNow();
        releaseSoundPool();
        if (mReader != null) {
            mReader.free();
        }
        super.onDestroy();
        android.os.Process.killProcess(android.os.Process.myPid());
    }


    @Override
    public void exportData() {
        // super.exportData();
        checkReadWritePermission();
        if (loopFlag) {
            UIHelper.ToastMessage(this, R.string.uhf_msg_scaning);
            return;
        }
        if (tagList == null || tagList.isEmpty()) {
            UIHelper.ToastMessage(this, R.string.uhf_msg_export_data_empty);
            return;
        }
        new ExportExcelAsyncTask(this, tagList).execute();
    }

    HashMap<Integer, Integer> soundMap = new HashMap<Integer, Integer>();
    private SoundPool soundPool;
    private float volumnRatio;
    private AudioManager am;

    private void initSound() {
        soundPool = new SoundPool(10, AudioManager.STREAM_MUSIC, 5);
        soundMap.put(1, soundPool.load(this, R.raw.barcodebeep, 1));
        soundMap.put(2, soundPool.load(this, R.raw.serror, 1));
        am = (AudioManager) this.getSystemService(AUDIO_SERVICE);// Khởi tạo đối tượng AudioManager
    }

    private void releaseSoundPool() {
        if(soundPool != null) {
            soundPool.release();
            soundPool = null;
        }
    }

    /**
     * Phát âm thanh thông báo
     *
     * @param id 1 là thành công, 2 là thất bại
     */
    public void playSound(int id) {
        float audioMaxVolume = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC); // Trả về giá trị âm lượng tối đa của đối tượng AudioManager hiện tại
        float audioCurrentVolume = am.getStreamVolume(AudioManager.STREAM_MUSIC);// Trả về giá trị âm lượng của đối tượng AudioManager hiện tại
        volumnRatio = audioCurrentVolume / audioMaxVolume;
        try {
            soundPool.play(soundMap.get(id), volumnRatio, // Âm lượng kênh trái
                    volumnRatio, // Âm lượng kênh phải
                    1, // Mức ưu tiên, 0 là thấp nhất
                    0, // Số lần lặp, 0 là không lặp, -1 là lặp vô hạn
                    1 // Tốc độ phát, giá trị trong khoảng 0.5-2.0, 1 là tốc độ bình thường
            );
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void checkReadWritePermission() {

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Trước tiên kiểm tra xem có quyền hay chưa
            if (!Environment.isExternalStorageManager()) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.parse("package:" + getPackageName()));
                startActivityForResult(intent, 0);
                finish();
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 1);
            }
            if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 2);
            }
        }
    }
}
