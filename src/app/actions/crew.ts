"use server";

import { serverSupabase } from "@/lib/server/supabase";
import { revalidatePath, revalidateTag } from "next/cache";
import { CREWS_CACHE_TAG } from "@/lib/server/crews";
import { getCrewSession } from "@/lib/server/crewSession";
import { isSignedAdmin } from "@/lib/server/adminSession";
import {
  areFreshUploads,
  isOwnPublicUrl,
  removePublicFiles,
} from "@/lib/server/storageUrl";
import { ErrorCode } from "@/lib/types/error";
import { Limits, clientIpHash, hitThrottle } from "@/lib/server/throttle";
import { ACTIVITY_DAYS, type JoinMethod } from "@/lib/types/crewInsert";
import type { Crew } from "@/lib/types/crew";

// ──────────────────────────────────────────────────────────────────────
// 크루 등록 (2026-12-08 RLS 잠금)
// ──────────────────────────────────────────────────────────────────────
//
// 예전에는 브라우저(anon 키)가 crews·자식 표에 직접 insert 하고, 끝난 뒤
// `notifyCrewRegistration(id, pin)` 서버 액션으로 is_visible=false·PIN 을 덮어썼다.
// 그 액션은 아무 크루 id 나 받아 PIN 을 덮어쓸 수 있는 공개 엔드포인트였다.
// 이제 브라우저는 이미지만 Storage 에 올리고, 표 쓰기는 이 액션 한 번에서
// service role 로 한다. PIN 해싱도 같은 요청에서 방금 만든 행에만 한다.

export interface RegisterCrewPayload {
  name: string;
  description: string;
  instagram?: string;
  founded_date: string;
  location: {
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  };
  activity_days: string[];
  age_range: { min_age: number; max_age: number };
  activity_locations?: string[];
  join_methods?: JoinMethod[];
  /** 브라우저가 crewLogos 버킷에 올린 공개 URL */
  logo_image_url?: string;
  logo_thumb_url?: string;
  /** 브라우저가 crewActivePicture 버킷에 올린 공개 URL */
  photo_urls?: string[];
}

export type RegisterCrewResult =
  | { ok: true; id: string }
  | { ok: false; code: ErrorCode };

const JOIN_METHOD_TYPES = new Set(["instagram_dm", "open_chat", "other"]);
const MAX_CREW_PHOTOS = 10;

function str(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (t.length === 0 || t.length > max) return null;
  return t;
}

function optStr(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return undefined; // 잘못된 형식
  const t = v.trim();
  if (t.length === 0) return null;
  if (t.length > max) return undefined;
  return t;
}

/** 위경도: 유한수, 지구 범위, DB numeric(10,8)/(11,8) 에 맞게 8자리 반올림 */
function coord(v: unknown, limit: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (Math.abs(v) > limit) return null;
  return Math.round(v * 1e8) / 1e8;
}

/** 한국 시간 기준 오늘(YYYY-MM-DD) */
function todayKst(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * 가입 링크(오픈채팅 등). 예전 폼은 스킴 없는 주소도 받았으므로 형식은 강제하지 않고,
 * 화면에서 링크로 열릴 때 스크립트가 되는 스킴(javascript:·data:·vbscript:)만 거부한다.
 */
function safeLink(v: unknown, max = 500): string | null | undefined {
  const s = optStr(v, max);
  if (s === undefined || s === null) return s;
  return /^\s*(javascript|data|vbscript):/i.test(s) ? undefined : s;
}

export async function registerCrew(
  payload: RegisterCrewPayload,
  options?: { pin?: string }
): Promise<RegisterCrewResult> {
  // 1. 검증 — 브라우저 검증과 같은 규칙을 서버에서 다시 본다.
  const name = str(payload?.name, 100);
  if (!name || name.length < 2) return { ok: false, code: ErrorCode.INVALID_CREW_NAME };
  const description = str(payload.description, 5000);
  if (!description) return { ok: false, code: ErrorCode.INVALID_DESCRIPTION };
  const instagram = optStr(payload.instagram, 100);
  if (instagram === undefined || (instagram && instagram.includes("@")))
    return { ok: false, code: ErrorCode.INVALID_INSTAGRAM };

  const mainAddress = str(payload.location?.main_address, 200);
  const detailAddress = optStr(payload.location?.detail_address, 500);
  const latitude = coord(payload.location?.latitude, 90);
  const longitude = coord(payload.location?.longitude, 180);
  if (!mainAddress || detailAddress === undefined || latitude === null || longitude === null)
    return { ok: false, code: ErrorCode.INVALID_LOCATION };

  const days = Array.isArray(payload.activity_days)
    ? Array.from(new Set(payload.activity_days))
    : [];
  if (
    days.length === 0 ||
    !days.every((d) => (ACTIVITY_DAYS as readonly string[]).includes(d))
  )
    return { ok: false, code: ErrorCode.INVALID_ACTIVITY_DAYS };

  const minAge = payload.age_range?.min_age;
  const maxAge = payload.age_range?.max_age;
  if (
    !Number.isInteger(minAge) ||
    !Number.isInteger(maxAge) ||
    minAge < 0 ||
    maxAge > 100 ||
    minAge > maxAge
  )
    return { ok: false, code: ErrorCode.INVALID_AGE_RANGE };

  const founded = typeof payload.founded_date === "string" ? payload.founded_date.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(founded) || Number.isNaN(Date.parse(founded)))
    return { ok: false, code: ErrorCode.INVALID_FOUNDED_DATE };
  if (founded > todayKst()) return { ok: false, code: ErrorCode.FUTURE_FOUNDED_DATE };

  const activityLocations = Array.from(
    new Set(
      (Array.isArray(payload.activity_locations) ? payload.activity_locations : [])
        .map((l) => str(l, 200))
        .filter((l): l is string => !!l)
    )
  ).slice(0, 20);

  const joinMethods: Array<{ method_type: string; link_url: string | null; description: string | null }> = [];
  for (const m of (Array.isArray(payload.join_methods) ? payload.join_methods : []).slice(0, 5)) {
    if (!m || !JOIN_METHOD_TYPES.has(m.method_type)) continue;
    const link = safeLink(m.link_url);
    const desc = optStr(m.description, 500);
    if (link === undefined || desc === undefined) return { ok: false, code: ErrorCode.SERVER_ERROR };
    joinMethods.push({ method_type: m.method_type, link_url: link, description: desc });
  }

  // 이미지 URL: 우리 공개 버킷 URL 만 받는다.
  const logoUrl = payload.logo_image_url ?? null;
  const logoThumbUrl = payload.logo_thumb_url ?? null;
  if (logoUrl && !isOwnPublicUrl(logoUrl, "crewLogos")) return { ok: false, code: ErrorCode.UPLOAD_FAILED };
  if (logoThumbUrl && !isOwnPublicUrl(logoThumbUrl, "crewLogos")) return { ok: false, code: ErrorCode.UPLOAD_FAILED };
  const photoUrls = Array.isArray(payload.photo_urls) ? payload.photo_urls : [];
  if (photoUrls.length > MAX_CREW_PHOTOS || !photoUrls.every((u) => isOwnPublicUrl(u, "crewActivePicture")))
    return { ok: false, code: ErrorCode.UPLOAD_FAILED };
  // 다른 크루·매장이 이미 쓰는 파일이면 거부 — 남의 파일을 내 행에 넣어 나중에 지우게 하는 경로 차단.
  if (
    !(await areFreshUploads("crewLogos", [logoUrl, logoThumbUrl])) ||
    !(await areFreshUploads("crewActivePicture", photoUrls))
  )
    return { ok: false, code: ErrorCode.UPLOAD_FAILED };

  // 남용 제한(검토 4번) — 해시 · DB 쓰기 전에 IP 당 · 전체 등록 횟수를 예약한다.
  if (!(await hitThrottle(...Limits.register("crew", await clientIpHash()))))
    return { ok: false, code: ErrorCode.RATE_LIMITED };

  // PIN: 신규 등록은 정확히 8자리(isValidNewPinFormat)만. 형식이 틀리면 저장하지 않는다
  // (등록은 막지 않는다 — 크루장은 첫 편집 때 다시 설정할 수 있다).
  let pinFields: Record<string, unknown> = {};
  if (options?.pin) {
    try {
      const { isValidNewPinFormat, isWeakPin, hashPin } = await import("@/lib/server/pin");
      if (isValidNewPinFormat(options.pin) && !isWeakPin(options.pin)) {
        pinFields = {
          pin_hash: await hashPin(options.pin),
          pin_set_at: new Date().toISOString(),
          failed_pin_attempts: 0,
          pin_locked_until: null,
        };
      } else {
        console.warn("[registerCrew] PIN 형식 불량 또는 약한 PIN — 저장 건너뜀.");
      }
    } catch (e) {
      console.error("[registerCrew] PIN hash failed:", e);
    }
  }

  // 2. crews insert — 승인 큐: is_visible=false 를 insert 값 자체로 넣는다.
  const { data: created, error: crewErr } = await serverSupabase
    .from("crews")
    .insert({
      name,
      description,
      instagram,
      logo_image_url: logoUrl,
      logo_thumb_url: logoThumbUrl,
      founded_date: founded,
      is_visible: false,
      ...pinFields,
    })
    .select("id, edit_token")
    .single();
  if (crewErr || !created) {
    console.error("[registerCrew] crews insert failed:", crewErr);
    return {
      ok: false,
      code: crewErr?.code === "23505" ? ErrorCode.DUPLICATE_CREW_NAME : ErrorCode.SERVER_ERROR,
    };
  }
  const crewId = (created as { id: string }).id;
  const editToken = (created as { edit_token?: string }).edit_token ?? null;

  // 3. 자식 표. 하나라도 실패하면 crews 행을 지워 되돌린다(자식은 ON DELETE CASCADE).
  const childInserts: Array<{ table: string; rows: Record<string, unknown>[] }> = [
    {
      table: "crew_locations",
      rows: [
        {
          crew_id: crewId,
          main_address: mainAddress,
          detail_address: detailAddress,
          latitude,
          longitude,
        },
      ],
    },
    { table: "crew_age_ranges", rows: [{ crew_id: crewId, min_age: minAge, max_age: maxAge }] },
    { table: "crew_activity_days", rows: days.map((d) => ({ crew_id: crewId, day_of_week: d })) },
    {
      table: "crew_activity_locations",
      rows: activityLocations.map((l) => ({ crew_id: crewId, location_name: l })),
    },
    { table: "crew_join_methods", rows: joinMethods.map((m) => ({ crew_id: crewId, ...m })) },
    {
      table: "crew_photos",
      rows: photoUrls.map((u, i) => ({ crew_id: crewId, photo_url: u, display_order: i })),
    },
  ];
  for (const { table, rows } of childInserts) {
    if (rows.length === 0) continue;
    const { error } = await serverSupabase.from(table).insert(rows);
    if (error) {
      console.error(`[registerCrew] ${table} insert failed:`, error);
      await serverSupabase.from("crews").delete().eq("id", crewId);
      return {
        ok: false,
        code: error.code === "23503" ? ErrorCode.FOREIGN_KEY_VIOLATION : ErrorCode.SERVER_ERROR,
      };
    }
  }

  // 등록 시점에는 is_visible=false 라 공개 페이지에 없으므로 경로 revalidate 는 하지 않는다.
  // 관리자가 나중에 승인할 때 in-flight 캐시 read 가 신선해지도록 태그만 무효화.
  revalidateTag(CREWS_CACHE_TAG);

  // 4. Discord — 실패해도 등록은 성공으로 둔다(로그만). 서버리스 함수가 응답 뒤
  //    멈추면 웹훅이 유실되므로 기다리되, 오류는 삼킨다.
  await sendCrewRegistrationNotice(
    {
      id: crewId,
      name,
      instagram,
      mainAddress,
      lat: latitude,
      lng: longitude,
      description,
    },
    editToken
  ).catch((e) => console.error("[registerCrew] discord notify failed:", e));

  return { ok: true, id: crewId };
}

