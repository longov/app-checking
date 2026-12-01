package com.example.uhf.filebrowser;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;

import java.util.ArrayList;
import java.util.List;

//Dùng BaseAdapter để lưu các file đã lấy được
public class IconifiedTextListAdapter extends BaseAdapter {
    private Context mContext = null;
    // Danh sách dùng để hiển thị file
    private List<com.example.uhf.filebrowser.IconifiedText> mItems = new ArrayList<com.example.uhf.filebrowser.IconifiedText>();

    public IconifiedTextListAdapter(Context context) {
        mContext = context;
    }

    // Thêm một mục (một file)
    public void addItem(com.example.uhf.filebrowser.IconifiedText it) {
        mItems.add(it);
    }

    // Thiết lập danh sách file
    public void setListItems(List<com.example.uhf.filebrowser.IconifiedText> lit) {
        mItems = lit;
    }

    // Lấy số lượng file, tức số phần tử của danh sách
    public int getCount() {
        return mItems.size();
    }

    // Lấy một file
    public Object getItem(int position) {
        return mItems.get(position);
    }

    // Có thể chọn tất cả hay không
    public boolean areAllItemsSelectable() {
        return false;
    }

    // Kiểm tra file được chỉ định có đang được chọn không
    public boolean isSelectable(int position) {
        return mItems.get(position).isSelectable();
    }

    // Lấy ID của một file
    public long getItemId(int position) {
        return position;
    }

    // Ghi đè phương thức getView để trả về một đối tượng IconifiedTextView (layout file tự định nghĩa của chúng ta)
    public View getView(int position, View convertView, ViewGroup parent) {
        com.example.uhf.filebrowser.IconifiedTextView btv;
        if (convertView == null) {
            btv = new com.example.uhf.filebrowser.IconifiedTextView(mContext, mItems.get(position));
        } else {
            btv = (com.example.uhf.filebrowser.IconifiedTextView) convertView;
            btv.setText(mItems.get(position).getText());
            btv.setIcon(mItems.get(position).getIcon());
        }
        return btv;
    }
}
