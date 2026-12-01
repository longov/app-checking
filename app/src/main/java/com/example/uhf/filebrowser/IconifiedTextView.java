package com.example.uhf.filebrowser;

import android.content.Context;
import android.graphics.drawable.Drawable;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

public class IconifiedTextView extends LinearLayout {
    // Một file gồm tên file và biểu tượng
    // Dùng một layout tuyến tính theo chiều dọc
    private TextView mText = null;
    private ImageView mIcon = null;

    public IconifiedTextView(Context context, com.example.uhf.filebrowser.IconifiedText aIconifiedText) {
        super(context);
        // Thiết lập kiểu bố cục
        this.setOrientation(HORIZONTAL);
        mIcon = new ImageView(context);
        // Thiết lập ImageView làm biểu tượng của file
        mIcon.setImageDrawable(aIconifiedText.getIcon());
        // Thiết lập vị trí lấp đầy của biểu tượng trong layout này
        mIcon.setPadding(6, 14, 6, 14);
        // Thêm ImageView (biểu tượng) vào layout này
        addView(mIcon, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT,
                LayoutParams.WRAP_CONTENT));
        // Thiết lập tên file, cách lấp đầy, cỡ chữ
        mText = new TextView(context);
        mText.setText(aIconifiedText.getText());
        mText.setPadding(4, 6, 4, 6);
        mText.setTextSize(24);
        mText.setWidth(LayoutParams.WRAP_CONTENT);
        mText.setHeight(LayoutParams.WRAP_CONTENT);
        // Thêm tên file vào layout
        addView(mText, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT,
                LayoutParams.MATCH_PARENT));
    }

    // Thiết lập tên file
    public void setText(String words) {
        mText.setText(words);
    }

    // Thiết lập biểu tượng
    public void setIcon(Drawable bullet) {
        mIcon.setImageDrawable(bullet);
    }
}
