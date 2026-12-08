# Fast-track: Quét thẻ tại cổng (check-in / check-out)

> Hướng dẫn cho FE của thiết bị cổng: cách gọi API khi đầu đọc quét được thẻ, cách hiểu từng kết quả và cách xem nhật ký ra/vào.
>
> Điều kiện trước: thẻ đã được đăng ký TID (xem `fast-track-register-tid.md`), EPC đã ghi lên chip, và người dùng đã liên kết thẻ trong app.

## Tóm tắt flow

```
Thiết bị cổng                                       BE
    │                                                │
    │  đầu đọc đọc chip → TID + EPC                  │
    │  POST /fast-track-scans                        │
    │  {tid, epc, action, eventId}                   │
    │───────────────────────────────────────────────►│ 1. EPC có khớp TID?          ✗ → epc_mismatch
    │                                                │ 2. Thẻ đã bị thu hồi?        ✓ → revoked
    │                                                │ 3. Thẻ tồn tại + đã liên kết? ✗ → not_issued
    │                                                │ 4. (check-in) Loại thẻ được vào sự kiện? ✗ → card_type_not_valid
    │                                                │ 5. Vừa quét trong 5 giây?    ✓ → duplicate
    │                                                │ 6. Check-in:  có vé fast-track? → checked_in / already_checked_in / no_ticket
    │                                                │    Check-out: đang ở trong?     → checked_out / not_checked_in
    │◄───────────────────────────────────────────────│
    │  200 {result, at, checkedInAt, user}           │
    │                                                │
    │  hiển thị kết quả cho nhân viên cổng           │
```

Mọi kết quả nghiệp vụ (kể cả bị từ chối) đều là **HTTP 200**, phân biệt bằng trường `result`. Chỉ lỗi xác thực, body sai, hoặc hệ thống vé bị sập mới trả mã lỗi.

## Xác thực

Thiết bị cổng **không** dùng JWT của người dùng. Mỗi request gửi 2 header:

```
X-Device-Token: <token do BE cấp>
X-Device-Id: cong-1
```

| Header | Giá trị |
|---|---|
| `X-Device-Token` | Token dùng chung cho mọi thiết bị cổng, BE cấp qua kênh riêng. Không hard-code trong source, không log ra |
| `X-Device-Id` | Mã của cổng, do FE tự đặt và **cố định cho mỗi thiết bị**. 1–64 ký tự, chỉ gồm chữ, số, `_`, `-`. Ví dụ `cong-1`, `gate_vip_02`. BE lưu mã này vào nhật ký ra/vào |

Sai hoặc thiếu bất kỳ header nào → `401` với cùng một thông báo `Invalid or missing device credentials` (BE cố ý không nói rõ sai phần nào).

## 1. Quét thẻ

```
POST /api/v1/fast-track-scans
X-Device-Token: <token>
X-Device-Id: cong-1
```

```json
{
  "tid": "E2003412012C170002BB24A5",
  "epc": "8D39A01BB89EB392DBE9A6CB",
  "action": "checkin",
  "eventId": "7b1e4c2a-9f3d-4a6b-8c5e-1d2f3a4b5c6d"
}
```

| Trường | Bắt buộc | Giá trị |
|---|---|---|
| `tid` | Có | TID đọc được từ chip, hex 16–64 ký tự. Hoa/thường đều được, BE tự bỏ khoảng trắng và chuyển sang chữ hoa |
| `epc` | Có | EPC đọc được từ chip, đúng 24 ký tự hex. Hoa/thường đều được |
| `action` | Có | `checkin` (cổng vào) hoặc `checkout` (cổng ra) |
| `eventId` | Có | Session id (UUID) của sự kiện mà cổng đang phục vụ. Cấu hình một lần trên thiết bị |

Response `200`:

```json
{
  "data": {
    "result": "checked_in",
    "at": "2026-12-07T08:01:10.000Z",
    "checkedInAt": null,
    "user": {
      "id": "665f1c2b9a3e4d5f6a7b8c9d",
      "name": "Nguyễn Văn A",
      "phone": "+84900000001",
      "email": "a@example.com",
      "ticketCode": "CNC-0001",
      "seatZone": "VIP"
    }
  },
  "success": true,
  "status": 200,
  "timestamp": 1796630470000
}
```

