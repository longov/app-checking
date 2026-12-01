/** Mỗi phiên bản chỉ chạy một lần, theo thứ tự. Không sửa phiên bản đã chạy, hãy thêm phiên bản mới. */
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE users (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name text NOT NULL,
        employee_code text NOT NULL DEFAULT '',
        department text NOT NULL DEFAULT '',
        title text NOT NULL DEFAULT '',
        phone text NOT NULL DEFAULT '',
        email text NOT NULL DEFAULT '',
        note text NOT NULL DEFAULT '',
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      );

      CREATE TABLE cards (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        epc text NOT NULL,
        user_id integer NOT NULL REFERENCES users (id),
        assigned_at timestamptz NOT NULL DEFAULT now(),
        removed_at timestamptz
      );
      -- Một thẻ chỉ thuộc một người tại một thời điểm.
      CREATE UNIQUE INDEX cards_active_epc ON cards (epc) WHERE removed_at IS NULL;
      CREATE INDEX cards_active_user ON cards (user_id) WHERE removed_at IS NULL;

      CREATE TABLE attendance (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        epc text NOT NULL,
        user_id integer NOT NULL REFERENCES users (id),
        name text NOT NULL,
        status text NOT NULL CHECK (status IN ('checkin', 'checkout')),
        device text NOT NULL DEFAULT '',
        at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX attendance_user ON attendance (user_id, id DESC);
      CREATE INDEX attendance_at ON attendance (at DESC);
    `,
  },
  {
    // ID người dùng là số ngẫu nhiên do API sinh, không còn tăng dần.
    version: 2,
    sql: "ALTER TABLE users ALTER COLUMN id DROP IDENTITY IF EXISTS",
  },
  {
    version: 3,
    sql: `
      ALTER TABLE users ADD COLUMN avatar bytea;
      ALTER TABLE users ADD COLUMN avatar_type text;
      ALTER TABLE users ADD COLUMN avatar_updated_at timestamptz;
    `,
  },
];
