import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC = "isPublic";

/** Bỏ qua kiểm tra đăng nhập cho route này. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
