/** Phiên đăng nhập hết hạn thì quay về trang đăng nhập, giữ lại trang đang xem. */
export function redirectToLogin() {
  if (window.location.pathname === "/login") return;
  const next = window.location.pathname + window.location.search;
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

/** Gửi JSON tới API. @returns thông báo lỗi để hiện cho người dùng, hoặc dữ liệu trả về. */
export async function sendJson<T = unknown>(
  method: string,
  url: string,
  body: object = {},
): Promise<{ error: string } | { error: null; data: T }> {
  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 401 && !url.endsWith("/auth/login")) {
      redirectToLogin();
      return { error: "Phiên đăng nhập đã hết hạn." };
    }
    const data = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok) return { error: data.error ?? `Lỗi ${response.status}` };
    return { error: null, data };
  } catch {
    return { error: "Không gọi được server" };
  }
}

/** Gửi file nhị phân, ví dụ ảnh đại diện. */
export async function sendBlob(method: string, url: string, blob: Blob): Promise<string | null> {
  try {
    const response = await fetch(url, { method, headers: { "Content-Type": blob.type }, body: blob });
    if (response.status === 401) {
      redirectToLogin();
      return "Phiên đăng nhập đã hết hạn.";
    }
    if (response.ok) return null;
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    return data.error ?? `Lỗi ${response.status}`;
  } catch {
    return "Không gọi được server";
  }
}

export const dateTime = (at: number) => new Date(at).toLocaleString("vi-VN", { hour12: false });
