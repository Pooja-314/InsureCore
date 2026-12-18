"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Field, Input } from "@/components/ui";
import { useAuth } from "@/lib/auth";

const schema = z.object({ email: z.string().email("Enter a valid email"), password: z.string().min(1, "Password is required") });
const DEMO = [["Policyholder", "asha.policyholder"], ["Agent", "vikram.agent"], ["Underwriter", "arjun.underwriter"], ["Claims officer", "kavya.claims"], ["Finance officer", "sara.finance"], ["Administrator", "admin"]];

export default function LoginPage() {
  const { login, user } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  useEffect(() => { if (user) router.replace("/dashboard"); }, [user, router]);
  const onSubmit = handleSubmit(async (v) => { setError(null); try { await login(v.email, v.password); router.replace("/dashboard"); } catch (e) { setError((e as Error).message); } });

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-gradient-to-br from-brand-700 via-brand-600 to-indigo-500 p-12 text-white lg:flex">
        <div className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="size-7" aria-hidden />InsureCore</div>
        <div><h1 className="text-4xl font-semibold leading-tight">Policies, underwriting and claims — one auditable platform.</h1>
          <p className="mt-4 max-w-md text-brand-100">Quote with versioned rating rules, issue policies, and move claims from first notice to settlement with idempotent, fully audited workflows.</p></div>
        <p className="text-xs text-brand-100">All customers, policies and payments in this environment are synthetic. Payments run in a sandbox.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Use one of the demo accounts below.</p>
          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" autoComplete="username" {...register("email")} /></Field>
            <Field label="Password" htmlFor="password" error={errors.password?.message}><Input id="password" type="password" autoComplete="current-password" {...register("password")} /></Field>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
            <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
          </form>
          <div className="mt-8 rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-700">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Demo accounts (development only) · password <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">InsureCore@2026</code></p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO.map(([r, e]) => <button key={e} type="button" onClick={() => { setValue("email", `${e}@demo.insurecore.test`); setValue("password", "InsureCore@2026"); }}
                className="rounded-lg bg-slate-100 px-2 py-1.5 text-left text-xs hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700">{r}</button>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
