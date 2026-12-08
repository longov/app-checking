# Phase 2: Tại sự kiện (check-in / checkout)

> Làm tại cổng sự kiện: quét thẻ khi người vào/ra, BE quyết định cho qua hay không. Dùng token thiết bị, không dùng JWT.

## TID và EPC

> Hai mã trên thẻ mà FE đọc và gửi lên BE.

| | Là gì | Ví dụ |
|---|---|---|
| **TID** | Mã định danh chip, nhà sản xuất ghi sẵn, không đổi được. Mỗi thẻ một TID riêng | `E2003412012C170002BB24A5` |
| **EPC** | Mã ghi được trên thẻ (96 bit, 24 ký tự hex). BE sinh EPC từ TID: `HMAC-SHA256(khoá bí mật, TID)`, lấy 12 byte đầu | `8D39A01BB89EB392DBE9A6CB` |

Thẻ thật: EPC trên thẻ khớp HMAC của TID. Thẻ giả hoặc chép EPC sang thẻ khác thì không khớp.

## Flow FE

> Các bước FE thực hiện theo thứ tự, kèm request gọi ở mỗi bước.

1. Cấu hình thiết bị một lần: `X-Device-Token`, `X-Device-Id`, `eventId`.
2. Chọn chế độ **Check-in** hoặc **Check-out** → bấm Bắt đầu.
3. Thẻ vào vùng đọc → đọc TID + EPC → gọi **Request 1**.
4. Hiện theo `result` + thông tin người (tên, SĐT, mã vé, khu ghế).
5. Xem nhật ký ra/vào → gọi **Request 2**.

---

## Xác thực

> Header gửi kèm mọi request của Phase 2.

```
X-Device-Token: <DEVICE_TOKEN>
X-Device-Id: cong-1
```

| Header | Giá trị |
|---|---|
| `X-Device-Token` | Token dùng chung cho mọi thiết bị cổng, BE cấp |
| `X-Device-Id` | Mã cổng, FE tự đặt, cố định cho mỗi thiết bị. 1–64 ký tự (chữ, số, `_`, `-`) |

Sai hoặc thiếu header → `401 Invalid or missing device credentials`.

## Request 1. Gửi lượt quét

> Gửi mỗi lần thẻ đi qua cổng. BE kiểm tra thẻ thật/giả, trạng thái thẻ, loại thẻ, vé và luật vào/ra rồi trả kết quả cùng thông tin người giữ thẻ.

```
POST /api/v1/fast-track-scans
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
| `tid` | Có | TID đọc được, hex 16–64 ký tự |
| `epc` | Có | EPC đọc được, đúng 24 ký tự hex |
| `action` | Có | `checkin` (cổng vào) hoặc `checkout` (cổng ra) |
| `eventId` | Có | Session id (UUID) của sự kiện cổng đang phục vụ |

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

| Trường | Ý nghĩa |
|---|---|
| `result` | Kết quả lượt quét, xem bảng dưới |
| `at` | Thời điểm BE xử lý (UTC) |
| `checkedInAt` | Thời điểm check-in trước đó, chỉ có khi `result = already_checked_in` |
| `user` | Người giữ thẻ, `null` khi thẻ bị từ chối ở bước kiểm tra thẻ |
| `user.ticketCode` | Mã vé fast-track, `null` khi không có vé đi kèm kết quả |
| `user.seatZone` | Khu vực (hoặc tên loại vé nếu không có zone), `null` khi không có vé |

`name`, `phone`, `email` đều có thể `null`.

| `result` | Ý nghĩa | Cho qua |
|---|---|---|
| `checked_in` | Check-in thành công | ✅ |
| `checked_out` | Check-out thành công | ✅ |
| `already_checked_in` | Đang ở trong, chưa check-out (kèm `checkedInAt`) | ❌ |
| `not_checked_in` | Check-out khi chưa check-in | Tuỳ quy định cổng |
| `no_ticket` | Thẻ hợp lệ nhưng người giữ không có vé cho sự kiện này | ❌ |
| `duplicate` | Cùng thẻ, cùng sự kiện, cùng `action` trong 5 giây | Giữ kết quả lần trước |
| `card_type_not_valid` | Loại thẻ không được vào sự kiện này (chỉ khi `checkin`) | ❌ |
| `revoked` | Thẻ đã bị thu hồi | ❌ |
| `not_issued` | TID chưa đăng ký, hoặc thẻ chưa được liên kết | ❌ |
| `epc_mismatch` | EPC không khớp TID | ❌ Cho quét lại một lần |

Lỗi:

| Lỗi | Khi nào | FE xử lý |
|---|---|---|
| `400` | Body sai | Kiểm tra cấu hình thiết bị |
| `401` | Sai/thiếu header thiết bị | Kiểm tra cấu hình thiết bị |
| `503` | Hệ thống vé tạm thời không phản hồi (chỉ khi `checkin`) | Cho quét lại ngay, không coi là "không có vé" |

## Request 2. Nhật ký ra/vào

> Lấy các lượt check-in / check-out **thành công**, mới nhất ở đầu. Lượt bị từ chối hoặc `duplicate` không có ở đây.

```
GET /api/v1/fast-track-checkins?eventId=<eventId>&offset=0&limit=20
```

| Query | Giá trị |
|---|---|
| `eventId` | Lọc theo sự kiện, bỏ trống = mọi sự kiện |
| `offset` | Mặc định `0` |
| `limit` | Mặc định `20`, tối đa `100` |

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

| Trường | Ý nghĩa |
|---|---|
| `total` | Tổng số lượt khớp bộ lọc, dùng để tính số trang |
| `direction` | `in` là vào, `out` là ra |
| `deviceId` | `X-Device-Id` của cổng đã quét |
| `at` | Thời điểm ghi nhận (UTC) |
| `userId`, `name` | Người giữ thẻ, `name` có thể `null` |
| `tid` | TID của thẻ |
