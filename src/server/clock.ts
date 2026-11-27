import { localDate, localMinutes } from "@/lib/dates";

type U = { timezone: string; timeOffsetMin: number };
export const timeTravelEnabled = () => (process.env.ENABLE_TIME_TRAVEL ?? (process.env.NODE_ENV === "production" ? "false" : "true")) === "true";
/** "Now" for a user. Includes the dev time-machine offset so spaced repetition can be tried without waiting days. */
export const nowFor = (u: U) => new Date(Date.now() + (timeTravelEnabled() ? u.timeOffsetMin : 0) * 60000);
export const todayFor = (u: U) => localDate(nowFor(u), u.timezone);
export const minutesFor = (u: U) => localMinutes(nowFor(u), u.timezone);