/**
 * Notify the admin Discord channel that a new crew registration has arrived.
 * Internal only (not exported) — called from registerCrew after the insert.
 *
 * Idempotency: fire-and-forget — Discord webhooks can occasionally
 * 429-rate-limit. We don't retry; we just log.
 *
 * Webhook URL is read from `DISCORD_REGISTRATION_WEBHOOK_URL` (server-only).
 */
async function sendCrewRegistrationNotice(
  crew: {
    id: string;
    name: string;
    instagram?: string | null;
    mainAddress?: string | null;
    lat?: number | null;
    lng?: number | null;
    description?: string | null;
  },
  editToken: string | null
): Promise<void> {
  const webhookUrl = process.env.DISCORD_REGISTRATION_WEBHOOK_URL;
  if (!webhookUrl) {
    console.warn(
      "DISCORD_REGISTRATION_WEBHOOK_URL not set — skipping Discord notification."
    );
    return;
  }

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://www.runhouse.club";
  const adminEditUrl = `${baseUrl}/admin/crew/edit/${crew.id}`;
  const adminListUrl = `${baseUrl}/admin/crew`;
  // User-facing self-edit URL — admin DMs this to the crew leader on Instagram
  // so they can update their own info without creating an account.
  const userEditUrl = editToken
    ? `${baseUrl}/crew/edit/${crew.id}?token=${editToken}`
    : null;

  const coordLine =
    crew.lat != null && crew.lng != null
      ? `${crew.lat.toFixed(5)}, ${crew.lng.toFixed(5)}`
      : "—";
  const naverLink =
    crew.lat != null && crew.lng != null
      ? `[지도에서 보기](https://map.naver.com/v5/?c=${crew.lng},${crew.lat},16,0,0,0,dh)`
      : null;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    {
      name: "인스타그램",
      value: crew.instagram || "—",
      inline: true,
    },
    {
      name: "좌표",
      value: coordLine,
      inline: true,
    },
  ];
  if (crew.mainAddress) {
    fields.push({ name: "주요 주소", value: crew.mainAddress, inline: false });
  }
  if (crew.description) {
    const trimmed =
      crew.description.length > 180
        ? crew.description.slice(0, 177) + "…"
        : crew.description;
    fields.push({ name: "소개", value: trimmed, inline: false });
  }
  fields.push({
    name: "관리자 링크",
    value:
      `🔧 [이 크루 검토 / 편집](${adminEditUrl})` +
      (naverLink ? ` · ${naverLink}` : "") +
      `\n📋 [전체 크루 목록 관리](${adminListUrl})`,
    inline: false,
  });
  // Self-service edit link — admin should DM this to the crew leader's
  // registered Instagram so they can update their own info later.
  if (userEditUrl) {
    fields.push({
      name: "✉️ 크루장 자가-편집 URL (인스타 DM으로 전달)",
      value: `\`${userEditUrl}\``,
      inline: false,
    });
  }

  const payload = {
    username: "런하우스 등록 알림",
    embeds: [
      {
        title: `🏃 새 크루 등록 요청`,
        description: `**${crew.name}** 가 승인 대기 중입니다.`,
        color: 0xc7ff00, // lime
        fields,
        timestamp: new Date().toISOString(),
        footer: {
          text: "is_visible = false · 검토 후 공개로 전환해주세요",
        },
      },
    ],
  };

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(
        `Discord webhook returned ${res.status}: ${body.slice(0, 200)}`
      );
    }
  } catch (err) {
    console.error("Discord webhook fetch failed:", err);
  }
}

