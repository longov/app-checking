package com.example.uhf.fragment;

import android.content.Context;
import android.content.SharedPreferences;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.TextView;

import com.example.uhf.R;
import com.example.uhf.activity.UHFMainActivity;
import com.example.uhf.nfc.ZenDesfireCard;
import com.google.android.material.progressindicator.LinearProgressIndicator;
import com.google.android.material.textfield.TextInputLayout;

import java.util.UUID;

/**
 * Tab Ghi NFC: ghi ID (UUID) vào thẻ MIFARE DESFire theo layout Zen, hoặc đọc ID đang có.
 * Bấm Ghi/Đọc thì bật reader mode chờ thẻ; một lần chạm thẻ là một thao tác, xong thì tắt reader mode.
 */
public class NfcWriteFragment extends KeyDwonFragment {

    private static final String PREFS = "nfc_write";
    private static final String PREF_CARD_ID = "card_id";
    private static final String PREF_LINK = "link";
    private static final String PREF_AUTO_NEW = "auto_new_id";
    private static final int TIMEOUT_MS = 20_000;
    /** Lượt ghi do máy tính yêu cầu: người dùng còn phải cầm thẻ tới máy nên chờ lâu hơn. */
    private static final int REMOTE_TIMEOUT_MS = 60_000;

    /** Kết quả lượt ghi do máy tính yêu cầu (lệnh "nfc write"). */
    public interface RemoteCallback {
        void onResult(boolean ok, String uid, String error, String message);
    }

    private enum Op { NONE, WRITE, READ }

    private UHFMainActivity mContext;
    private NfcAdapter adapter;
    private final Handler main = new Handler(Looper.getMainLooper());

    private TextInputLayout tilCardId;
    private EditText etCardId;
    private EditText etLink;
    private CheckBox cbAutoNewId;
    private Button btnWrite;
    private Button btnRead;
    private Button btnCancel;
    private TextView tvStatus;
    private LinearProgressIndicator progress;
    private View layoutResult;
    private TextView tvResultTitle;
    private TextView tvResult;

    /** Thao tác đang chờ thẻ; chỉ đổi trên main thread. */
    private Op pending = Op.NONE;
    /** Tăng mỗi lần bắt đầu/huỷ, để callback của phiên cũ không ghi đè giao diện. */
    private int session;
    /** Có khi lượt đang chờ là do máy tính yêu cầu; gọi đúng một lần rồi bỏ. */
    private RemoteCallback remote;
    /** Hết giờ chờ thẻ thì huỷ phiên. */
    private final Runnable timeout = () -> {
        if (pending != Op.NONE) cancel(getString(R.string.nfc_timeout), "timeout");
    };

    /** Máy tính yêu cầu ghi cardId: điền ID, bắt đầu chờ thẻ; lượt đang chờ (nếu có) bị huỷ. */
    public void startRemoteWrite(String cardId, RemoteCallback callback) {
        if (getView() == null) {
            callback.onResult(false, null, "nfc_unavailable", null);
            return;
        }
        if (pending != Op.NONE) cancel(getString(R.string.nfc_cancelled), "cancelled");
        etCardId.setText(cardId);
        tilCardId.setError(null);
        remote = callback;
        if (!start(Op.WRITE)) {
            finishRemote(false, null, adapter == null ? "nfc_unavailable" : "nfc_disabled", tvStatus.getText().toString());
        }
    }

    /** Máy tính huỷ lượt đang chờ. */
    public void cancelRemote() {
        if (pending != Op.NONE && remote != null) cancel(getString(R.string.nfc_cancelled), "cancelled");
    }

