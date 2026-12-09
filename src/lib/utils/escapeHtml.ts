// src/lib/utils/escapeHtml.ts
// 문자열로 HTML 을 만들 때(네이버 지도 마커 content 등) 사용자 입력을 넣기 전에 반드시 거친다.
//
// React JSX 는 자동으로 이스케이프하지만, 지도 SDK 처럼 HTML 문자열을 받는 곳은 그렇지 않다.
// 크루·매장 이름은 누구나 등록 양식으로 넣을 수 있는 값이라 그대로 넣으면 저장형 XSS 가 된다
// (2026-12-09 검토 1번). 텍스트 노드와 따옴표로 감싼 속성값 양쪽에 안전하다.
//
// ⚠️ onerror 같은 이벤트 핸들러 속성 안에는 이스케이프해도 데이터를 넣으면 안 된다 —
//    속성값은 엔티티가 풀린 뒤 JS 로 해석되므로 &#39; 가 다시 ' 가 된다.

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#96;",
};

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"'`]/g, (ch) => HTML_ESCAPES[ch]);
}

/**
 * img src 등 URL 속성에 넣을 값. http(s) 와 같은 출처 상대 경로만 통과시키고
 * 나머지(javascript:, data: 등)는 빈 문자열로 바꾼 뒤 이스케이프한다.
 */
export function escapeUrlAttr(value: unknown): string {
  if (typeof value !== "string") return "";
  const v = value.trim();
  if (!/^(https?:\/\/|\/(?!\/))/i.test(v)) return "";
  return escapeHtml(v);
}

/** 이름 첫 글자(서로게이트 쌍 포함)를 이스케이프해서 돌려준다. */
export function escapedInitial(name: unknown): string {
  const first = Array.from(typeof name === "string" ? name.trim() : "")[0] ?? "";
  return escapeHtml(first);
}