// ──────────────────────────────────────────────────────────────────────
// Token-gated self-service edit flow
// ──────────────────────────────────────────────────────────────────────
//
// Each crew has an `edit_token` column populated by the DB on insert
// (see migrations/2026-05-16-add-edit-token.sql). The token lets a crew
// leader edit their own info without creating an account — the admin
// shares the token-bearing URL via the Instagram DM that was used at
// registration, which itself serves as identity proof.

// Shape returned to the edit page. We deliberately omit edit_token from
// the response — once validated, the client doesn't need to see it again.
export interface CrewForEdit {
  id: string;
  name: string;
  description: string;
  instagram: string | null;
  founded_date: string | null;
  activity_day: string | null;
  age_range: string | null;
  activity_locations: string[];
  location: {
    main_address: string;
    detail_address: string | null;
    latitude: number;
    longitude: number;
  };
  is_visible: boolean;
  /** 대표 사진(로고) 원본 URL. 미등록이면 null. */
  logo_image_url: string | null;
  /** 대표 사진 256px WebP 썸네일 URL. 생성 실패 시 null일 수 있다. */
  logo_thumb_url: string | null;
  /** 활동 사진. display_order 오름차순. */
  photos: { id: string; photo_url: string; display_order: number }[];
}

interface CrewLocationRow {
  main_address: string | null;
  detail_address: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface CrewActivityLocationRow {
  location_name: string;
}

interface CrewActivityDayRow {
  day_of_week: string;
}

interface CrewAgeRangeRow {
  min_age: number;
  max_age: number;
}

interface CrewRow {
  id: string;
  name: string;
  description: string;
  instagram: string | null;
  founded_date: string | null;
  is_visible: boolean;
  edit_token: string;
  crew_locations: CrewLocationRow[] | null;
  crew_activity_days: CrewActivityDayRow[] | null;
  crew_age_ranges: CrewAgeRangeRow[] | null;
  crew_activity_locations: CrewActivityLocationRow[] | null;
  logo_image_url: string | null;
  logo_thumb_url: string | null;
  crew_photos: CrewPhotoRow[] | null;
}

interface CrewPhotoRow {
  id: string;
  photo_url: string;
  display_order: number | null;
}

/**
 * Token-validated fetch of a crew's editable fields.
 *
 * Returns { crew } on success or { error } if the token is wrong / row
 * doesn't exist. We use a constant-time-ish comparison (string equality
 * is fine here — tokens are UUIDs with high entropy, not user passwords).
 *
 * Session fallback: if token is null/missing, checks getCrewSession() for a
 * matching crewId. Allows crew leaders to edit after PIN auth.
 */
export async function getCrewForEdit(
  crewId: string,
  token: string | null
): Promise<{ crew?: CrewForEdit; error?: string; tokenStale?: boolean }> {
  if (!crewId) {
    return { error: "missing-credentials" };
  }
  // 세션 fallback: token이 없어도, 또 토큰이 낡아서 일치하지 않아도
  // 세션의 crewId가 같으면 통과시킨다. (관리자가 edit_token을 회전한 뒤
  // 사용자가 예전 링크/localStorage 토큰으로 들어오는 경우가 흔하다.)
  let isSessionAuth = false;
  if (!token) {
    const session = await getCrewSession();
    isSessionAuth = session?.crewId === crewId;
    if (!isSessionAuth) return { error: "missing-credentials" };
  }
  try {
    const { data, error } = await serverSupabase
      .from("crews")
      .select(
        `
          id, name, description, instagram, founded_date,
          is_visible, edit_token, logo_image_url, logo_thumb_url,
          crew_locations ( main_address, detail_address, latitude, longitude ),
          crew_photos ( id, photo_url, display_order ),
          crew_activity_days ( day_of_week ),
          crew_age_ranges ( min_age, max_age ),
          crew_activity_locations ( location_name )
        `
      )
      .eq("id", crewId)
      .maybeSingle();

    if (error) {
      console.error("getCrewForEdit DB error:", error);
      return { error: "db-error" };
    }
    if (!data) {
      return { error: "not-found" };
    }

    const row = data as unknown as CrewRow;
    let tokenStale = false;
    if (!isSessionAuth && row.edit_token !== token) {
      // 토큰이 낡았을 수 있다 (admin이 edit_token 회전 / PIN 초기화).
      // PIN 세션이 살아 있으면 그것으로 통과시키고, 클라이언트가 저장해 둔
      // 무효 토큰을 정리하도록 tokenStale을 알려준다.
      const session = await getCrewSession();
      if (session?.crewId === crewId) {
        isSessionAuth = true;
        tokenStale = true;
      } else {
        // Don't leak whether the token was wrong vs the row missing.
        return { error: "invalid-token" };
      }
    }

    const loc = row.crew_locations?.[0] ?? null;
    const activityLocations =
      row.crew_activity_locations?.map((l) => l.location_name) ?? [];
    // Compose display strings from related tables (mirrors crew.service.ts).
    const activityDay =
      row.crew_activity_days && row.crew_activity_days.length > 0
        ? row.crew_activity_days.map((d) => d.day_of_week).join(", ")
        : null;
    const ageRangeRow = row.crew_age_ranges?.[0] ?? null;
    const ageRange = ageRangeRow
      ? `${ageRangeRow.min_age}~${ageRangeRow.max_age}대`
      : null;

    return {
      crew: {
        id: row.id,
        name: row.name,
        description: row.description,
        instagram: row.instagram,
        founded_date: row.founded_date,
        activity_day: activityDay,
        age_range: ageRange,
        is_visible: row.is_visible,
        activity_locations: activityLocations,
        location: {
          main_address: loc?.main_address ?? "",
          detail_address: loc?.detail_address ?? null,
          latitude: loc?.latitude ?? 0,
          longitude: loc?.longitude ?? 0,
        },
        logo_image_url: row.logo_image_url,
        logo_thumb_url: row.logo_thumb_url,
        photos: (row.crew_photos ?? [])
          .map((ph) => ({
            id: ph.id,
            photo_url: ph.photo_url,
            display_order: ph.display_order ?? 0,
          }))
          .sort((a, b) => a.display_order - b.display_order),
      },
      tokenStale,
    };
  } catch (err) {
    console.error("getCrewForEdit unexpected:", err);
    return { error: "exception" };
  }
}

/**
 * Updates the user-editable fields on a crew, gated by edit token.
 *
 * Editing the geo coordinates flips `is_visible` back to false so an
 * approved crew can't have its pin secretly relocated. Activity locations
 * use a delete-and-reinsert pattern (the simpler alternative to diffing).
 *
 * Returns the list of changed top-level field names so the caller can
 * notify the admin via Discord with a clean diff.
 */
export interface CrewEditPayload {
  name?: string;
  description?: string;
  instagram?: string | null;
  activity_day?: string | null;
  age_range?: string | null;
  activity_locations?: string[];
  location?: {
    main_address?: string;
    detail_address?: string | null;
    latitude?: number;
    longitude?: number;
  };
  /**
   * 대표 사진(로고). 클라이언트가 Storage 업로드를 마친 뒤 URL만 넘긴다
   * (압축·WebP 변환은 브라우저 전용이라 서버에서 못 한다).
   * 교체하지 않으면 undefined, 삭제하면 null.
   */
  logo?: { image_url: string; thumb_url: string | null } | null;
  /**
   * 활동 사진. existing = 유지할 기존 사진의 id 목록,
   * new = 새로 업로드해 얻은 public URL 목록.
   * 필드가 없으면 사진을 건드리지 않은 것으로 본다.
   */
  photos?: { existing: string[]; new: string[] };
}

/**
 * 수정 입력 검증 · 정규화 (2026-12-09 검토 1번) — 등록(registerCrew)과 같은 규칙.
 * 기존 값과 같은 필드는 검사하지 않는다(예전 데이터가 지금 규칙에 안 맞아도 다른 칸 저장은 되게).
 */
function normalizeCrewEdit(
  raw: CrewEditPayload,
  prev: CrewForEdit
): { ok: true; value: CrewEditPayload } | { ok: false; error: string } {
  const p = (raw ?? {}) as CrewEditPayload;
  const out: CrewEditPayload = {};

  if (p.name != null && p.name !== prev.name) {
    const v = str(p.name, 100);
    if (!v || v.length < 2) return { ok: false, error: "크루명은 2~100자로 적어 주세요." };
    out.name = v;
  }
  if (p.description != null && p.description !== prev.description) {
    const v = str(p.description, 5000);
    if (!v) return { ok: false, error: "크루 소개는 1~5000자로 적어 주세요." };
    out.description = v;
  }
  if (p.instagram !== undefined && (p.instagram || null) !== prev.instagram) {
    const v = optStr(typeof p.instagram === "string" ? p.instagram.replace(/^\s*@+/, "") : p.instagram, 100);
    if (v === undefined || (v && /[@\s]/.test(v)))
      return { ok: false, error: "인스타그램 아이디를 확인해 주세요." };
    out.instagram = v;
  }
  if (p.activity_day !== undefined && (p.activity_day || null) !== prev.activity_day) {
    if (p.activity_day !== null && typeof p.activity_day !== "string")
      return { ok: false, error: "활동 요일을 확인해 주세요." };
    const parts = (p.activity_day || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (s.length === 1 ? `${s}요일` : s));
    const days = Array.from(new Set(parts));
    if (days.length > 7 || !days.every((d) => (ACTIVITY_DAYS as readonly string[]).includes(d)))
      return { ok: false, error: "활동 요일을 확인해 주세요." };
    out.activity_day = days.length > 0 ? days.join(", ") : null;
  }
  if (p.age_range !== undefined && (p.age_range || null) !== prev.age_range) {
    if (p.age_range !== null && typeof p.age_range !== "string")
      return { ok: false, error: "연령대를 확인해 주세요." };
    const s = (p.age_range || "").trim();
    if (s) {
      const m = s.length <= 50 ? s.match(/(\d+)\s*[~\-—]\s*(\d+)/) : null;
      const min = m ? Number(m[1]) : NaN;
      const max = m ? Number(m[2]) : NaN;
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 100 || min > max)
        return { ok: false, error: "연령대를 확인해 주세요." };
      out.age_range = `${min}~${max}`;
    } else {
      out.age_range = null;
    }
  }
  if (Array.isArray(p.activity_locations)) {
    if (p.activity_locations.length > 20)
      return { ok: false, error: "활동 장소는 20곳까지 적을 수 있어요." };
    const locs: string[] = [];
    for (const l of p.activity_locations) {
      const v = str(l, 200);
      if (!v) return { ok: false, error: "활동 장소 이름을 확인해 주세요." };
      if (!locs.includes(v)) locs.push(v);
    }
    out.activity_locations = locs;
  } else if (p.activity_locations !== undefined) {
    return { ok: false, error: "활동 장소를 확인해 주세요." };
  }
  if (p.location) {
    const loc: NonNullable<CrewEditPayload["location"]> = {};
    if (p.location.main_address !== undefined && p.location.main_address !== prev.location.main_address) {
      const v = str(p.location.main_address, 200);
      if (!v) return { ok: false, error: "주소를 확인해 주세요." };
      loc.main_address = v;
    }
    if (p.location.detail_address !== undefined) {
      const v = optStr(p.location.detail_address, 500);
      if (v === undefined) return { ok: false, error: "상세 주소를 확인해 주세요." };
      loc.detail_address = v;
    }
    if (p.location.latitude !== undefined || p.location.longitude !== undefined) {
      const lat = coord(p.location.latitude, 90);
      const lng = coord(p.location.longitude, 180);
      if (lat === null || lng === null) return { ok: false, error: "지도 위치를 확인해 주세요." };
      loc.latitude = lat;
      loc.longitude = lng;
    }
    out.location = loc;
  }
  if (p.logo !== undefined) {
    if (p.logo === null) out.logo = null;
    else {
      const { image_url, thumb_url } = p.logo;
      // 이미지 URL 은 우리 공개 버킷 URL 만(바뀐 값만 검사 — 기존 값은 그대로 허용).
      if (image_url !== prev.logo_image_url && !isOwnPublicUrl(image_url, "crewLogos"))
        return { ok: false, error: "invalid-image-url" };
      if (thumb_url && thumb_url !== prev.logo_thumb_url && !isOwnPublicUrl(thumb_url, "crewLogos"))
        return { ok: false, error: "invalid-image-url" };
      out.logo = { image_url, thumb_url: thumb_url || null };
    }
  }
  if (p.photos !== undefined) {
    const fresh = Array.isArray(p.photos?.new) ? p.photos.new : [];
    const existing = Array.isArray(p.photos?.existing)
      ? p.photos.existing.filter((x): x is string => typeof x === "string")
      : [];
    if (fresh.length > MAX_CREW_PHOTOS || !fresh.every((u) => isOwnPublicUrl(u, "crewActivePicture")))
      return { ok: false, error: "invalid-image-url" };
    out.photos = { existing, new: fresh };
  }
  return { ok: true, value: out };
}