    private void finishRemote(boolean ok, String uid, String error, String message) {
        RemoteCallback callback = remote;
        remote = null;
        if (callback != null) callback.onResult(ok, uid, error, message);
    }

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container, Bundle savedInstanceState) {
        return inflater.inflate(R.layout.nfc_write_fragment, container, false);
    }

    @Override
    public void onViewCreated(View view, Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        mContext = (UHFMainActivity) getActivity();
        adapter = NfcAdapter.getDefaultAdapter(mContext);

        tilCardId = view.findViewById(R.id.tilCardId);
        etCardId = view.findViewById(R.id.etCardId);
        etLink = view.findViewById(R.id.etLink);
        cbAutoNewId = view.findViewById(R.id.cbAutoNewId);
        btnWrite = view.findViewById(R.id.btnWrite);
        btnRead = view.findViewById(R.id.btnRead);
        btnCancel = view.findViewById(R.id.btnCancel);
        tvStatus = view.findViewById(R.id.tvStatus);
        progress = view.findViewById(R.id.progress);
        layoutResult = view.findViewById(R.id.layoutResult);
        tvResultTitle = view.findViewById(R.id.tvResultTitle);
        tvResult = view.findViewById(R.id.tvResult);

        SharedPreferences prefs = prefs();
        String savedId = prefs.getString(PREF_CARD_ID, null);
        etCardId.setText(ZenDesfireCard.normalizeCardId(savedId) != null ? savedId : newId());
        etLink.setText(prefs.getString(PREF_LINK, ZenDesfireCard.DEFAULT_LINK));
        cbAutoNewId.setChecked(prefs.getBoolean(PREF_AUTO_NEW, true));
        cbAutoNewId.setOnCheckedChangeListener((button, checked) -> prefs().edit().putBoolean(PREF_AUTO_NEW, checked).apply());

        // Icon cuối ô ID: tạo UUID mới.
        tilCardId.setEndIconOnClickListener(v -> {
            etCardId.setText(newId());
            tilCardId.setError(null);
        });
        btnWrite.setOnClickListener(v -> start(Op.WRITE));
        btnRead.setOnClickListener(v -> start(Op.READ));
        btnCancel.setOnClickListener(v -> cancel(getString(R.string.nfc_cancelled), "cancelled"));

        if (adapter == null) {
            setStatus(getString(R.string.nfc_unsupported), false);
            btnWrite.setEnabled(false);
            btnRead.setEnabled(false);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        if (pending != Op.NONE) cancel(getString(R.string.nfc_cancelled), "cancelled");
    }

    @Override
    public void onDestroyView() {
        stopReader();
        pending = Op.NONE;
        session++;
        main.removeCallbacksAndMessages(null);
        finishRemote(false, null, "cancelled", null);
        super.onDestroyView();
    }

    private SharedPreferences prefs() {
        return mContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String newId() {
        return UUID.randomUUID().toString();
    }

    // ---------- Phiên chờ thẻ ----------

    /** @return false nếu không bắt đầu được (không có/tắt NFC, ID sai). */
    private boolean start(Op op) {
        if (adapter == null) return false;
        if (!adapter.isEnabled()) {
            setStatus(getString(R.string.nfc_disabled), false);
            return false;
        }
        String cardId = null;
        String link = null;
        if (op == Op.WRITE) {
            cardId = ZenDesfireCard.normalizeCardId(etCardId.getText().toString());
            if (cardId == null) {
                tilCardId.setError(getString(R.string.nfc_card_id_invalid));
                return false;
            }
            tilCardId.setError(null);
            etCardId.setText(cardId);
            link = etLink.getText().toString().trim();
            if (TextUtils.isEmpty(link)) link = ZenDesfireCard.DEFAULT_LINK;
            prefs().edit().putString(PREF_CARD_ID, cardId).putString(PREF_LINK, link).apply();
        }

        pending = op;
        final int id = ++session;
        final String writeId = cardId;
        final String writeLink = link;
        setBusy(true);
        layoutResult.setVisibility(View.GONE);
        setStatus(getString(op == Op.WRITE ? R.string.nfc_tap_to_write : R.string.nfc_tap_to_read), true);
        progress.setIndeterminate(true);

        adapter.enableReaderMode(mContext, tag -> onTag(id, op, tag, writeId, writeLink),
                NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B
                        | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK | NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS,
                null);
        main.removeCallbacks(timeout);
        main.postDelayed(timeout, remote != null ? REMOTE_TIMEOUT_MS : TIMEOUT_MS);
        return true;
    }

    /** @param code mã lỗi gửi về máy tính nếu lượt này do máy tính yêu cầu. */
    private void cancel(String message, String code) {
        session++;
        pending = Op.NONE;
        main.removeCallbacks(timeout);
        stopReader();
        setBusy(false);
        setStatus(message, false);
        finishRemote(false, null, code, message);
    }

    private void stopReader() {
        if (adapter != null && mContext != null) {
            try {
                adapter.disableReaderMode(mContext);
            } catch (RuntimeException ignored) {
                // Activity đã đóng.
            }
        }
    }

    /** Chạy trên thread binder của NFC: thao tác với thẻ ở đây, cập nhật giao diện qua main. */
    private void onTag(int id, Op op, Tag tag, String cardId, String link) {
        if (id != session) return;
        // Đã có thẻ: bỏ hẹn giờ, việc ghi có thể lâu hơn thời gian chờ.
        main.removeCallbacks(timeout);
        ZenDesfireCard.Progress onProgress = (percent, message) -> main.post(() -> {
            if (id != session || !isAdded()) return;
            progress.setIndeterminate(false);
            progress.setProgressCompat(percent, true);
            tvStatus.setText(message);
        });

        IsoDep isoDep = IsoDep.get(tag);
        ZenDesfireCard.Result result = null;
        Exception failure = null;
        try {
            if (isoDep == null) throw new ZenDesfireCard.CardException("UNSUPPORTED", getStringSafe(R.string.nfc_not_desfire));
            onProgress.onProgress(10, getStringSafe(R.string.nfc_connecting));
            isoDep.connect();
            isoDep.setTimeout(20_000);
            ZenDesfireCard card = new ZenDesfireCard(tag, isoDep);
            result = op == Op.WRITE ? card.writeCardId(cardId, link, onProgress) : card.read(onProgress);
        } catch (Exception e) {
            failure = e;
        } finally {
            try {
                if (isoDep != null) isoDep.close();
            } catch (Exception ignored) {
            }
        }

        final ZenDesfireCard.Result done = result;
        final Exception error = failure;
        main.post(() -> {
            if (id != session || !isAdded()) return;
            pending = Op.NONE;
            stopReader();
            setBusy(false);
            if (error != null) showError(op, error);
            else showResult(op, done);
        });
    }

    // ---------- Giao diện ----------

    private void showResult(Op op, ZenDesfireCard.Result r) {
        mContext.playSound(1);
        progress.setIndeterminate(false);
        progress.setProgressCompat(100, true);
        StringBuilder sb = new StringBuilder();
        sb.append("UID   ").append(r.uid).append('\n');
        sb.append("ID    ").append(r.cardId != null ? r.cardId : getString(R.string.nfc_no_id)).append('\n');
        sb.append("Link  ").append(r.link != null ? r.link : "—");
        if (op == Op.WRITE) {
            sb.append('\n').append(r.createdZenApp ? getString(R.string.nfc_layout_created) : getString(R.string.nfc_layout_updated));
            if (!r.createdFiles.isEmpty()) sb.append("\n").append(getString(R.string.nfc_files_created, TextUtils.join(", ", r.createdFiles)));
        } else if (!r.hasZenApp) {
            sb.append('\n').append(getString(R.string.nfc_blank_card));
        }
        tvResultTitle.setText(op == Op.WRITE ? R.string.nfc_write_ok : R.string.nfc_read_ok);
        tvResultTitle.setTextColor(resolveColor(com.google.android.material.R.attr.colorPrimary));
        tvResult.setText(sb);
        layoutResult.setVisibility(View.VISIBLE);
        setStatus(getString(op == Op.WRITE ? R.string.nfc_write_ok : R.string.nfc_read_ok), false);

        boolean fromRemote = remote != null;
        if (op == Op.WRITE) finishRemote(true, r.uid, null, null);
        if (op == Op.WRITE && cbAutoNewId.isChecked() && !fromRemote) {
            etCardId.setText(newId());
        } else if (op == Op.READ && r.cardId != null) {
            // Đọc xong cho phép ghi lại đúng ID đó (vd: đổi link).
            etCardId.setText(r.cardId);
        }
    }

    private void showError(Op op, Exception e) {
        mContext.playSound(2);
        String message = e.getMessage() != null ? e.getMessage() : e.toString();
        tvResultTitle.setText(op == Op.WRITE ? R.string.nfc_write_failed : R.string.nfc_read_failed);
        tvResultTitle.setTextColor(resolveColor(com.google.android.material.R.attr.colorError));
        tvResult.setText(message);
        layoutResult.setVisibility(View.VISIBLE);
        setStatus(getString(op == Op.WRITE ? R.string.nfc_write_failed : R.string.nfc_read_failed), false);
        String code = e instanceof ZenDesfireCard.CardException ? ((ZenDesfireCard.CardException) e).code.toLowerCase(java.util.Locale.US) : "write_failed";
        finishRemote(false, null, code, message);
    }

    private void setBusy(boolean busy) {
        btnWrite.setEnabled(!busy && adapter != null);
        btnRead.setEnabled(!busy && adapter != null);
        tilCardId.setEndIconActivated(!busy);
        tilCardId.setEndIconVisible(!busy);
        btnRead.setVisibility(busy ? View.GONE : View.VISIBLE);
        etCardId.setEnabled(!busy);
        etLink.setEnabled(!busy);
        btnCancel.setVisibility(busy ? View.VISIBLE : View.GONE);
    }

    private void setStatus(String text, boolean showProgress) {
        tvStatus.setText(text);
        if (showProgress) {
            progress.setVisibility(View.VISIBLE);
        } else if (pending == Op.NONE && layoutResult.getVisibility() != View.VISIBLE) {
            progress.setVisibility(View.INVISIBLE);
        }
    }

    private int resolveColor(int attr) {
        android.util.TypedValue value = new android.util.TypedValue();
        mContext.getTheme().resolveAttribute(attr, value, true);
        return value.data;
    }

    private String getStringSafe(int res) {
        Context context = mContext;
        return context != null ? context.getString(res) : "";
    }
}
