/** Kiểu dữ liệu lấy từ shared/contract.d.ts, dùng chung với API và agent. */
export type * from "@shared/contract";
import type { ProfileFields } from "@shared/contract";

/** Gợi ý độ dài cho form, API mới là nơi kiểm tra chính. */
export const PROFILE_LIMITS: Record<keyof ProfileFields, number> = {
  name: 100,
  employeeCode: 50,
  department: 100,
  title: 100,
  phone: 30,
  email: 100,
  note: 1000,
};
