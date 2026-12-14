import type { RunningEvent } from "./event";

export interface MarathonEvent {
  date: string;
  eventName: string;
  location: string;
  courses: string;
  organizer: string;
  giveaways: string;
  registrationFee: string;
  eventHomepage: string;
  mapLink: string;
}

/** "5/17 (토)" → { month: 5, day: 17 } */
export function parseMarathonMonthDay(date: string): { month: number; day: number } {
  const [m, d] = date.split(" ")[0].split("/").map((n) => parseInt(n, 10));
  return { month: m, day: d };
}

/**
 * 대회 날짜. date 에 연도가 없어서 데이터의 시즌 연도(RUNNING_EVENTS_YEAR)를 받아 붙인다.
 * "올해"를 붙이면 지난 시즌 대회가 앞으로 열릴 대회처럼 보인다(2026-12 UI 심사 M-EVENTS-01).
 */
export function marathonEventDate(marathon: MarathonEvent, year: number): Date {
  const { month, day } = parseMarathonMonthDay(marathon.date);
  return new Date(year, month - 1, day);
}

// events.ts의 RunningEvent 타입과 호환되도록 변환하는 함수
export function convertToRunningEvent(marathon: MarathonEvent, year: number): RunningEvent {
  const { month, day } = parseMarathonMonthDay(marathon.date);
  const formattedDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  
  // 지역 정보에서 도시 추출 (쉼표 앞 부분)
  const city = marathon.location.split(',')[0].trim();
  
  return {
    title: marathon.eventName,
    startDate: formattedDate,
    endDate: formattedDate,
    location: marathon.location.split(',')[1]?.trim() || marathon.location,
    city: city,
    link: marathon.eventHomepage || null,
  };
}