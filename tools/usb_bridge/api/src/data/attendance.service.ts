import { Injectable } from "@nestjs/common";
import type { AttendanceRecord, AttendanceStatus, CheckInEvent, HistoryResponse, Person } from "@shared/contract.js";
import { DatabaseService, ms } from "../database/database.service.js";
import type { HistoryQueryDto } from "./dto.js";

export interface RecordResult {
  person: Person;
  /** Thông tin để web hiện người vừa quét. */
  profile: Pick<CheckInEvent, "employeeCode" | "department" | "title" | "phone" | "email" | "avatarVersion">;
  /** Có ghi một lượt điểm danh mới hay không. */
  changed: boolean;
}

/** Khoảng cách tối thiểu giữa hai lần đổi trạng thái của một người. */
export const STATUS_TIMEOUT_MS = 30000;
/** Ở chế độ chỉ check-in hoặc chỉ check-out, sau khoảng này mới ghi lại cùng trạng thái cho một người. */
const SAME_STATUS_REPEAT_MS = 12 * 60 * 60 * 1000;

@Injectable()
export class AttendanceService {
  constructor(private readonly db: DatabaseService) {}

  async lookup(epc: string): Promise<Person | null> {
    const [row] = await this.db.query<Person>(
      `SELECT u.id AS "userId", u.name, latest.status, ${ms("latest.at")} AS "statusAt"
       FROM cards c JOIN users u ON u.id = c.user_id
       LEFT JOIN LATERAL (
         SELECT status, at FROM attendance a WHERE a.user_id = u.id ORDER BY a.id DESC LIMIT 1
       ) latest ON true
       WHERE c.epc = $1 AND c.removed_at IS NULL AND u.deleted_at IS NULL`,
      [epc],
    );
    return row ?? null;
  }

  /**
   * Lần đầu là check-in, sau đó đổi trạng thái nếu đã qua 30 giây kể từ lần đổi trước, dù quét bằng thẻ nào.
   * Khoá dòng người dùng để hai lần quét cùng lúc không ghi hai lượt.
   */
  async record(epc: string, device: string, only?: AttendanceStatus): Promise<RecordResult | null> {
    return this.db.transaction(async (client) => {
      const { rows: owners } = await client.query<{ id: number; name: string } & RecordResult["profile"]>(
        `SELECT u.id, u.name, u.employee_code AS "employeeCode", u.department, u.title, u.phone, u.email,
           ${ms("u.avatar_updated_at")} AS "avatarVersion"
         FROM cards c JOIN users u ON u.id = c.user_id
         WHERE c.epc = $1 AND c.removed_at IS NULL AND u.deleted_at IS NULL
         FOR UPDATE OF u`,
        [epc],
      );
      const owner = owners[0];
      if (!owner) return null;
      const { id: _id, name: _name, ...profile } = owner;
      const { rows: latest } = await client.query<{ status: AttendanceStatus; at: number; age: number }>(
        `SELECT status, ${ms("at")} AS at, ${ms("now()")} - ${ms("at")} AS age
         FROM attendance WHERE user_id = $1 ORDER BY id DESC LIMIT 1`,
        [owner.id],
      );
      const last = latest[0];
      // Chế độ chỉ check-in hoặc chỉ check-out: người đang ở sẵn trạng thái đó thì không ghi thêm,
      // trừ khi lượt trước đã quá lâu, ví dụ hôm qua quên check-out.
      const skip = only
        ? last !== undefined && last.status === only && last.age < SAME_STATUS_REPEAT_MS
        : last !== undefined && last.age < STATUS_TIMEOUT_MS;
      if (last && skip) {
        return { person: { userId: owner.id, name: owner.name, status: last.status, statusAt: last.at }, profile, changed: false };
      }
      const status: AttendanceStatus = only ?? (last?.status === "checkin" ? "checkout" : "checkin");
      const { rows } = await client.query<{ at: number }>(
        `INSERT INTO attendance (epc, user_id, name, status, device) VALUES ($1, $2, $3, $4, $5) RETURNING ${ms("at")} AS at`,
        [epc, owner.id, owner.name, status, device],
      );
      return { person: { userId: owner.id, name: owner.name, status, statusAt: rows[0].at }, profile, changed: true };
    });
  }

  async history(filter: HistoryQueryDto): Promise<HistoryResponse> {
    const conditions: string[] = [];
    const values: unknown[] = [];
    const where = (sql: string, value: unknown) => {
      if (value === undefined) return;
      values.push(value);
      conditions.push(sql.replace("?", `$${values.length}`));
    };
    where("user_id = ?", filter.user);
    where("status = ?", filter.status);
    where("at >= to_timestamp(? / 1000.0)", filter.from);
    where("at < to_timestamp(? / 1000.0)", filter.to);
    const clause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const [[{ total }], records, people] = await Promise.all([
      this.db.query<{ total: number }>(`SELECT count(*)::int AS total FROM attendance ${clause}`, values),
      this.db.query<AttendanceRecord>(
        `SELECT id, epc, user_id AS "userId", name, status, device, ${ms("at")} AS at FROM attendance ${clause}
         ORDER BY at DESC, id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, filter.limit, filter.offset],
      ),
      this.db.query<{ userId: number; name: string }>(
        `SELECT user_id AS "userId", max(name) AS name FROM attendance GROUP BY user_id ORDER BY 2`,
      ),
    ]);
    return { records, total, people };
  }
}