| Trường | Giá trị |
|---|---|
| `result` | Kết quả quét, xem bảng bên dưới |
| `at` | Thời điểm BE xử lý lượt quét (UTC). Dùng giờ này để hiển thị, không dùng giờ máy |
| `checkedInAt` | Chỉ có giá trị khi `result = already_checked_in`: thời điểm check-in trước đó. Các trường hợp khác là `null` |
| `user` | Người giữ thẻ. `null` khi BE không xác định được người giữ (xem bảng) |
| `user.id` | User id trong hệ thống |
| `user.name` | Tên hiển thị, có thể `null` |
| `user.phone` | Số điện thoại đã KYC, dạng E.164. `null` nếu người dùng chưa KYC |
| `user.email` | Có thể `null` |
| `user.ticketCode` | Mã vé fast-track. `null` khi không có vé đi kèm kết quả này |
| `user.seatZone` | Khu vực (zone), nếu không có zone thì là tên loại vé. `null` khi không có vé |

### Các giá trị `result`

| `result` | Ý nghĩa | `user` | `ticketCode` / `seatZone` | Cho qua? |
|---|---|---|---|---|
| `checked_in` | Check-in thành công | Có | Có (vé vừa dùng để vào) | ✅ |
| `checked_out` | Check-out thành công | Có | Có (vé đã dùng lúc vào) | ✅ |
| `already_checked_in` | Người này đang ở trong sự kiện, chưa check-out | Có | Có (vé lúc vào lần trước) | ❌ — xem `checkedInAt` |
| `not_checked_in` | Check-out nhưng người này chưa check-in (hoặc đã check-out rồi) | Có | `null` | Tuỳ quy định cổng |
| `no_ticket` | Thẻ hợp lệ nhưng người giữ không có vé fast-track cho sự kiện này | Có | `null` | ❌ |
| `duplicate` | Cùng thẻ, cùng sự kiện, cùng `action` vừa được quét trong 5 giây trước | Có | `null` | Giữ nguyên kết quả trước, xem mục "Quét trùng" |
| `card_type_not_valid` | Loại thẻ không được phép vào sự kiện này (chỉ xảy ra khi `checkin`) | `null` | — | ❌ |
| `revoked` | Thẻ đã bị admin thu hồi | `null` | — | ❌ |
| `not_issued` | TID chưa từng được đăng ký, hoặc thẻ chưa được người dùng liên kết trong app | `null` | — | ❌ |
| `epc_mismatch` | EPC không khớp với TID: thẻ giả, EPC chép sang chip khác, hoặc đọc chip lỗi | `null` | — | ❌ — nên cho quét lại một lần |

BE kiểm tra theo đúng thứ tự trong sơ đồ ở trên và dừng ở bước đầu tiên không đạt, nên mỗi lượt quét chỉ có một `result`.

### Lỗi

| Lỗi | Khi nào | `message` | FE xử lý |
|---|---|---|---|
| `400` | Body sai: thiếu trường, `tid`/`epc` không phải hex hoặc sai độ dài, `action` không hợp lệ, `eventId` không phải UUID | Chi tiết validation | Lỗi phía thiết bị/cấu hình, không quét lại |
| `401` | Sai hoặc thiếu `X-Device-Token` / `X-Device-Id` | `Invalid or missing device credentials` | Kiểm tra cấu hình thiết bị |
| `503` | Hệ thống vé tạm thời không phản hồi (chỉ xảy ra khi `checkin`) | `Ticket lookup is temporarily unavailable` | **Cho quét lại ngay**, không coi là "không có vé" |

Body lỗi có dạng chung:

```json
{
  "code": "…",
  "message": "Ticket lookup is temporarily unavailable",
  "errors": ["Ticket lookup is temporarily unavailable"],
  "status": 503,
  "success": false,
  "path": "/api/v1/fast-track-scans",
  "timestamp": 1796630470000
}
```

## 2. Các hành vi cần lưu ý

### Quét trùng (`duplicate`)

Đầu đọc RFID thường đọc một thẻ nhiều lần trong một lần đi qua. BE chặn lặp theo bộ **(`eventId`, `tid`, `action`)** trong **5 giây**, tính từ lần quét đầu tiên:

- Lần quét đầu: BE xử lý bình thường và trả kết quả thật.
- Các lần quét sau trong 5 giây: trả `duplicate`, **bất kể** lần đầu ra kết quả gì (kể cả `no_ticket` hay `already_checked_in`).
- `duplicate` chỉ có thông tin người giữ, không có vé và không cho biết kết quả lần đầu.

Gợi ý: FE nên lưu kết quả gần nhất theo từng TID, khi nhận `duplicate` thì giữ nguyên màn hình của kết quả trước thay vì hiển thị một trạng thái mới. FE cũng có thể tự lọc các lần đọc trùng TID trong vài giây trước khi gọi API để giảm tải.

