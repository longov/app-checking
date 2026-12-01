import { Injectable } from "@nestjs/common";
import { randomInt } from "node:crypto";
import type { PoolClient } from "pg";
import type { AttendanceRecord, AttendanceStatus, CardRow, ProfileFields, UserProfile, UserRow } from "@shared/contract.js";
import { DatabaseService, ms } from "../database/database.service.js";

const UNIQUE_VIOLATION = "23505";
const RECENT_LIMIT = 10;
/** ID người dùng là số ngẫu nhiên 6 chữ số. */
const USER_ID_MIN = 100000;
const USER_ID_MAX = 1000000;
const USER_ID_ATTEMPTS = 20;

export type CardResult =
  | { ok: true }
  | { ok: false; reason: "no_user" }
  | { ok: false; reason: "owned"; owner: { id: number; name: string } };

const PROFILE_SELECT = `
  id, name, employee_code AS "employeeCode", department, title, phone, email, note, ${ms("created_at")} AS "createdAt",
  ${ms("avatar_updated_at")} AS "avatarVersion"
`;

@Injectable()
export class UsersService {
  constructor(private readonly db: DatabaseService) {}

  async listUsers(): Promise<UserRow[]> {
    return this.db.query<UserRow>(`
      SELECT u.id, u.name, u.department, ${ms("u.avatar_updated_at")} AS "avatarVersion",
        coalesce(
          (SELECT array_agg(c.epc ORDER BY c.assigned_at, c.id) FROM cards c WHERE c.user_id = u.id AND c.removed_at IS NULL),
          '{}'
        ) AS cards,
        latest.status, ${ms("latest.at")} AS "statusAt"
      FROM users u
      LEFT JOIN LATERAL (
        SELECT status, at FROM attendance a WHERE a.user_id = u.id ORDER BY a.id DESC LIMIT 1
      ) latest ON true
      WHERE u.deleted_at IS NULL
      ORDER BY u.id
    `);
  }

  /** Tạo người dùng, kèm thẻ đầu tiên nếu có. Thẻ đang thuộc người khác thì không tạo gì. */
  async createUser(name: string, epc?: string): Promise<{ ok: true; id: number } | Exclude<CardResult, { ok: true }>> {
    try {
      return await this.db.transaction(async (client) => {
        const id = await this.insertUser(client, name);
        if (epc) {
          const card = await this.assignCard(client, id, epc);
          if (!card.ok) throw new CardConflict(card);
        }
        return { ok: true as const, id };
      });
    } catch (error) {
      if (error instanceof CardConflict) return error.result;
      throw error;
    }
  }

  /** Thử số ngẫu nhiên cho tới khi được một ID chưa dùng. */
  private async insertUser(client: PoolClient, name: string) {
    for (let attempt = 0; attempt < USER_ID_ATTEMPTS; attempt++) {
      const { rows } = await client.query<{ id: number }>(
        "INSERT INTO users (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING RETURNING id",
        [randomInt(USER_ID_MIN, USER_ID_MAX), name],
      );
      if (rows[0]) return rows[0].id;
    }
    throw new Error("Không sinh được ID người dùng chưa dùng");
  }

  async getDetail(id: number) {
    const [profile] = await this.db.query<UserProfile>(`SELECT ${PROFILE_SELECT} FROM users WHERE id = $1 AND deleted_at IS NULL`, [id]);
    if (!profile) return null;
    const [cards, recent, [{ total }]] = await Promise.all([
      this.listCards(id),
      this.db.query<AttendanceRecord>(
        `SELECT id, epc, user_id AS "userId", name, status, device, ${ms("at")} AS at
         FROM attendance WHERE user_id = $1 ORDER BY id DESC LIMIT $2`,
        [id, RECENT_LIMIT],
      ),
      this.db.query<{ total: number }>("SELECT count(*)::int AS total FROM attendance WHERE user_id = $1", [id]),
    ]);
    const latest = recent[0];
    return {
      profile,
      cards,
      recent,
      total,
      status: (latest?.status ?? null) as AttendanceStatus | null,
      statusAt: latest?.at ?? null,
    };
  }

