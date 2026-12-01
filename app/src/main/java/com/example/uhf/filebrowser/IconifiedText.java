package com.example.uhf.filebrowser;

import android.graphics.drawable.Drawable;

public class IconifiedText implements Comparable<IconifiedText> {
    /* Tên file */
    private String mText = "";
    /* Biểu tượng của file (ICON) */
    private Drawable mIcon = null;
    /* Có thể chọn hay không */
    private boolean mSelectable = true;

    public IconifiedText(String text, Drawable bullet) {
        mIcon = bullet;
        mText = text;
    }

    // Có thể chọn hay không
    public boolean isSelectable() {
        return mSelectable;
    }

    // Thiết lập có thể chọn hay không
    public void setSelectable(boolean selectable) {
        mSelectable = selectable;
    }

    // Lấy tên file
    public String getText() {
        return mText;
    }

    // Thiết lập tên file
    public void setText(String text) {
        mText = text;
    }

    // Thiết lập biểu tượng
    public void setIcon(Drawable icon) {
        mIcon = icon;
    }

    // Lấy biểu tượng
    public Drawable getIcon() {
        return mIcon;
    }

    // So sánh xem tên file có giống nhau không
    public int compareTo(IconifiedText other) {
        if (this.mText != null)
            return this.mText.compareTo(other.getText());
        else
            throw new IllegalArgumentException();
    }
}
