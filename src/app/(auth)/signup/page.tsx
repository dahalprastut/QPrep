import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/server/auth";
import { AuthForm } from "@/components/auth-form";
import { Logo } from "@/components/ui";

export const metadata = { title: "Sign up" };

export default async function Page() {
  if (await getUser()) redirect("/app");
  return (
    <main className="flex-1 grid place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <Link href="/" className="flex justify-center mb-6"><Logo size={36} /></Link>
        <div className="card p-6 sm:p-8">
          <h1 className="display text-2xl font-semibold mb-1">Start learning for good</h1>
          <p className="text-muted mb-6">Free, takes 20 seconds. No credit card.</p>
          <AuthForm mode="signup" />
        </div>
      </div>
    </main>
  );
}
