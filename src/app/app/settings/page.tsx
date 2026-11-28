import { requireUser } from "@/server/auth";
import { timeTravelEnabled, nowFor } from "@/server/clock";
import { vapidKeys } from "@/server/services/notify";
import { aiStatus } from "@/server/llm/gateway";
import { db } from "@/server/db";
import { SettingsForm } from "@/components/settings-form";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const user = await requireUser();
  const [keys, ai, subs] = await Promise.all([vapidKeys(), aiStatus(user.id), db.pushSubscription.count({ where: { userId: user.id } })]);
  return (
    <SettingsForm
      user={{ name: user.name, email: user.email, timezone: user.timezone, quietStartMin: user.quietStartMin, quietEndMin: user.quietEndMin, maxNotifsPerDay: user.maxNotifsPerDay, pushEnabled: user.pushEnabled, soundsEnabled: user.soundsEnabled }}
      vapidPublicKey={keys.publicKey}
      pushDevices={subs}
      timeTravel={timeTravelEnabled()}
      offsetDays={Math.round((user.timeOffsetMin / 1440) * 10) / 10}
      nowLabel={nowFor(user).toLocaleString("en-US", { timeZone: user.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
      ai={ai}
    />
  );
}
