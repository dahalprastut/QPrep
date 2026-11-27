import { requireUser } from "@/server/auth";
import { todayFor } from "@/server/clock";
import { isMock } from "@/server/llm/gateway";
import { Wizard } from "@/components/wizard";

export const metadata = { title: "New quest" };

export default async function NewTopic() {
  const user = await requireUser();
  return <Wizard today={todayFor(user)} aiConnected={!isMock()} />;
}
