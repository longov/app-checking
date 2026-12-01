package com.example.uhf.tools;

import java.text.SimpleDateFormat;
import java.util.Date;

public class StringUtils {

    public static String replaceUrlWithPlus(String url) {
        // 1. Xử lý ký tự đặc biệt
        // 2. Loại bỏ sự lộn xộn trong trình duyệt file do đuôi tên file gây ra (đặc biệt với ảnh; nếu không xử lý tương tự thì trên một số điện thoại, mở thư viện ảnh sẽ toàn ảnh cache của chúng ta)
        if (url != null) {
            return url.replaceAll("http://(.)*?/", "")
                    .replaceAll("[.:/,%?&=]", "+").replaceAll("[+]+", "+");
        }
        return null;
    }

    /**
     * Xác thực địa chỉ ip có hợp lệ không
     *
     * @param text Địa chỉ ip
     * @return Thông tin xác thực
     */
    public static Boolean isIP(String text) {
        if (text != null && !text.isEmpty()) {
            // Định nghĩa biểu thức chính quy
            String regex = "^((25[0-5])|(2[0-4]\\d)|(1\\d\\d)|([1-9]\\d)|\\d)(\\.((25[0-5])|(2[0-4]\\d)|(1\\d\\d)|([1-9]\\d)|\\d)){3}$";
            // Kiểm tra địa chỉ ip có khớp biểu thức chính quy không
            if (text.matches(regex)) {
                // Trả về thông tin kiểm tra
                return true;
            } else {
                // Trả về thông tin kiểm tra
                return false;
            }
        }
        // Trả về thông tin kiểm tra
        return false;
    }

    /**
     * Xác thực tên miền có hợp lệ không
     *
     * @param text Tên miền
     * @return Thông tin xác thực
     */
    public static Boolean isDomain(String text) {
        if (text != null && !text.isEmpty()) {
            // Định nghĩa biểu thức chính quy
            String regex = "^([a-zA-Z0-9\\.\\-]+(\\:[a-zA-Z0-9\\.&amp;%\\$\\-]+)*@)*((25[0-5]|2[0-4][0-9]|[0-1]{1}[0-9]{2}|[1-9]{1}[0-9]{1}|[1-9])\\.(25[0-5]|2[0-4][0-9]|[0-1]{1}[0-9]{2}|[1-9]{1}[0-9]{1}|[1-9]|0)\\.(25[0-5]|2[0-4][0-9]|[0-1]{1}[0-9]{2}|[1-9]{1}[0-9]{1}|[1-9]|0)\\.(25[0-5]|2[0-4][0-9]|[0-1]{1}[0-9]{2}|[1-9]{1}[0-9]{1}|[0-9])|localhost|([a-zA-Z0-9\\-]+\\.)*[a-zA-Z0-9\\-]+\\.(com|edu|gov|int|mil|net|org|biz|arpa|info|name|pro|aero|coop|museum|[a-zA-Z]{2}))$";
            // Kiểm tra tên miền có khớp biểu thức chính quy không
            if (text.matches(regex)) {
                // Trả về thông tin kiểm tra
                return true;
            } else {
                // Trả về thông tin kiểm tra
                return false;
            }
        }
        // Trả về thông tin kiểm tra
        return false;
    }

    public static boolean isEmpty(CharSequence cs) {

        return cs == null || cs.length() == 0;

    }

    public static boolean isNotEmpty(CharSequence cs) {
        return !StringUtils.isEmpty(cs);
    }

    public static String trim(String str) {

        return str == null ? null : str.trim();

    }

    /**
     * Chuyển chuỗi thành số nguyên
     *
     * @param str
     * @param defValue
     * @return
     */
    public static int toInt(String str, int defValue) {
        try {
            return Integer.parseInt(str);
        } catch (Exception e) {
        }
        return defValue;
    }

    /**
     * Chuyển đối tượng thành số nguyên
     *
     * @param obj
     * @return Trả về 0 nếu chuyển đổi lỗi
     */
    public static int toInt(Object obj) {
        if (obj == null)
            return 0;
        return toInt(obj.toString(), 0);
    }

    /**
     * Chuyển đối tượng thành số nguyên
     *
     * @param obj
     * @return Trả về 0 nếu chuyển đổi lỗi
     */
    public static long toLong(String obj) {
        try {
            return Long.parseLong(obj);
        } catch (Exception e) {
        }
        return 0;
    }

    /**
     * Chuyển ký tự thành double
     *
     * @param obj
     * @return Trả về 0 nếu chuyển đổi lỗi
     */
    public static double toDouble(String obj) {
        try {
            return Double.parseDouble(obj);
        } catch (Exception e) {
        }
        return 0;
    }

    /**
     * Chuyển chuỗi thành giá trị boolean
     *
     * @param b
     * @return Trả về false nếu chuyển đổi lỗi
     */
    public static boolean toBool(String b) {
        try {
            return Boolean.parseBoolean(b);
        } catch (Exception e) {
        }
        return false;
    }

    /**
     * Kiểm tra có phải số nguyên INT không
     *
     * @param val
     * @return
     */
    public static Boolean isInt(String val) {
        try {
            Integer.parseInt(val);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static String getTimeString() {
        SimpleDateFormat formatter = new SimpleDateFormat("yyyyMMddHHmmss");
        Date curDate = new Date(System.currentTimeMillis());// Lấy thời gian hiện tại
        return formatter.format(curDate);
    }

    public static String getTimeFormat(long time) {
        SimpleDateFormat formatter = new SimpleDateFormat("yyyy MM dd HH:mm:ss");
        Date curDate = new Date(time);// Lấy thời gian hiện tại
        return formatter.format(curDate);
    }

    /**
     * Kiểm tra có phải thập lục phân không
     *
     * @param str
     * @return
     */
    public static boolean isHexNumber(String str) {
        boolean flag = false;
        for (int i = 0; i < str.length(); i++) {
            char cc = str.charAt(i);
            if (cc == '0' || cc == '1' || cc == '2' || cc == '3' || cc == '4'
                    || cc == '5' || cc == '6' || cc == '7' || cc == '8'
                    || cc == '9' || cc == 'A' || cc == 'B' || cc == 'C'
                    || cc == 'D' || cc == 'E' || cc == 'F' || cc == 'a'
                    || cc == 'b' || cc == 'c' || cc == 'c' || cc == 'd'
                    || cc == 'e' || cc == 'f') {
                flag = true;
            }
        }
        return flag;
    }

    /**
     * Chuyển chuỗi thập lục phân thành mảng char
     *
     * @param s
     * @return
     */
    public static char[] HexStringToChars(String s) {
        char[] bytes;
        bytes = new char[s.length() / 2];

        for (int i = 0; i < bytes.length; i++) {
            bytes[i] = (char) Integer.parseInt(s.substring(2 * i, 2 * i + 2),
                    16);
        }

        return bytes;
    }

}
