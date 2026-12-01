# UHF RFID: điểm danh qua máy quét C5

```
Máy quét ──USB/Bluetooth── agent (máy tính cạnh máy quét) ──WebSocket──┐
Máy quét (app UHF, Wi-Fi) ─────────────── WebSocket (giai đoạn 2) ─────┤
                                                                       ▼
Server (docker compose):  proxy Caddy ── web Next.js ── API NestJS ── Postgres
                              ▲
                     Trình duyệt ở bất kỳ đâu
```

| Thư mục | Vai trò |
| --- | --- |
| `api/` | NestJS: người dùng, thẻ, điểm danh, đăng nhập, cổng WebSocket `/devices` cho máy quét, sự kiện trực tiếp `/live/events` |
| `web/` | Next.js: giao diện giám sát, người dùng, hồ sơ, lịch sử |
| `agent/` | Chạy trên máy tính cạnh máy quét, nối máy quét qua USB hoặc Bluetooth tới API |
| `shared/contract.d.ts` | Kiểu dữ liệu dùng chung cho cả ba |
| `deploy/Caddyfile` | `/api/*` tới API, `/devices` tới API, còn lại tới web |

## Chạy server

```bash
cp .env.example .env      # đổi mật khẩu, tạo SESSION_SECRET và DEVICE_TOKEN bằng openssl rand -hex 32
docker compose up -d --build
```

Mở http://localhost:8080 và đăng nhập bằng `ADMIN_PASSWORD`. Khi demo có thể đặt `AUTH_ENABLED=0` để vào thẳng không cần đăng nhập, và để trống `DEVICE_TOKEN` để máy quét kết nối không cần token; đừng làm vậy trên server mở ra Internet. Trên server có tên miền, đặt `SITE_ADDRESS=ten-mien.vn`, `HTTP_PORT=80`, `HTTPS_PORT=443`, `COOKIE_SECURE=1` để Caddy tự cấp HTTPS.

Dữ liệu Postgres nằm trong volume `uhf_db-data`. API tự chạy migration khi khởi động (`api/src/database/migrations.ts`), thêm thay đổi schema bằng một phiên bản mới, không sửa phiên bản cũ.

### Deploy lên server nhỏ (droplet)

`deploy/api.compose.yml` chạy Postgres, API, web và Caddy ở cổng 80/443 trên server, code nằm ở `/opt/uhf`, `.env` ở `/opt/uhf/.env` (symlink `deploy/.env`). Server 512 MB RAM không đủ bộ nhớ để build web, nên build image web trên máy mình rồi chuyển lên:

```bash
rsync -az --delete --exclude node_modules --exclude dist --exclude .next --exclude .env --exclude web/data \
  --relative api web shared deploy/api.compose.yml deploy/Caddyfile .dockerignore root@<server>:/opt/uhf/
docker buildx build --platform linux/amd64 -f web/Dockerfile -t uhf-api-web:latest --load .
docker save uhf-api-web:latest | gzip | ssh root@<server> 'gunzip | docker load'
ssh root@<server> 'cd /opt/uhf && docker compose -f deploy/api.compose.yml build api && docker compose -f deploy/api.compose.yml up -d --no-build'
```

Với tên miền, đặt `SITE_ADDRESS="ten-mien.vn, www.ten-mien.vn"` và `COOKIE_SECURE=1` trong `.env`, Caddy tự lấy chứng chỉ HTTPS. Agent dùng địa chỉ `https://ten-mien.vn` và `DEVICE_TOKEN` của server.

## App UHF Agent (máy tính cạnh máy quét)

App desktop gói sẵn agent và giao diện: nhập địa chỉ server, chọn USB hoặc Bluetooth, xem trạng thái máy quét và mở trang quản lý ngay trong app. App nhớ cấu hình, mở lên là tự kết nối, thoát thì trả cổng USB và kết nối Bluetooth.

```bash
cd agent
npm install
npm run app     # chạy thử
npm run dist    # đóng gói thành agent/release/UHF Agent-<phiên bản>-arm64.dmg
```

App được ký ad-hoc, chưa ký bằng chứng chỉ Apple, nên lần đầu mở trên máy khác phải bấm chuột phải vào app rồi chọn Open. Lần đầu dùng Bluetooth, macOS sẽ hỏi quyền Bluetooth cho UHF Agent.

## Chạy agent bằng dòng lệnh

```bash
cd agent
cp .env.example .env      # UHF_SERVER=ws://<server>:8080/devices (wss:// khi có HTTPS), UHF_DEVICE_TOKEN như trên server
npm install
npm start
```

- USB: cắm cáp, agent tự bắt tay Android Open Accessory. Không chạy cùng lúc với chương trình khác giữ cổng USB.
- Bluetooth: lần đầu phải chấp nhận ghép nối trên máy tính và máy quét. Ứng dụng chạy agent cần quyền Bluetooth trên macOS.
- Agent tự kết nối lại khi mất mạng và giữ tạm tối đa 500 dòng trong lúc mất kết nối.

## Phát triển

```bash
docker compose up -d db api   # API ở 127.0.0.1:4000
cd web && npm run dev         # http://127.0.0.1:8765, /api được chuyển tới API
```

## Lưu ý

- Giữ `usb` ở bản 2.x trong agent. Bản 3.x làm mất dữ liệu sau mỗi lần đọc hết thời gian chờ.
- Check-in bật theo từng máy quét trên trang Giám sát, do server quyết định nên app không ghi vào thẻ.
- Khối "Cài đặt máy quét" trên trang Giám sát đọc và ghi cài đặt đầu đọc (công suất, vùng tần số, giao thức, tham số liên kết, session/target, dữ liệu đọc, FastID, TagFocus) qua lệnh `settings` và `set <mục> <giá trị>` gửi xuống app. Cần app UHF bản có `ReaderSettings.java`, và chỉ đổi được khi máy không quét.
- Cổng 4000 (API) và 5432 (Postgres) chỉ mở cho chính máy chủ; bên ngoài chỉ vào được qua proxy.
