# Phase 1: Setup ở nhà (làm thẻ + link thẻ)

> Làm trước sự kiện, tại văn phòng: biến thẻ trắng thành thẻ vé. Dùng JWT của tài khoản admin (role `SUPER_ADMIN` hoặc `SYSTEM`).

## TID và EPC

> Hai mã trên thẻ mà FE đọc và gửi lên BE.

| | Là gì | Ví dụ |
|---|---|---|
| **TID** | Mã định danh chip, nhà sản xuất ghi sẵn, không đổi được. Mỗi thẻ một TID riêng | `E2003412012C170002BB24A5` |
| **EPC** | Mã ghi được trên thẻ (96 bit, 24 ký tự hex). BE sinh EPC từ TID: `HMAC-SHA256(khoá bí mật, TID)`, lấy 12 byte đầu | `8D39A01BB89EB392DBE9A6CB` |

Thẻ thật: EPC trên thẻ khớp HMAC của TID. Thẻ giả hoặc chép EPC sang thẻ khác thì không khớp.

## Flow FE

> Các bước FE thực hiện theo thứ tự, kèm request gọi ở mỗi bước.

1. **Tạo loại thẻ** (một lần, đã có thì bỏ qua) → gọi **Request 1**.
2. **Quét lô thẻ trắng** → lấy danh sách TID → gọi **Request 2** → nhận ngay `tid`, `epc`, `cardId` cho từng thẻ.
3. **Ghi thẻ**: quét từng thẻ, TID khớp danh sách thì ghi `epc` lên thẻ.
4. **Link thẻ**: người dùng tự liên kết thẻ với tài khoản trong app.

---

## Xác thực

> Header gửi kèm mọi request của Phase 1.

```
Authorization: Bearer <JWT>
```

Thiếu token → `401`, sai role → `403`.

## Request 1. Tạo loại thẻ

> Mỗi thẻ phải thuộc một loại. Loại thẻ quyết định thẻ được vào những sự kiện nào.

```
POST /api/v1/admin/fast-track-card-types
```

```json
{
  "typeId": "gold",
  "name": "Gold",
  "eventIds": ["7b1e4c2a-9f3d-4a6b-8c5e-1d2f3a4b5c6d"]
}
```

| Trường | Bắt buộc | Giá trị |
|---|---|---|
| `typeId` | Có | Mã loại thẻ, tối đa 64 ký tự (chữ, số, `_`, `-`). Không đổi được sau khi tạo |
| `name` | Có | Tên hiển thị, tối đa 120 ký tự |
| `eventIds` | Không | Session id (UUID) của các sự kiện loại thẻ này được vào, 1–100 phần tử. Bỏ trống = mọi sự kiện. Không gửi `[]` |

Response `201`:

```json
{
  "data": {
    "id": "gold",
    "name": "Gold",
    "eventIds": ["7b1e4c2a-9f3d-4a6b-8c5e-1d2f3a4b5c6d"],
    "createdAt": "2026-12-07T08:00:00.000Z",
    "updatedAt": "2026-12-07T08:00:00.000Z"
  },
  "success": true,
  "status": 200,
  "timestamp": 1796630400000
}
```

| Lỗi | Khi nào |
|---|---|
| `400` | Body sai định dạng |
| `409` | `typeId` đã tồn tại |

Xem các loại đang có: `GET /api/v1/admin/fast-track-card-types?offset=0&limit=20`.

## Request 2. Đăng ký danh sách TID

> Gửi TID của lô thẻ trắng. BE tạo một thẻ cho mỗi TID (chưa gắn người dùng), sinh EPC và `cardId`, trả về ngay để ghi thẻ.

```
POST /api/v1/admin/fast-track-cards
```

```json
{
  "type": "gold",
  "tids": ["E2003412012C170002BB24A5", "E200001663180149235024A5"]
}
```

| Trường | Bắt buộc | Giá trị |
|---|---|---|
| `type` | Có | `typeId` của loại thẻ (Request 1) |
| `tids` | Có | 1–1000 TID mỗi lần gọi, mỗi TID là hex 16–64 ký tự. BE tự chuyển sang chữ hoa |

Response `201`:

```json
{
  "data": {
    "batchId": "a3c1f0e2-5b7d-4c9a-8e21-6f4d3b2a1c0e",
    "type": "gold",
    "cards": [
      {
        "tid": "E2003412012C170002BB24A5",
        "epc": "8D39A01BB89EB392DBE9A6CB",
        "cardId": "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
      }
    ]
  },
  "success": true,
  "status": 200,
  "timestamp": 1796630400000
}
```

| Trường | Ý nghĩa |
|---|---|
| `batchId` | Mã chung của cả lô |
| `cards[].tid` | TID đã gửi (chữ hoa), cùng thứ tự gửi lên |
| `cards[].epc` | EPC cần ghi lên thẻ có TID này |
| `cards[].cardId` | Mã thẻ trong hệ thống (UUID) |

Lỗi (một TID lỗi thì **không thẻ nào** được tạo):

| Lỗi | Khi nào |
|---|---|
| `400` | Body sai, hoặc `type` không tồn tại (`This card type is not available.`) |
| `409` | TID trùng trong cùng request, hoặc TID đã được đăng ký (`These TIDs are already minted: …`) |

## Request 3. Lấy lại thẻ đã đăng ký

> Dùng khi Request 2 đã thành công nhưng FE không nhận được response (gửi lại sẽ bị `409`), hoặc khi cần lấy lại EPC để ghi thẻ.

```
GET /api/v1/admin/fast-track-cards?batchId=<batchId>
GET /api/v1/admin/fast-track-cards?type=gold&isLinked=false&offset=0&limit=100
```

| Query | Giá trị |
|---|---|
| `batchId` | Lọc theo lô |
| `type` | Lọc theo loại thẻ |
| `isLinked` | `false` = thẻ chưa gắn người dùng |
| `offset`, `limit` | Phân trang, `limit` tối đa `100`. Dùng `total` trong response để tính số trang |

Mỗi phần tử trả về có `tid`, `epc`, `cardId`, `batchId`.
