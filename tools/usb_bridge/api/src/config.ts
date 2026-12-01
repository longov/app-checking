function required(name: string, minLength = 1) {
  const value = process.env[name];
  if (!value || value.length < minLength) {
    throw new Error(`Thiếu biến môi trường ${name} (tối thiểu ${minLength} ký tự), xem .env.example`);
  }
  return value;
}

/** Đặt AUTH_ENABLED=0 để bỏ đăng nhập khi demo, ai vào được web cũng sửa được dữ liệu. */
const authEnabled = process.env.AUTH_ENABLED !== "0";

export const config = {
  authEnabled,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://uhf:uhf@127.0.0.1:5432/uhf",
  /** Mật khẩu đăng nhập trang quản trị. */
  adminPassword: authEnabled ? required("ADMIN_PASSWORD", 8) : "",
  /** Khoá ký cookie phiên đăng nhập. */
  sessionSecret: authEnabled ? required("SESSION_SECRET", 32) : "",
  /** Token mà agent và app trên máy quét phải gửi khi kết nối /devices. Để trống thì máy quét nào cũng kết nối được. */
  deviceToken: process.env.DEVICE_TOKEN ? required("DEVICE_TOKEN", 16) : "",
  /** Bật khi web chạy sau HTTPS. */
  cookieSecure: process.env.COOKIE_SECURE === "1",
};
