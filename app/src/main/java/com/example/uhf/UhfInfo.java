package com.example.uhf;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

public class UhfInfo {
    private ArrayList<HashMap<String, String>> tagList = null;
    private long time;//Thời gian kiểm kê
    private int count=0;//Số lần đọc
    private int tagNumber=0; //Số lượng thẻ
    private int selectIndex=-1;//Chỉ số của thẻ được chọn
    private List<String> tempDatas;
    private String selectItem;

    public ArrayList<HashMap<String, String>> getTagList() {
        return tagList;
    }

    public void setTagList(ArrayList<HashMap<String, String>> tagList) {
        this.tagList = tagList;
    }

    public long getTime() {
        return time;
    }

    public void setTime(long time) {
        this.time = time;
    }

    public int getCount() {
        return count;
    }

    public void setCount(int count) {
        this.count = count;
    }

    public int getTagNumber() {
        return tagNumber;
    }

    public void setTagNumber(int tagNumber) {
        this.tagNumber = tagNumber;
    }

    public int getSelectIndex() {
        return selectIndex;
    }

    public void setSelectIndex(int selectIndex) {
        this.selectIndex = selectIndex;
    }

    public List<String> getTempDatas() {
        return tempDatas;
    }

    public void setTempDatas(List<String> tempDatas) {
        this.tempDatas = tempDatas;
    }

    public String getSelectItem() {
        return selectItem;
    }

    public void setSelectItem(String selectItem) {
        this.selectItem = selectItem;
    }
}
