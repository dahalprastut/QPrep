import { requireUser } from "@/server/auth";
import { aiStatus } from "@/server/llm/gateway";
import { WelcomeAi } from "@/components/welcome-ai";

export const metadata = { title: "Welcome" };

export default async function Welcome() {
  const user = await requireUser();
  return <WelcomeAi name={user.name} status={await aiStatus(user.id)} />;
}
