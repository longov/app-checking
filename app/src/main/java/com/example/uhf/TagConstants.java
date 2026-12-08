package com.example.uhf;

/** Hằng số cho việc đọc thẻ. */
public final class TagConstants {
    /** Mật khẩu Kill/Access (8 hex) dùng khi build không có UHF_TAG_PASSWORD (env hoặc local.properties). */
    public static final String DEFAULT_TAG_PASSWORD = "87654321";

    private TagConstants() {
    }

    /** UHF_TAG_PASSWORD lúc build nếu hợp lệ, không thì DEFAULT_TAG_PASSWORD. */
    public static String tagPassword() {
        return BuildConfig.TAG_PASSWORD.matches("[0-9A-F]{8}") ? BuildConfig.TAG_PASSWORD : DEFAULT_TAG_PASSWORD;
    }
}
