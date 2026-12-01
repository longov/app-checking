package com.example.uhf.fragment;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.BitmapDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Message;
import android.text.TextUtils;
import android.util.Log;
import android.view.LayoutInflater;
import android.view.View;
import android.view.View.OnClickListener;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.AdapterView;
import android.widget.AdapterView.OnItemSelectedListener;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.PopupWindow;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.RadioGroup.OnCheckedChangeListener;
import android.widget.SimpleAdapter;
import android.widget.Spinner;
import android.widget.TextView;

import com.example.uhf.CheckInProcessor;
import com.example.uhf.R;
import com.example.uhf.TagChip;
import com.example.uhf.UhfInfo;
import com.example.uhf.activity.UHFMainActivity;
import com.example.uhf.tools.NumberTool;
import com.example.uhf.tools.StringUtils;
import com.example.uhf.tools.UIHelper;
import com.lidroid.xutils.view.annotation.ViewInject;

import com.rscja.deviceapi.RFIDWithUHFUART;
import com.rscja.deviceapi.entity.InventoryModeEntity;
import com.rscja.deviceapi.entity.UHFTAGInfo;
import com.rscja.deviceapi.interfaces.IUHFInventoryCallback;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;


public class UHFReadTagFragment extends KeyDwonFragment implements CheckInProcessor.Listener {
    private static final String TAG = "UHFReadTagFragment";
    //private boolean loopFlag = false;
    private int inventoryFlag = 1;
    public static List<String> tempDatas = new ArrayList<>();
    MyAdapter adapter;
    Button BtClear;
    TextView tvTime;
    TextView tv_count;
    TextView tv_total;
    RadioGroup RgInventory;
    RadioButton RbInventorySingle;
    RadioButton RbInventoryLoop;

    Button BtInventory;
    public static ListView LvTags;
    public UHFMainActivity mContext;
    public static HashMap<String, String> map;
    public static ArrayList<String> epcTidUser = new ArrayList<>();

    private int total;
    private long time;

    private CheckBox cbFilter;
    private ViewGroup layout_filter;

    public static final String TAG_EPC = "tagEPC";
    public static final String TAG_EPC_TID = "tagEpcTID";
    public static final String TAG_COUNT = "tagCount";
    public static final String TAG_RSSI = "tagRssi";

    private CheckBox cbEPC_Tam;
    private CheckBox cbCheckIn;
    /** Bật thì mỗi lần quét đọc EPC và TID, tắt thì giữ chế độ đã chọn ở tab Thiết lập. */
    private CheckBox cbTidUser;
    private static final String PREFS = "scan_prefs";
    private static final String PREF_TID_USER = "read_tid";
    /** Bật thì mỗi lần quét đọc thêm vùng Reserved (kill + access password) bằng mật khẩu nhập ở etScanPwd. */
    private CheckBox cbReserved;
    private EditText etScanPwd;
    private static final String PREF_RESERVED = "read_reserved";
    private static final String PREF_SCAN_PWD = "scan_pwd";
    /** Module giữ chế độ đã đặt, nên khi bỏ "Kèm Reserved" phải trả về chế độ thường một lần. */
    private boolean reservedModeOn;
    private final CheckInProcessor checkIn = new CheckInProcessor(this);

