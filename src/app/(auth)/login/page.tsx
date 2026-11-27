import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/server/auth";
import { AuthForm } from "@/components/auth-form";
import { Logo } from "@/components/ui";

export const metadata = { title: "Log in" };

export default async function Page() {
  if (await getUser()) redirect("/app");
  return (
    <main className="flex-1 grid place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <Link href="/" className="flex justify-center mb-6"><Logo size={36} /></Link>
        <div className="card p-6 sm:p-8">
          <h1 className="display text-2xl font-semibold mb-1">Welcome back</h1>
          <p className="text-muted mb-6">Your garden missed you.</p>
          <AuthForm mode="login" />
        </div>
      </div>
    </main>
  );
}
