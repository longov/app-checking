package com.example.uhf;

import com.rscja.deviceapi.UhfBase;

public class ErrorCodeManage {
    public static String getMessage(int errorCode){
         switch (errorCode){
             case UhfBase.ErrorCode.ERROR_NO_TAG:
                 return "Không tìm thấy thẻ!";
             case UhfBase.ErrorCode.ERROR_INSUFFICIENT_PRIVILEGES:
                 return "Không có quyền truy cập!";
             case UhfBase.ErrorCode.ERROR_MEMORY_OVERRUN:
                 return "Vùng dữ liệu vượt giới hạn!";
             case UhfBase.ErrorCode.ERROR_MEMORY_LOCK:
                 return "Vùng dữ liệu đã bị khóa!";
             case UhfBase.ErrorCode.ERROR_TAG_NO_REPLY:
                 return "Thẻ không phản hồi!";
             case UhfBase.ErrorCode.ERROR_PASSWORD_IS_INCORRECT:
                 return "Mật khẩu không đúng!";
             case UhfBase.ErrorCode.ERROR_RESPONSE_BUFFER_OVERFLOW:
                 return "Tràn bộ đệm!";
             case UhfBase.ErrorCode.ERROR_NO_ENOUGH_POWER_ON_TAG:
                 return "Thẻ không đủ năng lượng!";
             case UhfBase.ErrorCode.ERROR_OPERATION_FAILED:
                 return "Thao tác thất bại!";
                 default:
                     return "Thất bại!";

         }
    }
}
