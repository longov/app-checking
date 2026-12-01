# Thêm các quy tắc ProGuard riêng của dự án tại đây.
# Mặc định, các cờ trong file này được nối thêm vào các cờ được chỉ định
# in D:\soft\android\sdk/tools/proguard/proguard-android.txt
# Có thể sửa đường dẫn include và thứ tự bằng cách thay đổi chỉ thị
# proguardFiles trong build.gradle.
#
# Xem chi tiết tại
#   http://developer.android.com/guide/developing/tools/proguard.html

# Thêm các tùy chọn keep riêng của dự án tại đây:

# Nếu dự án dùng WebView với JS, hãy bỏ comment phần dưới đây
# và chỉ định tên đầy đủ của lớp cho interface JavaScript
# lớp:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

-dontwarn com.imagealgorithmlab.**
-dontwarn com.hsm.**
-dontwarn com.rscja.deviceapi.**
-keep class com.hsm.** {*; }
-keep class com.rscja.deviceapi.** {*; }
# Đầu đọc QR: SDK chọn lớp theo chip (qcom/mtk) lúc chạy.
-dontwarn com.rscja.**
-keep class com.rscja.barcode.** {*; }
-keep class com.rscja.team.** {*; }
-keep interface com.rscja.ht.ui.JavascriptInterface {*;}
-keep class * implements com.rscja.ht.ui.JavascriptInterface {*;}

#Jar xuất dữ liệu
-keep class common.** { *; }
-keep class jxl.** { *; }
-keep class aavax.**{*;}
-keep class com.**{*;}
-keep class org.**{*;}
-keep class schemaorg_apache_xmlbeans.system.**{*;}
-keep interface org.**{*;}