export async function updateCrewByToken(
  crewId: string,
  token: string | null,
  rawPayload: CrewEditPayload
): Promise<{
  success: boolean;
  error?: string;
  changedFields?: string[];
  visibilityReset?: boolean;
}> {
  // 1. Re-validate the token + fetch current state for the diff.
  const current = await getCrewForEdit(crewId, token);
  if (current.error || !current.crew) {
    return { success: false, error: current.error || "not-found" };
  }
  const prev = current.crew;

  const normalized = normalizeCrewEdit(rawPayload, prev);
  if (!normalized.ok) return { success: false, error: normalized.error };
  const payload = normalized.value;

  // 새로 받는 이미지가 이미 다른 행이 쓰는 파일이면 거부(검토 2번).
  const newLogoUrls =
    payload.logo && payload.logo.image_url !== prev.logo_image_url
      ? [payload.logo.image_url, payload.logo.thumb_url !== prev.logo_thumb_url ? payload.logo.thumb_url : null]
      : [];
  if (
    !(await areFreshUploads("crewLogos", newLogoUrls)) ||
    !(await areFreshUploads("crewActivePicture", payload.photos?.new ?? []))
  )
    return { success: false, error: "invalid-image-url" };

  const changedFields: string[] = [];

  // 2. Build the `crews` row update only with fields that actually changed.
  const crewUpdate: Record<string, unknown> = {};
  if (payload.name != null && payload.name !== prev.name) {
    crewUpdate.name = payload.name;
    changedFields.push("크루명");
  }
  if (
    payload.description != null &&
    payload.description !== prev.description
  ) {
    crewUpdate.description = payload.description;
    changedFields.push("소개");
  }
  if (
    payload.instagram !== undefined &&
    (payload.instagram || null) !== prev.instagram
  ) {
    crewUpdate.instagram = payload.instagram || null;
    changedFields.push("인스타그램");
  }
  // activity_day / age_range are stored in separate related tables
  // (crew_activity_days, crew_age_ranges). We detect change at the display-
  // string level here, then apply delete+reinsert below in step 7b/7c.
  const activityDayChanged =
    payload.activity_day !== undefined &&
    (payload.activity_day || null) !== prev.activity_day;
  if (activityDayChanged) changedFields.push("활동 요일");

  const ageRangeChanged =
    payload.age_range !== undefined &&
    (payload.age_range || null) !== prev.age_range;
  if (ageRangeChanged) changedFields.push("연령대");

  // 3. Detect location coordinate change — if so, force re-approval.
  let visibilityReset = false;
  let locationChanged = false;
  if (payload.location) {
    const { latitude, longitude, main_address, detail_address } = payload.location;
    if (
      typeof latitude === "number" &&
      typeof longitude === "number" &&
      (latitude !== prev.location.latitude ||
        longitude !== prev.location.longitude)
    ) {
      locationChanged = true;
      changedFields.push("지도 위치 (좌표)");
    }
    if (
      typeof main_address === "string" &&
      main_address !== prev.location.main_address
    ) {
      locationChanged = true;
      if (!changedFields.includes("지도 위치 (좌표)")) {
        changedFields.push("주소");
      }
    }
    if (
      detail_address !== undefined &&
      (detail_address || null) !== prev.location.detail_address
    ) {
      locationChanged = true;
    }
  }

  // 4. Activity locations diff (set comparison)
  let activityLocationsChanged = false;
  if (Array.isArray(payload.activity_locations)) {
    const next = [...payload.activity_locations].sort();
    const before = [...prev.activity_locations].sort();
    if (
      next.length !== before.length ||
      next.some((v, i) => v !== before[i])
    ) {
      activityLocationsChanged = true;
      changedFields.push("활동 장소");
    }
  }

  // 4-b. 대표 사진(로고) diff — payload.logo가 있을 때만 건드린다.
  let logoChanged = false;
  const prevLogoUrl = prev.logo_image_url;
  const prevLogoThumbUrl = prev.logo_thumb_url;
  if (payload.logo !== undefined) {
    const nextUrl = payload.logo?.image_url ?? null;
    if (nextUrl !== prevLogoUrl) {
      logoChanged = true;
      crewUpdate.logo_image_url = nextUrl;
      crewUpdate.logo_thumb_url = payload.logo?.thumb_url ?? null;
      changedFields.push("대표 사진");
    }
  }

  // 4-c. 활동 사진 diff — 유지 목록(existing)과 신규 URL(new)로 판단.
  let photosChanged = false;
  const prevPhotos = prev.photos ?? [];
  let photosToDelete: { id: string; photo_url: string }[] = [];
  if (payload.photos) {
    const keep = new Set(payload.photos.existing);
    photosToDelete = prevPhotos.filter((ph) => !keep.has(ph.id));
    if (photosToDelete.length > 0 || payload.photos.new.length > 0) {
      photosChanged = true;
      changedFields.push("활동 사진");
    }
  }

  if (
    Object.keys(crewUpdate).length === 0 &&
    !locationChanged &&
    !activityLocationsChanged &&
    !activityDayChanged &&
    !ageRangeChanged &&
    !logoChanged &&
    !photosChanged
  ) {
    return { success: true, changedFields: [] };
  }

  // 5. Apply crews row update + visibility reset if location moved.
  if (locationChanged && prev.is_visible) {
    crewUpdate.is_visible = false;
    visibilityReset = true;
  }
  if (Object.keys(crewUpdate).length > 0) {
    const { error } = await serverSupabase
      .from("crews")
      .update(crewUpdate)
      .eq("id", crewId);
    if (error) {
      console.error("updateCrewByToken crews update error:", error);
      return { success: false, error: "db-crews" };
    }
  }

  // 6. crew_locations is a separate row; one-per-crew so update by crew_id.
  if (locationChanged && payload.location) {
    const locUpdate: Record<string, unknown> = {};
    if (typeof payload.location.main_address === "string")
      locUpdate.main_address = payload.location.main_address;
    if (payload.location.detail_address !== undefined)
      locUpdate.detail_address = payload.location.detail_address;
    if (typeof payload.location.latitude === "number")
      locUpdate.latitude = payload.location.latitude;
    if (typeof payload.location.longitude === "number")
      locUpdate.longitude = payload.location.longitude;
    const { error } = await serverSupabase
      .from("crew_locations")
      .update(locUpdate)
      .eq("crew_id", crewId);
    if (error) {
      console.error("updateCrewByToken crew_locations error:", error);
      return { success: false, error: "db-location" };
    }
  }

  // 7. Activity locations: simplest pattern is delete-and-reinsert.
  if (activityLocationsChanged && payload.activity_locations) {
    const { error: delErr } = await serverSupabase
      .from("crew_activity_locations")
      .delete()
      .eq("crew_id", crewId);
    if (delErr) {
      console.error("updateCrewByToken activity delete error:", delErr);
      return { success: false, error: "db-activity-locations" };
    }
    if (payload.activity_locations.length > 0) {
      const rows = payload.activity_locations.map((name) => ({
        crew_id: crewId,
        location_name: name,
      }));
      const { error: insErr } = await serverSupabase
        .from("crew_activity_locations")
        .insert(rows);
      if (insErr) {
        console.error("updateCrewByToken activity insert error:", insErr);
        return { success: false, error: "db-activity-locations-insert" };
      }
    }
  }

  // 7b. Activity days: input is a comma-joined display string ("월요일, 화요일").
  // Parse → delete + reinsert into crew_activity_days.
  if (activityDayChanged) {
    const dayNames = (payload.activity_day || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const { error: delErr } = await serverSupabase
      .from("crew_activity_days")
      .delete()
      .eq("crew_id", crewId);
    if (delErr) {
      console.error("updateCrewByToken activity_days delete error:", delErr);
      return { success: false, error: "db-activity-days" };
    }
    if (dayNames.length > 0) {
      const { error: insErr } = await serverSupabase
        .from("crew_activity_days")
        .insert(dayNames.map((d) => ({ crew_id: crewId, day_of_week: d })));
      if (insErr) {
        console.error("updateCrewByToken activity_days insert error:", insErr);
        return { success: false, error: "db-activity-days-insert" };
      }
    }
  }

  // 7c. Age range: input is a display string ("20~39대" or "20-39"). Parse
  // two integers; if parse fails treat as no-op (don't wipe the existing row).
  if (ageRangeChanged) {
    const m = (payload.age_range || "").match(/(\d+)\s*[~\-—]\s*(\d+)/);
    if (m) {
      const minAge = parseInt(m[1], 10);
      const maxAge = parseInt(m[2], 10);
      if (
        Number.isFinite(minAge) &&
        Number.isFinite(maxAge) &&
        minAge <= maxAge
      ) {
        const { error: delErr } = await serverSupabase
          .from("crew_age_ranges")
          .delete()
          .eq("crew_id", crewId);
        if (delErr) {
          console.error("updateCrewByToken age_ranges delete error:", delErr);
          return { success: false, error: "db-age-range" };
        }
        const { error: insErr } = await serverSupabase
          .from("crew_age_ranges")
          .insert({ crew_id: crewId, min_age: minAge, max_age: maxAge });
        if (insErr) {
          console.error("updateCrewByToken age_ranges insert error:", insErr);
          return { success: false, error: "db-age-range-insert" };
        }
      }
    } else if (!payload.age_range) {
      // empty input → clear the row
      const { error: delErr } = await serverSupabase
        .from("crew_age_ranges")
        .delete()
        .eq("crew_id", crewId);
      if (delErr) {
        console.error("updateCrewByToken age_ranges clear error:", delErr);
        return { success: false, error: "db-age-range" };
      }
    }
  }

  // 7-b. 대표 사진(로고) 교체 — crews row는 위 5단계에서 이미 업데이트됐다.
  //      이전 파일은 여기서 Storage에서 지운다(실패해도 진행).
  if (logoChanged) {
    // 다른 행이 같은 파일을 가리키면 removePublicFiles 가 지우지 않는다(검토 2번).
    await removePublicFiles("crewLogos", [
      prevLogoUrl && prevLogoUrl !== payload.logo?.image_url ? prevLogoUrl : null,
      prevLogoThumbUrl && prevLogoThumbUrl !== payload.logo?.thumb_url ? prevLogoThumbUrl : null,
    ]);
  }

  // 7-c. 활동 사진 — 뺀 사진은 DB에서 지우고 Storage 파일도 정리한 뒤,
  //      남은 사진 뒤에 새 사진을 이어 붙인다(display_order 연속).
  if (photosChanged && payload.photos) {
    if (photosToDelete.length > 0) {
      const { error: delErr } = await serverSupabase
        .from("crew_photos")
        .delete()
        .in(
          "id",
          photosToDelete.map((ph) => ph.id)
        );
      if (delErr) {
        console.error("updateCrewByToken crew_photos delete error:", delErr);
        return { success: false, error: "db-photos" };
      }
      await removePublicFiles(
        "crewActivePicture",
        photosToDelete.map((ph) => ph.photo_url)
      );
    }

    if (payload.photos.new.length > 0) {
      const keep = new Set(payload.photos.existing);
      const maxOrder = prevPhotos
        .filter((ph) => keep.has(ph.id))
        .reduce((max, ph) => Math.max(max, ph.display_order), -1);
      const rows = payload.photos.new.map((url, i) => ({
        crew_id: crewId,
        photo_url: url,
        display_order: maxOrder + 1 + i,
      }));
      const { error: insErr } = await serverSupabase
        .from("crew_photos")
        .insert(rows);
      if (insErr) {
        console.error("updateCrewByToken crew_photos insert error:", insErr);
        return { success: false, error: "db-photos-insert" };
      }
    }
  }

  // 8. Cache invalidation — map page and home rely on this data. The tag
  // invalidates the `unstable_cache`-wrapped getCrews data layer; the path
  // calls bust the per-route render cache for navigation freshness.
  await revalidateCrewsCache(crewId);

  // 9. Discord notification with diff. Fire-and-forget.
  notifyCrewEdit({
    crewId,
    crewName: payload.name || prev.name,
    changedFields,
    visibilityReset,
  }).catch((err) => console.error("notifyCrewEdit failed:", err));

  return { success: true, changedFields, visibilityReset };
}

/**
 * Posts a Discord embed describing a user-initiated edit so the admin
 * can spot abuse or just stay informed. Returns silently on failure.
 */
async function notifyCrewEdit(p: {
  crewId: string;
  crewName: string;
  changedFields: string[];
  visibilityReset: boolean;
}): Promise<void> {
  const webhookUrl = process.env.DISCORD_REGISTRATION_WEBHOOK_URL;
  if (!webhookUrl) return;
  if (p.changedFields.length === 0) return;

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://www.runhouse.club";
  const adminEditUrl = `${baseUrl}/admin/crew/edit/${p.crewId}`;

  const payload = {
    username: "런하우스 수정 알림",
    embeds: [
      {
        title: p.visibilityReset
          ? "🔄 크루 정보 수정됨 · 좌표 변경 → 재승인 필요"
          : "✏️ 크루 정보 수정됨",
        description: `**${p.crewName}** 가 정보를 수정했습니다.`,
        color: p.visibilityReset ? 0xff8800 : 0xc7ff00,
        fields: [
          {
            name: "변경된 필드",
            value: p.changedFields.map((f) => `· ${f}`).join("\n"),
            inline: false,
          },
          {
            name: "관리자 링크",
            value: `🔧 [이 크루 확인 / 편집](${adminEditUrl})`,
            inline: false,
          },
        ],
        timestamp: new Date().toISOString(),
        footer: p.visibilityReset
          ? { text: "is_visible = false 로 자동 전환 · 재검토 후 다시 공개해주세요" }
          : { text: "사용자 자가-편집 (edit_token)" },
      },
    ],
  };

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(
        `notifyCrewEdit webhook ${res.status}: ${body.slice(0, 200)}`
      );
    }
  } catch (err) {
    console.error("notifyCrewEdit fetch failed:", err);
  }
}

