import { TICKETING_API } from "./constants.js";

/**
 * Sự kiện (show) từ API vé, để chọn eventId cho check-in Concery: eventId là id của một phiên (session).
 * Gọi ở main process rồi rút gọn về các trường giao diện cần; mô tả HTML được đổi sang chữ thường.
 */

const TIMEOUT_MS = 10_000;
const PAGE_SIZE = 20;

export interface ShowSessionBrief {
  id: string;
  startsAt: string;
  venueName: string;
  city: string;
  saleStatus: string;
}

export interface ShowSummary {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  posterUrl: string | null;
  heroUrl: string | null;
  firstStartsAt: string | null;
  lastStartsAt: string | null;
  minPrice: number | null;
  saleStatus: string;
  nextSession: ShowSessionBrief | null;
}

export interface ShowSession extends ShowSessionBrief {
  name: string;
  endsAt: string | null;
  addressLine: string;
  salesStartAt: string | null;
  salesEndAt: string | null;
  status: string;
  seatMapUrl: string | null;
}

export interface ShowOrganizer {
  id: string;
  name: string;
  avatarUrl: string | null;
  description: string;
  websiteUrl: string | null;
}

export interface ShowDetail extends Omit<ShowSummary, "nextSession" | "firstStartsAt" | "lastStartsAt" | "minPrice"> {
  description: string;
  gallery: string[];
  tags: string[];
  organizers: ShowOrganizer[];
  sessions: ShowSession[];
  externalLink: string | null;
  termsLink: string | null;
}

export type ShowsResult<T> = { data: T; error: null } | { data: null; error: string };

type Json = Record<string, unknown>;
const str = (value: unknown) => (typeof value === "string" ? value : "");
const strOrNull = (value: unknown) => (typeof value === "string" && value ? value : null);
/** Chỉ nhận ảnh https, giao diện chặn mọi nguồn khác. */
const image = (value: unknown) => (typeof value === "string" && value.startsWith("https://") ? value : null);
const num = (value: unknown) => {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);

function brief(value: Json): ShowSessionBrief {
  return {
    id: str(value.id),
    startsAt: str(value.startsAt),
    venueName: str(value.venueName),
    city: str(value.city),
    saleStatus: str(value.saleStatus),
  };
}

function summary(value: Json): ShowSummary {
  const next = value.nextSession ? obj(value.nextSession) : null;
  return {
    id: str(value.id),
    slug: str(value.slug),
    title: str(value.title),
    subtitle: strOrNull(value.subtitle),
    posterUrl: image(value.posterUrl),
    heroUrl: image(value.imageHeroUrl),
    firstStartsAt: strOrNull(value.firstStartsAt),
    lastStartsAt: strOrNull(value.lastStartsAt),
    minPrice: num(value.minPrice),
    saleStatus: str(value.saleStatus),
    nextSession: next && next.id ? brief(next) : null,
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Mô tả là HTML soạn thảo: giữ xuống dòng, bỏ thẻ, giải mã entity. Không đưa HTML sang giao diện. */
export function htmlToText(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
      if (code[0] === "#") {
        const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(point) ? String.fromCodePoint(point) : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function detail(value: Json): ShowDetail {
  return {
    ...summary(value),
    description: htmlToText(str(value.description)),
    gallery: list(value.gallery).map((item) => image(item.url)).filter((url): url is string => url !== null),
    tags: Array.isArray(value.tags) ? value.tags.map((tag) => (typeof tag === "string" ? tag : str(obj(tag).name))).filter(Boolean) : [],
    organizers: list(value.organizers).map((item) => ({
      id: str(item.id),
      name: str(item.name),
      avatarUrl: image(item.avatarUrl),
      description: str(item.description),
      websiteUrl: strOrNull(item.websiteUrl),
    })),
    sessions: list(value.sessions)
      .map((item) => ({
        ...brief(item),
        name: str(item.name),
        endsAt: strOrNull(item.endsAt),
        addressLine: str(item.addressLine),
        salesStartAt: strOrNull(item.salesStartAt),
        salesEndAt: strOrNull(item.salesEndAt),
        status: str(item.status),
        seatMapUrl: image(item.seatMapUrl),
      }))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    externalLink: strOrNull(value.externalLink),
    termsLink: strOrNull(value.termsLink),
  };
}

async function getJson(pathname: string): Promise<ShowsResult<Json>> {
  try {
    const response = await fetch(TICKETING_API + pathname, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 404) return { data: null, error: "Không tìm thấy sự kiện." };
    if (!response.ok) return { data: null, error: `API vé trả lỗi ${response.status}.` };
    return { data: obj(obj(await response.json()).data), error: null };
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    return { data: null, error: timeout ? "API vé không phản hồi." : "Không kết nối được API vé." };
  }
}

/** Một trang danh sách show; nextCursor null là hết. */
export async function listShows(cursor?: unknown): Promise<ShowsResult<{ total: number; nextCursor: string | null; shows: ShowSummary[] }>> {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (typeof cursor === "string" && cursor) params.set("cursor", cursor);
  const result = await getJson(`/shows?${params}`);
  if (!result.data) return result;
  const shows = list(result.data.results).map(summary).filter((show) => show.id && show.title);
  return { data: { total: num(result.data.total) ?? shows.length, nextCursor: strOrNull(result.data.nextCursor), shows }, error: null };
}

const SHOW_ID = /^[A-Za-z0-9-]{1,100}$/;

/** Chi tiết một show theo id hoặc slug, kèm mọi phiên. */
export async function getShow(id: unknown): Promise<ShowsResult<ShowDetail>> {
  if (typeof id !== "string" || !SHOW_ID.test(id)) return { data: null, error: "Mã sự kiện không hợp lệ." };
  const result = await getJson(`/shows/${encodeURIComponent(id)}`);
  if (!result.data) return result;
  const show = obj(result.data.show);
  if (!show.id) return { data: null, error: "Không tìm thấy sự kiện." };
  return { data: detail(show), error: null };
}
