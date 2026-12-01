import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import pg from "pg";
import type { PoolClient, QueryResultRow } from "pg";
import { config } from "../config.js";
import { MIGRATIONS } from "./migrations.js";

const CONNECT_RETRIES = 30;
const CONNECT_RETRY_MS = 1000;
/** Khoá để hai bản API khởi động cùng lúc không chạy migration chồng nhau. */
const MIGRATION_LOCK = 42071;

export type Queryable = Pick<PoolClient, "query">;

/** Đổi timestamptz sang mili giây (số nguyên) để trả về JSON. */
export const ms = (column: string) => `floor(extract(epoch from ${column}) * 1000)::float8`;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  readonly pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

  async onModuleInit() {
    await this.waitForDatabase();
    await this.migrate();
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async query<T extends QueryResultRow>(text: string, values: unknown[] = []) {
    return (await this.pool.query<T>(text, values)).rows;
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async waitForDatabase() {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.pool.query("SELECT 1");
        return;
      } catch (error) {
        if (attempt >= CONNECT_RETRIES) throw error;
        this.logger.warn(`Chưa kết nối được Postgres, thử lại (${attempt}/${CONNECT_RETRIES})`);
        await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS));
      }
    }
  }

  private async migrate() {
    await this.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK]);
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version integer PRIMARY KEY,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      const { rows } = await client.query<{ version: number }>("SELECT version FROM schema_migrations");
      const applied = new Set(rows.map(({ version }) => version));
      for (const { version, sql } of MIGRATIONS) {
        if (applied.has(version)) continue;
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [version]);
        this.logger.log(`Đã chạy migration ${version}`);
      }
    });
  }
}