    Handler handler = new Handler() {
        @Override
        public void handleMessage(Message msg) {
             if(msg.what==1){
                 UHFTAGInfo info = (UHFTAGInfo) msg.obj;
                 Log.i(TAG, "UHFReadTagFragment.info="+info);
                 String tid = info.getTid();
                 String epc = info.getEPC();
                 String user=info.getUser();
                 Log.i(TAG, "UHFReadTagFragment.tid="+tid+" epc="+epc +" user="+user+" reserved="+info.getReserved());
                 addDataToList(epc,tid,user,info.getReserved(),mergeTidEpc(tid, epc,user, info.getReserved()), info.getRssi());
                 if (mContext.loopFlag && cbCheckIn.isChecked() && StringUtils.isNotEmpty(epc)) {
                     checkIn.onTag(mContext.mReader, epc, tid);
                 }
             }else if (msg.what==2){
                 if(mContext.loopFlag){
                     handler.sendEmptyMessageDelayed(2,10);
                     setTotalTime();
                 }else {
                     handler.removeMessages(2);
                 }

             }

        }
    };

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container,
                             Bundle savedInstanceState) {
        Log.i(TAG, "UHFReadTagFragment.onCreateView");
        return inflater.inflate(R.layout.uhf_readtag_fragment, container, false);
    }

    @Override
    public void onActivityCreated(Bundle savedInstanceState) {
        Log.i(TAG, "UHFReadTagFragment.onActivityCreated");
        super.onActivityCreated(savedInstanceState);
        mContext = (UHFMainActivity) getActivity();
        mContext.currentFragment=this;
        BtClear = (Button) getView().findViewById(R.id.BtClear);
        tvTime = (TextView) getView().findViewById(R.id.tvTime);
        tvTime.setText("0s");
        tv_count = (TextView) getView().findViewById(R.id.tv_count);
        tv_total = (TextView) getView().findViewById(R.id.tv_total);
        RgInventory = (RadioGroup) getView().findViewById(R.id.RgInventory);
        RbInventorySingle = (RadioButton) getView().findViewById(R.id.RbInventorySingle);
        RbInventoryLoop = (RadioButton) getView().findViewById(R.id.RbInventoryLoop);

        BtInventory = (Button) getView().findViewById(R.id.BtInventory);

        LvTags = (ListView) getView().findViewById(R.id.LvTags);
        adapter=new MyAdapter(mContext);
        LvTags.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override
            public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                adapter.setSelectItem(position);
                adapter.notifyDataSetInvalidated();
            }
        });
        LvTags.setAdapter(adapter);
        BtClear.setOnClickListener(new BtClearClickListener());
        RgInventory.setOnCheckedChangeListener(new RgInventoryCheckedListener());
        BtInventory.setOnClickListener(new BtInventoryClickListener());

        initFilter(getView());

        initEPCTamperAlarm(getView());
        cbCheckIn = (CheckBox) getView().findViewById(R.id.cbCheckIn);
        cbTidUser = (CheckBox) getView().findViewById(R.id.cbTidUser);
        cbTidUser.setChecked(mContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREF_TID_USER, true));
        cbTidUser.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
            @Override
            public void onCheckedChanged(CompoundButton buttonView, boolean isChecked) {
                mContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                        .putBoolean(PREF_TID_USER, isChecked).apply();
            }
        });
        cbReserved = (CheckBox) getView().findViewById(R.id.cbReserved);
        etScanPwd = (EditText) getView().findViewById(R.id.etScanPwd);
        cbReserved.setChecked(mContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREF_RESERVED, false));
        etScanPwd.setText(mContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PREF_SCAN_PWD, ""));
        cbReserved.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
            @Override
            public void onCheckedChanged(CompoundButton buttonView, boolean isChecked) {
                mContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                        .putBoolean(PREF_RESERVED, isChecked).apply();
            }
        });
        //clearData();
        tv_count.setText(mContext.tagList.size()+"");
        tv_total.setText(total+"");
        Log.i(TAG, "UHFReadTagFragment.EtCountOfTags=" + tv_count.getText());
    }

    private Button btnSetFilter;

    private void initFilter(View view) {
        layout_filter = (ViewGroup) view.findViewById(R.id.layout_filter);
        layout_filter.setVisibility(View.GONE);
        cbFilter = (CheckBox) view.findViewById(R.id.cbFilter);
        cbFilter.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
            @Override
            public void onCheckedChanged(CompoundButton buttonView, boolean isChecked) {
                layout_filter.setVisibility(isChecked ? View.VISIBLE : View.GONE);
            }
        });

        final EditText etLen = (EditText) view.findViewById(R.id.etLen);
        final EditText etPtr = (EditText) view.findViewById(R.id.etPtr);
        final EditText etData = (EditText) view.findViewById(R.id.etData);
        final RadioButton rbEPC = (RadioButton) view.findViewById(R.id.rbEPC);
        final RadioButton rbTID = (RadioButton) view.findViewById(R.id.rbTID);
        final RadioButton rbUser = (RadioButton) view.findViewById(R.id.rbUser);
        btnSetFilter = (Button) view.findViewById(R.id.btSet);

        btnSetFilter.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View view) {
                int filterBank = RFIDWithUHFUART.Bank_EPC;
                if (rbEPC.isChecked()) {
                    filterBank = RFIDWithUHFUART.Bank_EPC;
                } else if (rbTID.isChecked()) {
                    filterBank = RFIDWithUHFUART.Bank_TID;
                } else if (rbUser.isChecked()) {
                    filterBank = RFIDWithUHFUART.Bank_USER;
                }
                if (etLen.getText().toString() == null || etLen.getText().toString().isEmpty()) {
                    UIHelper.ToastMessage(mContext, "Độ dài dữ liệu không được để trống");
                    return;
                }
                if (etPtr.getText().toString() == null || etPtr.getText().toString().isEmpty()) {
                    UIHelper.ToastMessage(mContext, "Địa chỉ bắt đầu không được để trống");
                    return;
                }
                int ptr = StringUtils.toInt(etPtr.getText().toString(), 0);
                int len = StringUtils.toInt(etLen.getText().toString(), 0);
                String data = etData.getText().toString().trim();
                if (len > 0) {
                    String rex = "[\\da-fA-F]*"; //Khớp biểu thức chính quy, dữ liệu ở định dạng thập lục phân
                    if (data == null || data.isEmpty() || !data.matches(rex)) {
                        UIHelper.ToastMessage(mContext,  getString(R.string.uhf_msg_filter_data_must_hex));
                        return;
                    }

                    if (mContext.mReader.setFilter(filterBank, ptr, len, data)) {
                        UIHelper.ToastMessage(mContext, R.string.uhf_msg_set_filter_succ);
                    } else {
                        UIHelper.ToastMessage(mContext, R.string.uhf_msg_set_filter_fail);
                    }
                } else {
                    //Tắt lọc
                    String dataStr = "";
                    if (mContext.mReader.setFilter(RFIDWithUHFUART.Bank_EPC, 0, 0, dataStr)
                            && mContext.mReader.setFilter(RFIDWithUHFUART.Bank_TID, 0, 0, dataStr)
                            && mContext.mReader.setFilter(RFIDWithUHFUART.Bank_USER, 0, 0, dataStr)) {
                        UIHelper.ToastMessage(mContext, R.string.msg_disable_succ);
                    } else {
                        UIHelper.ToastMessage(mContext, R.string.msg_disable_fail);
                    }
                }
                cbFilter.setChecked(false);

            }
        });
        CheckBox cb_filter = (CheckBox) view.findViewById(R.id.cb_filter);
        rbEPC.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View view) {
                if (rbEPC.isChecked()) {
                    etPtr.setText("32");
                }
            }
        });
        rbTID.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View view) {
                if (rbTID.isChecked()) {
                    etPtr.setText("0");
                }
            }
        });
        rbUser.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View view) {
                if (rbUser.isChecked()) {
                    etPtr.setText("0");
                }
            }
        });
    }

    private void initEPCTamperAlarm(View view) {
        cbEPC_Tam = (CheckBox) view.findViewById(R.id.cbEPC_Tam);
        cbEPC_Tam.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
            @Override
            public void onCheckedChanged(CompoundButton buttonView, boolean isChecked) {
                if (isChecked) {
                    //mContext.mReader.setEPCAndTamperAlarmMode();
                } else {
                    mContext.mReader.setEPCMode();
                }
            }
        });
    }

    @Override
    public void onPause() {
        Log.i(TAG, "UHFReadTagFragment.onPause");
        super.onPause();

        // Dừng nhận dạng
        stopInventory();
    }

    /**
     * Thêm dữ liệu vào danh sách
     *
     * @param
     */
    private void addDataToList(String epc,String tid,String user,String reserved,String epcAndTidUser, String rssi) {
        if (StringUtils.isNotEmpty(epc)) {
            int index = checkIsExist(epc);
            map = new HashMap<String, String>();
            map.put(TAG_EPC, epc);
            map.put(TAG_EPC_TID, epcAndTidUser);
            map.put(TAG_COUNT, String.valueOf(1));
            map.put(TAG_RSSI, rssi);
            if (index == -1) {
                mContext.tagList.add(map);
                tempDatas.add(epc);
                tv_count.setText(String.valueOf(adapter.getCount()));
            } else {
                int tagCount = Integer.parseInt(mContext.tagList.get(index).get(TAG_COUNT), 10) + 1;
                map.put(TAG_COUNT, String.valueOf(tagCount));
                map.put(TAG_EPC_TID, epcAndTidUser);
                // epcTidUser.add(epcAndTidUser);
                mContext.tagList.set(index, map);
            }
            tv_total.setText(String.valueOf(++total));
            adapter.notifyDataSetChanged();
            mContext.bridge.sendTag(epc, tid, user, rssi, Integer.parseInt(map.get(TAG_COUNT), 10), reserved);

            //----------
            mContext.uhfInfo.setTempDatas(tempDatas);
            mContext.uhfInfo.setTagList(mContext.tagList);
            mContext.uhfInfo.setCount(total);
            mContext.uhfInfo.setTagNumber(adapter.getCount());
        }
    }

    public class BtClearClickListener implements OnClickListener {

        @Override
        public void onClick(View v) {
            clearData();
            selectItem=-1;
            mContext.uhfInfo=new UhfInfo();
        }
    }

    private void clearData() {
        tv_count.setText("0");
        tv_total.setText("0");
        tvTime.setText("0s");
        total = 0;
        mContext.tagList.clear();
        tempDatas.clear();

        adapter.notifyDataSetChanged();
    }

    public class RgInventoryCheckedListener implements OnCheckedChangeListener {
        @Override
        public void onCheckedChanged(RadioGroup group, int checkedId) {
            if (checkedId == RbInventorySingle.getId()) {
                // Nhận dạng một lần
                inventoryFlag = 0;
                cbFilter.setChecked(false);
                cbFilter.setVisibility(View.INVISIBLE);
            } else if (checkedId == RbInventoryLoop.getId()) {
                // Nhận dạng lặp một thẻ
                inventoryFlag = 1;
                cbFilter.setVisibility(View.VISIBLE);
            }
        }
    }


    public class BtInventoryClickListener implements OnClickListener {
        @Override
        public void onClick(View v) {
            readTag();
        }
    }

    private void readTag() {
        cbFilter.setChecked(false);
        if (BtInventory.getText().equals(mContext.getString(R.string.btInventory))) {// Nhận dạng thẻ
            if (!applyReadMode()) {
                return;
            }
            switch (inventoryFlag) {
                case 0:// Một lần
                    time = System.currentTimeMillis();
                    UHFTAGInfo uhftagInfo = mContext.mReader.inventorySingleTag();
                    if (uhftagInfo != null) {
                        String tid = uhftagInfo.getTid();
                        String epc = uhftagInfo.getEPC();
                        String user=uhftagInfo.getUser();
                        addDataToList(epc,tid,user,uhftagInfo.getReserved(),mergeTidEpc(tid, epc, user, uhftagInfo.getReserved()), uhftagInfo.getRssi());
                        setTotalTime();
                        mContext.playSound(1);
                    } else {
                        UIHelper.ToastMessage(mContext, R.string.uhf_msg_inventory_fail);
//					mContext.playSound(2);
                    }
                    break;
                case 1:// Lặp một thẻ
                    mContext.mReader.setInventoryCallback(new IUHFInventoryCallback() {
                        @Override
                        public void callback(UHFTAGInfo uhftagInfo) {
                            Message msg = handler.obtainMessage();
                            msg.obj = uhftagInfo;
                            msg.what=1;
                            handler.sendMessage(msg);
                            mContext.playSound(1);
                        }
                    });
                    if (mContext.mReader.startInventoryTag()) {
                        BtInventory.setText(mContext.getString(R.string.title_stop_Inventory));
                        mContext.loopFlag = true;
                        mContext.bridge.sendStatus(true);
                        setViewEnabled(false);
                        time = System.currentTimeMillis();
                        handler.sendEmptyMessageDelayed(2,10);
                    } else {
                        stopInventory();
                        UIHelper.ToastMessage(mContext, R.string.uhf_msg_inventory_open_fail);
                    }
                    break;
                default:
                    break;
            }
        } else {// Dừng nhận dạng
            stopInventory();
            setTotalTime();
        }
    }

    /**
     * Module chỉ nhận đổi chế độ khi chưa quét, nên gọi ngay trước khi bắt đầu.
     *
     * @return false nếu không nên quét (mật khẩu Reserved sai định dạng)
     */
    private boolean applyReadMode() {
        if (cbReserved.isChecked()) {
            String pwd = etScanPwd.getText().toString().trim().toUpperCase(java.util.Locale.US);
            if (!pwd.matches("[0-9A-F]{8}")) {
                etScanPwd.setError(getString(R.string.scan_reserved_pwd_invalid));
                return false;
            }
            mContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PREF_SCAN_PWD, pwd).apply();
            // Reserved 4 word: kill (word 0-1) + access (word 2-3). Thẻ có mật khẩu khác thì phần Reserved trống.
            InventoryModeEntity mode = new InventoryModeEntity.Builder()
                    .setMode(InventoryModeEntity.MODE_EPC_TID_RESERVED)
                    .setReservedOffset(0)
                    .setReservedLength(4)
                    .setHexAccessPassword(pwd)
                    .build();
            reservedModeOn = mContext.mReader.setEPCAndTIDUserMode(mode);
            if (!reservedModeOn) {
                UIHelper.ToastMessage(mContext, R.string.scan_reserved_mode_failed);
            }
            return true;
        }
        if (cbTidUser.isChecked()) {
            if (mContext.mReader.setEPCAndTIDMode()) {
                reservedModeOn = false;
            } else {
                UIHelper.ToastMessage(mContext, R.string.tid_user_mode_failed);
            }
        } else if (reservedModeOn && mContext.mReader.setEPCMode()) {
            reservedModeOn = false;
        }
        return true;
    }

    private void setTotalTime() {
        float useTime = (System.currentTimeMillis() - time) / 1000.0F;
        tvTime.setText(NumberTool.getPointDouble(1, useTime) + "s");
    }

    private void setViewEnabled(boolean enabled) {
        RbInventorySingle.setEnabled(enabled);
        RbInventoryLoop.setEnabled(enabled);
        cbFilter.setEnabled(enabled);
        btnSetFilter.setEnabled(enabled);
        BtClear.setEnabled(enabled);
        cbEPC_Tam.setEnabled(enabled);
        cbCheckIn.setEnabled(enabled);
        cbTidUser.setEnabled(enabled);
        cbReserved.setEnabled(enabled);
        etScanPwd.setEnabled(enabled);
    }

    /**
     * Dừng nhận dạng
     */
    private void stopInventory() {
        if (mContext.loopFlag) {
            mContext.loopFlag = false;
            mContext.bridge.sendStatus(false);
            setViewEnabled(true);
            // Khi đang ghi check-in thì việc quét đã dừng, chỉ cần không cho quét lại.
            if (checkIn.isBusy() || mContext.mReader.stopInventory()) {
                BtInventory.setText(mContext.getString(R.string.btInventory));
            } else {
                UIHelper.ToastMessage(mContext, R.string.uhf_msg_inventory_stop_fail);
            }
        }
    }

    /**
     * Bắt đầu quét lặp theo lệnh từ máy tính.
     *
     * @return true nếu đang quét
     */
    /** Máy tính chọn đọc Reserved trước khi quét: null là tắt, còn lại là access password 8 hex. */
    public void setReservedFromRemote(String pwd) {
        if (pwd != null) {
            etScanPwd.setText(pwd);
            etScanPwd.setError(null);
        }
        cbReserved.setChecked(pwd != null);
    }

    /** Bật/tắt chế độ EPC + TID như tick ô trên màn hình (lưu lại qua listener của ô). */
    public void setTidMode(boolean enabled) {
        cbTidUser.setChecked(enabled);
    }

    public void setCheckInMode(boolean enabled) {
        cbCheckIn.setChecked(enabled);
    }

    @Override
    public void onCheckInResult(CheckInProcessor.Result result) {
        mContext.bridge.sendCheckIn(result);
        if (result.isSuccess()) {
            mContext.peerSync.recordLocal(result.epc, result.tid, result.user, result.event, result.time);
            mContext.playSound(1);
            UIHelper.ToastMessage(mContext, result.event + "\nEPC: " + result.epc
                    + "\nTID: " + (result.tid == null ? "-" : result.tid)
                    + (TagChip.describe(result.tid) == null ? "" : "\nChip: " + TagChip.describe(result.tid)));
        } else {
            mContext.playSound(2);
            UIHelper.ToastMessage(mContext, result.error + " (" + result.errorCode + "): " + result.epc);
        }
        if (mContext.loopFlag && !mContext.mReader.startInventoryTag()) {
            stopInventory();
            UIHelper.ToastMessage(mContext, R.string.uhf_msg_inventory_open_fail);
        }
    }

    public boolean startLoopInventory() {
        if (inventoryFlag != 1) {
            RbInventoryLoop.setChecked(true);
        }
        if (!mContext.loopFlag) {
            readTag();
        }
        return mContext.loopFlag;
    }

    public void stopLoopInventory() {
        if (mContext.loopFlag) {
            readTag();
        }
    }

    /**
     * Kiểm tra EPC có nằm trong danh sách không
     *
     * @param epc Chỉ số
     * @return
     */
    public int checkIsExist(String epc) {
        if (StringUtils.isEmpty(epc)) {
            return -1;
        }
       for(int k=0;k<tempDatas.size();k++){
           if(epc.equals(tempDatas.get(k))){
               return k;
           }
       }
       return -1;
    }



    private String mergeTidEpc(String tid, String epc,String user, String reserved) {
        epcTidUser.add(epc);
        String data="EPC:"+ epc;
        if (!TextUtils.isEmpty(tid) && !tid.equals("0000000000000000") && !tid.equals("000000000000000000000000")) {
            epcTidUser.add(tid);
            data+= "\nTID:" + tid ;
            String chip = TagChip.describe(tid);
            if (chip != null) {
                data += "\nChip: " + chip;
            }
        }
        if(user!=null && user.length()>0) {
            epcTidUser.add(user);
            data+="\nUSER:"+user;
        }
        if (reserved != null && reserved.length() >= 16) {
            data += "\nKill:" + reserved.substring(0, 8) + "  Access:" + reserved.substring(8, 16);
        } else if (reserved != null && reserved.length() > 0) {
            data += "\nReserved:" + reserved;
        }
        return  data;
    }

    @Override
    public void myOnKeyDwon() {
        readTag();
    }


    //-----------------------------
    private int  selectItem=-1;
    public final class ViewHolder {
        public TextView tvEPCTID;
        public TextView tvTagCount;
        public TextView tvTagRssi;
    }

    public class MyAdapter extends BaseAdapter {
        private LayoutInflater mInflater;
        public MyAdapter(Context context) {
            this.mInflater = LayoutInflater.from(context);
        }
        public int getCount() {
            // TODO Auto-generated method stub
            return mContext.tagList.size();
        }
        public Object getItem(int arg0) {
            // TODO Auto-generated method stub
            return mContext.tagList.get(arg0);
        }
        public long getItemId(int arg0) {
            // TODO Auto-generated method stub
            return arg0;
        }
        public View getView(int position, View convertView, ViewGroup parent) {
            ViewHolder holder = null;
            if (convertView == null) {
                holder = new ViewHolder();
                convertView = mInflater.inflate(R.layout.listtag_items, null);
                holder.tvEPCTID = (TextView) convertView.findViewById(R.id.TvTagUii);
                holder.tvTagCount = (TextView) convertView.findViewById(R.id.TvTagCount);
                holder.tvTagRssi = (TextView) convertView.findViewById(R.id.TvTagRssi);
                convertView.setTag(holder);
            } else {
                holder = (ViewHolder) convertView.getTag();
            }

            holder.tvEPCTID.setText((String) mContext.tagList.get(position).get(TAG_EPC_TID));
            holder.tvTagCount.setText((String) mContext.tagList.get(position).get(TAG_COUNT));
            holder.tvTagRssi.setText((String) mContext.tagList.get(position).get(TAG_RSSI));

            if (position == selectItem) {
                convertView.setBackgroundColor(mContext.getResources().getColor(R.color.md_theme_secondaryContainer));
            }
            else {
                convertView.setBackgroundColor(Color.TRANSPARENT);
            }
            return convertView;
        }
        public  void setSelectItem(int select) {
            if(selectItem==select){
                selectItem=-1;
                mContext.uhfInfo.setSelectItem("");
                mContext.uhfInfo.setSelectIndex(selectItem);
            }else {
                selectItem = select;
                mContext.uhfInfo.setSelectItem(mContext.tagList.get(select).get(TAG_EPC));
                mContext.uhfInfo.setSelectIndex(selectItem);
            }

        }
    }




}