// ──────────────────────────────────────────────────────────────────────
// Admin-only actions (2026-12-08: 서명 쿠키 admin_sig 필수)
// ──────────────────────────────────────────────────────────────────────
//
// 서버 액션은 공개 POST 엔드포인트다. 미들웨어는 /admin 페이지 요청만 막고,
// `auth=true` 쿠키는 서명이 없어 누구나 만들 수 있다. 그래서 관리자 액션은
// 모두 isSignedAdmin()(auth=true + HMAC 서명된 admin_sig)을 직접 확인한다.

const UNAUTHORIZED = "권한이 없습니다. 관리자 로그인을 다시 해 주세요.";

/**
 * Admin-only: rotate a crew's edit token so any previously-shared URL
 * stops working. Called from the admin edit page when a link is leaked.
 */
export async function rotateCrewEditToken(
  crewId: string
): Promise<{ success: boolean; newToken?: string; error?: string }> {
  if (!(await isSignedAdmin())) return { success: false, error: UNAUTHORIZED };
  try {
    const newToken = crypto.randomUUID();
    const { error } = await serverSupabase
      .from("crews")
      .update({ edit_token: newToken })
      .eq("id", crewId);
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, newToken };
  } catch (err) {
    console.error("rotateCrewEditToken failed:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "unknown",
    };
  }
}

