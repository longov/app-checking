# Phase 1 · Request 1: Đăng ký danh sách TID

> Cách BE hiện tại hỗ trợ **Request 1** trong tài liệu Phase 1 (setup ở nhà). Gồm 2 bước: tạo loại thẻ một lần, rồi gửi lô TID để BE tạo thẻ và sinh EPC.
>
> Phạm vi: chỉ Request 1. Request 2–4 chưa nằm trong tài liệu này.

## Tóm tắt flow

```
Admin tool                                   BE
    │                                         │
    │  (1 lần) POST /card-types {typeId,...}  │──► tạo loại thẻ "gold"
    │────────────────────────────────────────►│
    │                                         │
    │  quét lô thẻ trắng → danh sách TID      │
    │  POST /cards {type, tids[]}             │──► kiểm tra TID, sinh EPC + cardId,
    │────────────────────────────────────────►│    lưu cả lô trong 1 transaction
    │◄────────────────────────────────────────│
    │  {batchId, cards:[{tid, epc, cardId}]}  │
    │                                         │
    │  ghi EPC lên thẻ có TID tương ứng       │
```

## Xác thực

Cả hai endpoint dùng JWT của tài khoản admin, **không** dùng `X-App-Token`:

```
Authorization: Bearer <JWT>
```

Tài khoản phải có role `SUPER_ADMIN` hoặc `SYSTEM`. Thiếu token → `401`, sai role → `403`.

## Bước 1. Tạo loại thẻ (một lần)

> Mỗi thẻ phải thuộc một loại. Tạo loại trước khi đăng ký TID. Loại đã có thì bỏ qua bước này.

```
POST /api/v1/admin/fast-track-card-types
Authorization: Bearer <JWT>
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
| `typeId` | Có | Mã loại thẻ, tối đa 64 ký tự, chỉ gồm chữ, số, `_`, `-`. **Không đổi được** sau khi tạo |
| `name` | Có | Tên hiển thị, tối đa 120 ký tự |
| `eventIds` | Không | Danh sách session id (UUID) mà cổng cho loại thẻ này vào, 1–100 phần tử. Bỏ trống hoặc `null` = mọi sự kiện. Mảng rỗng `[]` bị từ chối |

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
| `409` | Đã có loại thẻ đang hoạt động với `typeId` này |

Xem các loại đang có: `GET /api/v1/admin/fast-track-card-types?offset=0&limit=20`.

## Bước 2. Đăng ký danh sách TID (Request 1)

> Gửi TID của lô thẻ trắng. BE tạo một thẻ cho mỗi TID (chưa gắn người dùng), sinh EPC và `cardId`, trả về ngay để ghi thẻ.

```
POST /api/v1/admin/fast-track-cards
Authorization: Bearer <JWT>
```

```json
{
  "type": "gold",
  "tids": ["E2003412012C170002BB24A5", "E200001663180149235024A5"]
}
```

| Trường | Bắt buộc | Giá trị |
|---|---|---|
| `type` | Có | `typeId` của một loại thẻ đang hoạt động (Bước 1) |
| `tids` | Có | Danh sách TID, 1–1000 phần tử mỗi lần gọi. Mỗi TID là chuỗi hex 16–64 ký tự. Hoa/thường đều được, BE tự bỏ khoảng trắng và chuyển sang chữ hoa |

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
      },
      {
        "tid": "E200001663180149235024A5",
        "epc": "…",
        "cardId": "…"
      }
    ]
  },
  "success": true,
  "status": 200,
  "timestamp": 1796630400000
}
```

| Trường | Giá trị |
|---|---|
| `batchId` | Mã chung của cả lô. Dùng để lấy lại lô: `GET /api/v1/admin/fast-track-cards?batchId=<batchId>` |
| `cards[].tid` | TID đã gửi, dạng chữ hoa. Thứ tự giống thứ tự gửi lên |
| `cards[].epc` | EPC cần ghi lên thẻ có TID này (= `epc_identity` trong tài liệu Phase 1) |
| `cards[].cardId` | Mã thẻ trong hệ thống (UUID) |

> Lưu ý: trường `status` trong body luôn là `200`. Mã HTTP thật nằm ở status line (`201`).

### Lỗi

Tất cả hoặc không có gì: chỉ cần một TID lỗi là **không thẻ nào** được tạo.

| Lỗi | Khi nào | `message` |
|---|---|---|
| `400` | Body sai: thiếu `type`, `tids` rỗng, quá 1000 TID, TID không phải hex hoặc sai độ dài | Chi tiết validation |
| `400` | `type` không phải loại thẻ đang hoạt động | `This card type is not available.` |
| `409` | Một TID xuất hiện nhiều lần trong cùng request | `These TIDs appear more than once in the request: <tid>, …` |
| `409` | TID đã được đăng ký trên một thẻ đang hoạt động | `These TIDs are already minted: <tid>, …` |

### Gửi lại sau khi lỗi mạng

Request **không idempotent**. Nếu request đầu đã thành công nhưng FE không nhận được response, gửi lại sẽ bị `409 These TIDs are already minted`. Khi gặp lỗi này, FE lấy lại thẻ đã tạo:

```
GET /api/v1/admin/fast-track-cards?type=gold&isLinked=false&offset=0&limit=100
```

Mỗi phần tử trả về có `tid`, `epc`, `cardId`, `batchId`. `limit` tối đa là `100`, nên lô lớn hơn phải lật trang bằng `offset` (dùng `total` trong response để biết số trang). Kết quả gồm mọi thẻ chưa liên kết của loại đó, không chỉ lô vừa gửi; FE lọc theo TID của lô.

## EPC được sinh thế nào

```
EPC = HMAC-SHA256(FAST_TRACK_SECRET_KEY, TID chữ hoa)  →  lấy 12 byte đầu  →  24 ký tự hex chữ hoa
```

- Cùng TID và cùng key luôn ra cùng EPC.
- Không có key thì không thể tạo EPC từ TID, nên thẻ giả hoặc EPC chép sang chip khác sẽ không khớp khi quét ở cổng.
- Key chỉ nằm ở BE (`FAST_TRACK_SECRET_KEY`), không bao giờ gửi cho FE.

## Trạng thái thẻ sau khi đăng ký

| Tài liệu Phase 1 | BE |
|---|---|
| `status: unclaimed` | `status: active` và `userId: null` |
| Lọc thẻ chưa liên kết | `GET /api/v1/admin/fast-track-cards?isLinked=false` |

## Khác biệt so với tài liệu Phase 1

| # | Tài liệu Phase 1 | BE hiện tại |
|---|---|---|
| 1 | Body chỉ có `tids` | Bắt buộc thêm `type` |
| 2 | Header `X-App-Token` | `Authorization: Bearer <JWT>`, role `SUPER_ADMIN` / `SYSTEM` |
| 3 | `status: unclaimed` | `status: active` + `userId: null` |
| 4 | Trường `epc_identity` | Trường `epc` (toàn bộ response dùng camelCase) |
| 5 | Bước 3 ghi EPC **và Password** lên thẻ | BE chưa sinh hay trả Password cho chip |
| 6 | Không nói về gửi lại | Gửi lại TID đã đăng ký → `409`, xem mục "Gửi lại sau khi lỗi mạng" |

Mục 5 cần thống nhất Password lấy từ đâu trước khi làm Bước 3 (ghi thẻ).
