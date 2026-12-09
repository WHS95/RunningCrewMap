// src/lib/server/storageUrl.ts
// 브라우저가 Storage 에 올린 뒤 서버 액션으로 넘기는 이미지 URL 검증.
//
// 서버 액션은 공개 엔드포인트라 아무 문자열이나 들어올 수 있다. DB 에는 우리 프로젝트의
// 공개 버킷 URL 만 저장하고(외부 이미지·스크립트 URL 차단), 삭제할 때도 그 버킷의 파일명만 지운다.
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

/** Storage 파일 정리(service role). 실패해도 사용자 흐름은 막지 않는다. */
export async function removePublicFiles(
  bucket: PublicBucket,
  urls: Array<string | null | undefined>
): Promise<void> {
  const names = urls
    .map((u) => fileNameFromPublicUrl(u, bucket))
    .filter((n): n is string => !!n);
  if (names.length === 0) return;
  try {
    const { error } = await serverSupabase.storage.from(bucket).remove(names);
    if (error) console.warn(`[storage] remove(${bucket}) failed:`, error);
  } catch (e) {
    console.warn(`[storage] remove(${bucket}) threw:`, e);
  }
}