Lưu ý:

- Chặn lặp tính riêng cho từng `action`: quét `checkin` rồi `checkout` ngay cùng một thẻ vẫn được xử lý cả hai.
- Chặn lặp chỉ áp dụng cho các bước 5–6. Thẻ bị từ chối ở bước 1–4 (`epc_mismatch`, `revoked`, `not_issued`, `card_type_not_valid`) không bao giờ ra `duplicate`.
- Khi BE trả `503`, khoá chặn lặp được gỡ ngay, nên quét lại liền sẽ được xử lý thật, không bị `duplicate`.

### Ra vào nhiều lần

- Trạng thái "đang ở trong" tính theo **người dùng và sự kiện**, không theo thẻ. Một người có nhiều thẻ (khác loại) đã check-in bằng thẻ A thì quét thẻ B sẽ ra `already_checked_in`.
- Sau khi `checked_out`, người đó có thể `checkin` lại bình thường. Mỗi lần check-in, BE lấy lại vé fast-track mới nhất của họ.
- `checkout` khi chưa vào, hoặc check-out hai lần (cách nhau quá 5 giây) → `not_checked_in`.

### Giới hạn loại thẻ chỉ áp dụng khi vào

`card_type_not_valid` chỉ xảy ra với `action = checkin`. Khi `checkout`, BE bỏ qua kiểm tra loại thẻ để người đã ở trong luôn ra được.

### Hai cổng quét cùng lúc

Nếu cùng một người được quét ở hai cổng vào gần như cùng lúc, chỉ một cổng nhận `checked_in`, cổng kia nhận `already_checked_in` hoặc `duplicate`. FE không cần xử lý gì thêm.

## 3. Nhật ký ra/vào

```
GET /api/v1/fast-track-checkins?eventId=<eventId>&offset=0&limit=20
X-Device-Token: <token>
X-Device-Id: cong-1
```

| Query | Bắt buộc | Giá trị |
|---|---|---|
| `eventId` | Không | Lọc theo sự kiện (UUID). Bỏ trống = mọi sự kiện |
| `offset` | Không | Mặc định `0` |
| `limit` | Không | Mặc định `20`, tối đa `100` |

Chỉ các lượt **thành công** (`checked_in`, `checked_out`) được ghi vào nhật ký. Các lượt bị từ chối hoặc `duplicate` không có ở đây. Sắp xếp mới nhất trước.

Response `200`:

```json
{
  "data": {
    "total": 1,
    "limit": 20,
    "offset": 0,
    "results": [
      {
        "id": "6760a1b2c3d4e5f6a7b8c9d0",
        "direction": "in",
        "deviceId": "cong-1",
        "eventId": "7b1e4c2a-9f3d-4a6b-8c5e-1d2f3a4b5c6d",
        "at": "2026-12-07T08:01:10.000Z",
        "userId": "665f1c2b9a3e4d5f6a7b8c9d",
        "name": "Nguyễn Văn A",
        "tid": "E2003412012C170002BB24A5"
      }
    ]
  },
  "success": true,
  "status": 200,
  "timestamp": 1796630470000
}
```

| Trường | Giá trị |
|---|---|
| `total` | Tổng số lượt khớp bộ lọc, dùng để tính số trang |
| `results[].direction` | `in` (check-in) hoặc `out` (check-out) |
| `results[].deviceId` | `X-Device-Id` của cổng đã quét |
| `results[].at` | Thời điểm ghi nhận (UTC) |
| `results[].name` | Tên hiển thị hiện tại của người dùng, có thể `null` |

## Checklist cho FE

- [ ] Cấu hình mỗi thiết bị: `X-Device-Token`, `X-Device-Id` (duy nhất cho mỗi cổng), `eventId`, và chế độ `checkin` / `checkout`.
- [ ] Gửi nguyên `tid` và `epc` đọc từ chip, không tự tính EPC.
- [ ] Hiển thị theo `result`, không theo HTTP status (mọi kết quả nghiệp vụ đều là `200`).
- [ ] `duplicate` → giữ màn hình của kết quả trước cho TID đó.
- [ ] `503` → cho quét lại ngay, không hiển thị "không có vé".
- [ ] `already_checked_in` → hiển thị cả `checkedInAt`.
- [ ] Xử lý `user`, `name`, `phone`, `email`, `ticketCode`, `seatZone` có thể `null`.