/**
 * Update the visibility (is_visible) of a crew.
 * Used by admin pages to approve or hide crews.
 */
export async function updateCrewVisibility(
  crewId: string,
  isVisible: boolean
): Promise<{ success: boolean; error?: string }> {
  if (!(await isSignedAdmin())) return { success: false, error: UNAUTHORIZED };
  try {
    const { error } = await serverSupabase
      .from("crews")
      .update({ is_visible: !!isVisible })
      .eq("id", crewId);

    if (error) {
      return { success: false, error: error.message };
    }

    await revalidateCrewsCache(crewId);
    return { success: true };
  } catch (err) {
    console.error("크루 가시성 업데이트 실패:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "알 수 없는 오류",
    };
  }
}

/**
 * Invalidate the public crew cache after a mutation.
 *
 * Server mutations below already call this; it stays exported because the
 * admin edit page (`/admin/crew/edit/[id]`) also calls it after saving.
 * It only busts caches — it never writes data.
 */
export async function revalidateCrewsCache(
  crewId?: string
): Promise<{ success: boolean }> {
  revalidateTag(CREWS_CACHE_TAG);
  revalidatePath("/");
  revalidatePath("/map");
  revalidatePath("/crew/list");
  revalidatePath("/regions");
  revalidatePath("/regions/[code]", "page");
  revalidatePath("/sitemap.xml");
  if (crewId) {
    revalidatePath(`/crew/${crewId}`);
    revalidatePath(`/crew/edit/${crewId}`);
  }
  return { success: true };
}

/**
 * Delete a crew and its associated storage assets.
 * ON DELETE CASCADE in the DB handles related table cleanup.
 */
