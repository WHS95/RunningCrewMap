// src/lib/server/storageUrl.ts
// 브라우저가 Storage 에 올린 뒤 서버 액션으로 넘기는 이미지 URL 검증.
//
// 서버 액션은 공개 엔드포인트라 아무 문자열이나 들어올 수 있다. DB 에는 우리 프로젝트의
// 공개 버킷 URL 만 저장하고(외부 이미지·스크립트 URL 차단), 삭제할 때도 그 버킷의 파일명만 지운다.
//
// 소유 확인 (2026-12-09 검토 2번)
//   버킷 공개 INSERT 정책 때문에 업로드 파일명으로는 "누구 파일인지" 알 수 없고, 이미 운영에 있는
//   예전 파일명도 증명할 방법이 없다. 그래서 "DB 참조"로 판단한다.
//   1) 쓰기: 새로 받는 이미지 URL 이 이미 다른 행(크루·매장 어디든)에서 쓰이고 있으면 거부한다
//      → 남의 사진 URL 을 내 행에 넣어 두었다가 교체·삭제로 지우게 만드는 경로를 막는다.
//   2) 삭제: 행을 고치거나 지운 "뒤에" 같은 파일을 가리키는 행이 하나라도 남아 있으면 지우지 않는다
//      → 1) 이전에 이미 들어간 예전 데이터와 관리자 삭제 경로까지 같은 보호를 받는다.
//   조회가 실패하면 쓰기는 거부, 삭제는 건너뛴다(고아 파일이 남는 쪽으로 닫는다).
//   업로드 nonce 방식은 브라우저 업로드 코드 · 열린 옛 번들 · 예전 파일명과의 호환이 필요해 택하지 않았다.
import "server-only";
import { serverSupabase } from "@/lib/server/supabase";

export type PublicBucket = "crewLogos" | "crewActivePicture" | "storePhotos";

function publicPrefix(bucket: PublicBucket): string | null {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!base) return null;
  return `${base}/storage/v1/object/public/${bucket}/`;
}

/** 우리 프로젝트의 해당 공개 버킷 URL 인지. 파일명에 경로 구분자·상위 경로가 없어야 한다. */
export function isOwnPublicUrl(url: unknown, bucket: PublicBucket): url is string {
  if (typeof url !== "string" || url.length === 0 || url.length > 1000) return false;
  const prefix = publicPrefix(bucket);
  if (!prefix || !url.startsWith(prefix)) return false;
  const rest = url.slice(prefix.length).split("?")[0];
  return /^[A-Za-z0-9._-]+$/.test(rest) && !rest.startsWith(".");
}

/** 공개 URL 에서 버킷 안 파일명만 꺼낸다. 우리 버킷 URL 이 아니면 null. */
export function fileNameFromPublicUrl(url: string | null | undefined, bucket: PublicBucket): string | null {
  if (!url || !isOwnPublicUrl(url, bucket)) return null;
  const prefix = publicPrefix(bucket)!;
  return url.slice(prefix.length).split("?")[0];
}

/**
 * 이미지 URL 을 담는 모든 열. 새 이미지 열을 만들면 여기에 추가해야 소유 확인이 그 열도 본다.
 * 버킷과 상관없이 전부 조회한다(예전 데이터가 다른 버킷 URL 을 담고 있어도 안전한 쪽으로).
 */
const IMAGE_REFERENCES: ReadonlyArray<{ table: string; cols: readonly string[] }> = [
  { table: "crews", cols: ["logo_image_url", "logo_thumb_url"] },
  { table: "crew_photos", cols: ["photo_url"] },
  { table: "stores", cols: ["main_image_url", "logo_url", "logo_thumb_url"] },
  { table: "store_photos", cols: ["photo_url"] },
];

/**
 * 주어진 파일명들 중 지금 DB 의 어떤 행이든 가리키고 있는 것. 조회 실패 시 null.
 * like 패턴의 `_` 는 한 글자 와일드카드라 실제보다 넓게 걸린다 — 넓게 걸리면 "쓰는 중"으로 보므로 안전한 쪽.
 */
export async function findReferencedFiles(
  bucket: PublicBucket,
  names: string[]
): Promise<Set<string> | null> {
  const uniq = Array.from(new Set(names.filter((n) => /^[A-Za-z0-9._-]+$/.test(n))));
  const found = new Set<string>();
  if (uniq.length === 0) return found;
  for (const { table, cols } of IMAGE_REFERENCES) {
    const filters = cols.flatMap((c) => uniq.map((n) => `${c}.like."*/${bucket}/${n}*"`));
    const { data, error } = await serverSupabase
      .from(table)
      .select(cols.join(","))
      .or(filters.join(","))
      .limit(1000);
    if (error) {
      console.error(`[storage] 참조 조회 실패(${table}):`, error.message);
      return null;
    }
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      for (const c of cols) {
        const v = row[c];
        if (typeof v !== "string") continue;
        for (const n of uniq) if (v.includes(`/${bucket}/${n}`)) found.add(n);
      }
    }
  }
  return found;
}

/**
 * 새로 저장하려는 이미지 URL 들이 아직 아무 행에서도 쓰이지 않는지(= 방금 올린 내 파일인지).
 * 형식 검사(isOwnPublicUrl)는 호출 전에 끝나 있어야 한다. 하나라도 쓰이고 있거나 조회가 실패하면 false.
 */
export async function areFreshUploads(
  bucket: PublicBucket,
  urls: Array<string | null | undefined>
): Promise<boolean> {
  const names = urls
    .map((u) => fileNameFromPublicUrl(u, bucket))
    .filter((n): n is string => !!n);
  if (names.length === 0) return true;
  const used = await findReferencedFiles(bucket, names);
  if (used === null) return false;
  if (used.size > 0) {
    console.warn(`[storage] 이미 다른 행이 쓰는 이미지 URL 을 거부(${bucket}):`, Array.from(used));
    return false;
  }
  return true;
}

/**
 * Storage 파일 정리(service role). 반드시 DB 를 고치거나 지운 "뒤에" 부른다 —
 * 아직 어떤 행이든 같은 파일을 가리키면 지우지 않는다. 실패해도 사용자 흐름은 막지 않는다.
 */
export async function removePublicFiles(
  bucket: PublicBucket,
  urls: Array<string | null | undefined>
): Promise<void> {
  const names = Array.from(
    new Set(
      urls.map((u) => fileNameFromPublicUrl(u, bucket)).filter((n): n is string => !!n)
    )
  );
  if (names.length === 0) return;
  try {
    const used = await findReferencedFiles(bucket, names);
    if (used === null) {
      console.warn(`[storage] 참조 확인 실패 — ${bucket} 파일 ${names.length}개 삭제를 건너뜀`);
      return;
    }
    const removable = names.filter((n) => !used.has(n));
    if (used.size > 0)
      console.warn(`[storage] 다른 행이 쓰는 파일은 지우지 않음(${bucket}):`, Array.from(used));
    if (removable.length === 0) return;
    const { error } = await serverSupabase.storage.from(bucket).remove(removable);
    if (error) console.warn(`[storage] remove(${bucket}) failed:`, error);
  } catch (e) {
    console.warn(`[storage] remove(${bucket}) threw:`, e);
  }
}