  /** Đổi tên thì đổi cả tên trong lịch sử của chính người này. */
  async updateProfile(id: number, fields: ProfileFields) {
    return this.db.transaction(async (client) => {
      const { rowCount } = await client.query(
        `UPDATE users SET name = $1, employee_code = $2, department = $3, title = $4, phone = $5, email = $6, note = $7
         WHERE id = $8 AND deleted_at IS NULL`,
        [fields.name, fields.employeeCode, fields.department, fields.title, fields.phone, fields.email, fields.note, id],
      );
      if (!rowCount) return false;
      await client.query("UPDATE attendance SET name = $1 WHERE user_id = $2", [fields.name, id]);
      return true;
    });
  }

  /** Xoá mềm để giữ lịch sử, và gỡ hết thẻ để giao được cho người khác. */
  async removeUser(id: number) {
    return this.db.transaction(async (client) => {
      const { rowCount } = await client.query("UPDATE users SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL", [id]);
      if (!rowCount) return false;
      await client.query("UPDATE cards SET removed_at = now() WHERE user_id = $1 AND removed_at IS NULL", [id]);
      return true;
    });
  }

  async setAvatar(id: number, data: Buffer, type: string) {
    const { rowCount } = await this.db.pool.query(
      "UPDATE users SET avatar = $1, avatar_type = $2, avatar_updated_at = now() WHERE id = $3 AND deleted_at IS NULL",
      [data, type, id],
    );
    return Boolean(rowCount);
  }

  async getAvatar(id: number) {
    const [row] = await this.db.query<{ avatar: Buffer; type: string; version: number }>(
      `SELECT avatar, avatar_type AS type, ${ms("avatar_updated_at")} AS version
       FROM users WHERE id = $1 AND deleted_at IS NULL AND avatar IS NOT NULL`,
      [id],
    );
    return row ?? null;
  }

  async removeAvatar(id: number) {
    const { rowCount } = await this.db.pool.query(
      "UPDATE users SET avatar = NULL, avatar_type = NULL, avatar_updated_at = NULL WHERE id = $1 AND deleted_at IS NULL",
      [id],
    );
    return Boolean(rowCount);
  }

  listCards(userId: number) {
    return this.db.query<CardRow>(
      `SELECT epc, ${ms("assigned_at")} AS "assignedAt" FROM cards
       WHERE user_id = $1 AND removed_at IS NULL ORDER BY assigned_at, id`,
      [userId],
    );
  }

  addCard(userId: number, epc: string) {
    return this.db.transaction((client) => this.assignCard(client, userId, epc));
  }

  async removeCard(userId: number, epc: string) {
    const { rowCount } = await this.db.pool.query(
      "UPDATE cards SET removed_at = now() WHERE user_id = $1 AND epc = $2 AND removed_at IS NULL",
      [userId, epc],
    );
    return Boolean(rowCount);
  }

  private async assignCard(client: PoolClient, userId: number, epc: string): Promise<CardResult> {
    const user = await client.query("SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", [userId]);
    if (!user.rowCount) return { ok: false, reason: "no_user" };
    const owner = await this.findOwner(client, epc);
    if (owner) return { ok: false, reason: "owned", owner };
    try {
      await client.query("SAVEPOINT assign_card");
      await client.query("INSERT INTO cards (epc, user_id) VALUES ($1, $2)", [epc, userId]);
      return { ok: true };
    } catch (error) {
      // Hai yêu cầu cùng gán một thẻ: unique index chặn bản đến sau.
      if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error;
      await client.query("ROLLBACK TO SAVEPOINT assign_card");
      const winner = await this.findOwner(client, epc);
      return winner ? { ok: false, reason: "owned", owner: winner } : { ok: false, reason: "no_user" };
    }
  }

  private async findOwner(client: PoolClient, epc: string) {
    const { rows } = await client.query<{ id: number; name: string }>(
      `SELECT u.id, u.name FROM cards c JOIN users u ON u.id = c.user_id WHERE c.epc = $1 AND c.removed_at IS NULL`,
      [epc],
    );
    return rows[0];
  }
}

class CardConflict extends Error {
  constructor(readonly result: Exclude<CardResult, { ok: true }>) {
    super("card conflict");
  }
}