export async function deleteCrew(
  crewId: string
): Promise<{ success: boolean; error?: string }> {
  if (!(await isSignedAdmin())) return { success: false, error: UNAUTHORIZED };
  try {
    const { data: crew, error: getError } = await serverSupabase
      .from("crews")
      .select("logo_image_url, logo_thumb_url, crew_photos ( photo_url )")
      .eq("id", crewId)
      .single();

    if (getError) {
      return { success: false, error: getError.message };
    }

    const { error: deleteError } = await serverSupabase
      .from("crews")
      .delete()
      .eq("id", crewId);

    if (deleteError) {
      return { success: false, error: deleteError.message };
    }

    // 행을 지운 뒤 파일 정리(실패해도 진행). 로고 원본·썸네일, 활동 사진.
    const row = crew as {
      logo_image_url: string | null;
      logo_thumb_url: string | null;
      crew_photos: { photo_url: string }[] | null;
    };
    await removePublicFiles("crewLogos", [row.logo_image_url, row.logo_thumb_url]);
    await removePublicFiles(
      "crewActivePicture",
      (row.crew_photos ?? []).map((p) => p.photo_url)
    );

    await revalidateCrewsCache(crewId);
    return { success: true };
  } catch (err) {
    console.error("크루 삭제 실패:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "알 수 없는 오류",
    };
  }
}

/** 관리자 목록 한 줄. 숨김 크루 포함. 민감 열(edit_token·pin_*)은 싣지 않는다. */
export type AdminCrew = Crew & { is_visible: boolean };

interface AdminCrewRow {
  id: string;
  name: string;
  description: string;
  instagram?: string;
  logo_image_url?: string;
  logo_thumb_url?: string | null;
  is_visible: boolean;
  created_at: string;
  founded_date: string;
  crew_locations: Array<{
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  }>;
  crew_activity_days: Array<{ day_of_week: string }>;
  crew_age_ranges: Array<{ min_age: number; max_age: number }>;
  crew_activity_locations?: Array<{ location_name: string }>;
  crew_photos?: Array<{ id: string; photo_url: string; display_order: number }>;
  crew_join_methods?: Array<{
    method_type: "instagram_dm" | "open_chat" | "other";
    link_url?: string;
    description?: string;
  }>;
}

/**
 * Admin-only: 숨김 크루를 포함한 전체 목록. 예전에는 브라우저(anon)가 직접 읽었지만
 * RLS 잠금 뒤 anon 은 공개(is_visible) 크루만 볼 수 있어 서버로 옮겼다.
 */
export async function listAdminCrews(): Promise<
  { ok: true; crews: AdminCrew[] } | { ok: false; error: string }
> {
  if (!(await isSignedAdmin())) return { ok: false, error: UNAUTHORIZED };
  const { data, error } = await serverSupabase
    .from("crews")
    .select(
      `
      id, name, logo_image_url, logo_thumb_url, is_visible, description,
      instagram, created_at, founded_date,
      crew_locations ( main_address, detail_address, latitude, longitude ),
      crew_activity_days ( day_of_week ),
      crew_age_ranges ( min_age, max_age ),
      crew_activity_locations ( location_name ),
      crew_photos ( id, photo_url, display_order ),
      crew_join_methods ( method_type, link_url, description )
    `
    )
    .order("created_at", { ascending: false });
  if (error) {
    console.error("listAdminCrews failed:", error);
    return { ok: false, error: error.message };
  }

  const crews = ((data ?? []) as unknown as AdminCrewRow[]).map((crew) => {
    const crewJoinMethods = (crew.crew_join_methods ?? []).map((m) => ({
      method_type: m.method_type,
      link_url: m.link_url ?? undefined,
      description: m.description ?? undefined,
    }));
    const openChatMethod = crewJoinMethods.find(
      (m) => m.method_type === "open_chat" || m.method_type === "other"
    );
    const loc = crew.crew_locations?.[0];
    return {
      id: crew.id,
      name: crew.name,
      description: crew.description,
      instagram: crew.instagram ?? undefined,
      logo_image: crew.logo_image_url ?? undefined,
      logo_thumb_url: crew.logo_thumb_url ?? null,
      created_at: crew.created_at,
      founded_date: crew.founded_date,
      is_visible: crew.is_visible,
      activity_day: crew.crew_activity_days?.map((d) => d.day_of_week).join(", "),
      age_range: crew.crew_age_ranges?.[0]
        ? `${crew.crew_age_ranges[0].min_age}~${crew.crew_age_ranges[0].max_age}세`
        : undefined,
      location: {
        lat: loc?.latitude || 0,
        lng: loc?.longitude || 0,
        main_address: loc?.main_address || "주소 없음",
        address: loc?.detail_address || "",
      },
      activity_locations:
        crew.crew_activity_locations?.map((l) => l.location_name) || [],
      photos: crew.crew_photos
        ? [...crew.crew_photos]
            .sort((a, b) => a.display_order - b.display_order)
            .map((p) => p.photo_url)
        : [],
      join_methods: crewJoinMethods,
      use_instagram_dm: crewJoinMethods.some((m) => m.method_type === "instagram_dm"),
      open_chat_link: openChatMethod?.link_url || undefined,
      crew_photos: crew.crew_photos,
    } satisfies AdminCrew;
  });
  return { ok: true, crews };
}

/** 관리자 편집 화면 저장 입력 (`crewService.updateCrew` 와 같은 모양). */
export interface AdminCrewUpdate {
  name: string;
  description: string;
  instagram?: string;
  location: {
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  };
  activity_locations?: string[];
  activity_days: string[];
  founded_date?: string;
  age_range?: { min_age: number; max_age: number };
  logo_image_url?: string;
  logo_thumb_url?: string;
  use_instagram_dm?: boolean;
  open_chat_link?: string;
  /** existing = 유지할 기존 사진 id, new = 새로 올린 공개 URL */
  crew_photos?: { existing: string[]; new: string[] };
}

/**
 * Admin-only: 크루 정보 저장. 예전 `crewService.updateCrew`(브라우저 anon 쓰기)와
 * 같은 동작을 service role 로 한다. 가시성은 updateCrewVisibility 가 따로 맡는다.
 */
