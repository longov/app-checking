/** Mật khẩu Kill/Access (8 hex) dùng khi không đọc được UHF_TAG_PASSWORD từ biến môi trường hoặc .env. */
export const DEFAULT_TAG_PASSWORD = "87654321";

/** API vé (Fanos ticketing): danh sách show và chi tiết show kèm các phiên (session). Không cần token. */
export const TICKETING_API = "https://misc.fanos.vn/api/v1/ticketing";

/** BE mint thẻ fast-track (staging), dùng khi .env không có FAST_TRACK_API_URL. */
export const DEFAULT_FAST_TRACK_API_URL = "https://fanos-api-stg.coin98.tech";
/** Loại thẻ mặc định khi chưa chọn. */
export const DEFAULT_FAST_TRACK_TYPE = "gold";