export async function adminUpdateCrew(
  crewId: string,
  input: AdminCrewUpdate
): Promise<{ success: boolean; error?: string }> {
  if (!(await isSignedAdmin())) return { success: false, error: UNAUTHORIZED };
  if (!crewId) return { success: false, error: "not-found" };

  const name = str(input?.name, 100);
  if (!name) return { success: false, error: "크루명을 확인해 주세요." };
  const description = str(input.description, 5000);
  if (!description) return { success: false, error: "크루 소개를 확인해 주세요." };
  const instagram = optStr(input.instagram, 100);
  if (instagram === undefined) return { success: false, error: "인스타그램을 확인해 주세요." };
  const mainAddress = str(input.location?.main_address, 200);
  const detailAddress = optStr(input.location?.detail_address, 500);
  const latitude = coord(input.location?.latitude, 90);
  const longitude = coord(input.location?.longitude, 180);
  if (!mainAddress || detailAddress === undefined || latitude === null || longitude === null)
    return { success: false, error: "위치를 확인해 주세요." };
  const days = Array.isArray(input.activity_days) ? Array.from(new Set(input.activity_days)) : [];
  if (!days.every((d) => (ACTIVITY_DAYS as readonly string[]).includes(d)))
    return { success: false, error: "활동 요일을 확인해 주세요." };
  if (input.age_range) {
    const { min_age, max_age } = input.age_range;
    if (!Number.isInteger(min_age) || !Number.isInteger(max_age) || min_age < 0 || max_age > 100 || min_age > max_age)
      return { success: false, error: "연령대를 확인해 주세요." };
  }
  const founded = input.founded_date ? String(input.founded_date).slice(0, 10) : undefined;
  if (founded && !/^\d{4}-\d{2}-\d{2}$/.test(founded))
    return { success: false, error: "개설일을 확인해 주세요." };
  const openChat = safeLink(input.open_chat_link);
  if (openChat === undefined) return { success: false, error: "오픈채팅 링크를 확인해 주세요." };

  // 현재 값 — 로고 URL 이 그대로면(예전 형식 URL 포함) 검증 없이 통과시키기 위함.
  const { data: cur, error: curErr } = await serverSupabase
    .from("crews")
    .select("logo_image_url, logo_thumb_url")
    .eq("id", crewId)
    .maybeSingle();
  if (curErr || !cur) return { success: false, error: "크루를 찾을 수 없습니다." };
  const prev = cur as { logo_image_url: string | null; logo_thumb_url: string | null };
  const logoUrl = input.logo_image_url || undefined;
  const thumbUrl = input.logo_thumb_url || undefined;
  if (logoUrl && logoUrl !== prev.logo_image_url && !isOwnPublicUrl(logoUrl, "crewLogos"))
    return { success: false, error: "로고 이미지 주소가 올바르지 않습니다." };
  if (thumbUrl && thumbUrl !== prev.logo_thumb_url && !isOwnPublicUrl(thumbUrl, "crewLogos"))
    return { success: false, error: "로고 썸네일 주소가 올바르지 않습니다." };
  const newPhotoUrls = input.crew_photos?.new ?? [];
  if (newPhotoUrls.length > MAX_CREW_PHOTOS || !newPhotoUrls.every((u) => isOwnPublicUrl(u, "crewActivePicture")))
    return { success: false, error: "활동 사진 주소가 올바르지 않습니다." };
  if (
    !(await areFreshUploads("crewLogos", [
      logoUrl && logoUrl !== prev.logo_image_url ? logoUrl : null,
      thumbUrl && thumbUrl !== prev.logo_thumb_url ? thumbUrl : null,
    ])) ||
    !(await areFreshUploads("crewActivePicture", newPhotoUrls))
  )
    return { success: false, error: "다른 크루·매장이 쓰는 이미지는 넣을 수 없습니다." };

  const activityLocations = Array.from(
    new Set(
      (Array.isArray(input.activity_locations) ? input.activity_locations : [])
        .map((l) => str(l, 200))
        .filter((l): l is string => !!l)
    )
  ).slice(0, 20);

  try {
    // 1+2. 기본 정보 + 위치
    const crewPatch: Record<string, unknown> = {
      name,
      description,
      instagram,
    };
    if (founded) crewPatch.founded_date = founded;
    if (logoUrl) crewPatch.logo_image_url = logoUrl;
    if (thumbUrl) crewPatch.logo_thumb_url = thumbUrl;
    const [crewResult, locationResult] = await Promise.all([
      serverSupabase.from("crews").update(crewPatch).eq("id", crewId),
      serverSupabase
        .from("crew_locations")
        .update({
          main_address: mainAddress,
          detail_address: detailAddress,
          latitude,
          longitude,
        })
        .eq("crew_id", crewId),
    ]);
    if (crewResult.error) throw crewResult.error;
    if (locationResult.error) throw locationResult.error;

    // 3. 요일·활동 장소·가입 방식: 지우고 다시 넣기 (예전 브라우저 로직과 동일)
    const deleteResults = await Promise.all([
      serverSupabase.from("crew_activity_days").delete().eq("crew_id", crewId),
      activityLocations.length > 0
        ? serverSupabase.from("crew_activity_locations").delete().eq("crew_id", crewId)
        : Promise.resolve({ error: null }),
      serverSupabase.from("crew_join_methods").delete().eq("crew_id", crewId),
    ]);
    for (const r of deleteResults) if (r.error) throw r.error;

    const joinMethods: Array<{ crew_id: string; method_type: string; link_url: string | null; description: string }> = [];
    if (input.use_instagram_dm) {
      joinMethods.push({
        crew_id: crewId,
        method_type: "instagram_dm",
        link_url: null,
        description: "인스타그램 DM으로 문의",
      });
    }
    if (openChat) {
      joinMethods.push({
        crew_id: crewId,
        method_type: "open_chat",
        link_url: openChat,
        description: "오픈채팅 링크로 참여",
      });
    }

    const inserts: PromiseLike<{ error: unknown }>[] = [];
    if (days.length > 0) {
      inserts.push(
        serverSupabase
          .from("crew_activity_days")
          .insert(days.map((d) => ({ crew_id: crewId, day_of_week: d })))
      );
    }
    if (input.age_range) {
      inserts.push(
        serverSupabase
          .from("crew_age_ranges")
          .update({ min_age: input.age_range.min_age, max_age: input.age_range.max_age })
          .eq("crew_id", crewId)
      );
    }
    if (activityLocations.length > 0) {
      inserts.push(
        serverSupabase
          .from("crew_activity_locations")
          .insert(activityLocations.map((l) => ({ crew_id: crewId, location_name: l })))
      );
    }
    if (joinMethods.length > 0) {
      inserts.push(serverSupabase.from("crew_join_methods").insert(joinMethods));
    }
    for (const r of await Promise.all(inserts)) if (r.error) throw r.error;

    // 4. 활동 사진 — 유지 목록 밖은 지우고(파일도 정리), 새 URL 은 뒤에 붙인다.
    if (input.crew_photos) {
      try {
        const { data: existing, error: getErr } = await serverSupabase
          .from("crew_photos")
          .select("id, photo_url, display_order")
          .eq("crew_id", crewId);
        if (getErr) throw getErr;
        const rows = (existing ?? []) as { id: string; photo_url: string; display_order: number | null }[];
        const keep = new Set(input.crew_photos.existing ?? []);
        const toDelete = rows.filter((p) => !keep.has(p.id));
        if (toDelete.length > 0) {
          const { error: delErr } = await serverSupabase
            .from("crew_photos")
            .delete()
            .in("id", toDelete.map((p) => p.id));
          if (delErr) throw delErr;
          await removePublicFiles("crewActivePicture", toDelete.map((p) => p.photo_url));
        }
        if (newPhotoUrls.length > 0) {
          const maxOrder = rows.length > 0 ? Math.max(...rows.map((p) => p.display_order || 0)) : 0;
          const { error: insErr } = await serverSupabase.from("crew_photos").insert(
            newPhotoUrls.map((url, i) => ({
              crew_id: crewId,
              photo_url: url,
              display_order: maxOrder + i + 1,
            }))
          );
          if (insErr) throw insErr;
        }
      } catch (photoError) {
        // 예전과 같이 사진 처리 오류는 기록만 하고 저장은 성공으로 둔다.
        console.error("크루 활동 사진 처리 중 오류:", photoError);
      }
    }

    // 5. 로고를 바꿨다면 이전 파일 정리
    if (logoUrl && prev.logo_image_url && logoUrl !== prev.logo_image_url) {
      await removePublicFiles("crewLogos", [
        prev.logo_image_url,
        thumbUrl && thumbUrl !== prev.logo_thumb_url ? prev.logo_thumb_url : null,
      ]);
    }

    await revalidateCrewsCache(crewId);
    return { success: true };
  } catch (err) {
    console.error("adminUpdateCrew failed:", err);
    const message =
      err && typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message)
        : "크루 정보 업데이트에 실패했습니다.";
    return { success: false, error: message };
  }
}
