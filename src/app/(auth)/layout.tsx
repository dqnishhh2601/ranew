import { CatMark } from "@/components/ui";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="outline-none safe-top mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-10 pt-8">
      <div className="mb-6 flex items-center gap-3">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-apricot-200 text-ember-800">
          <CatMark className="size-8" />
        </span>
        <div>
          <p className="font-display text-2xl font-semibold leading-none text-ember-700">Ranew</p>
          <p className="text-sm text-cocoa-700">Neighbours caring for community cats, together.</p>
        </div>
      </div>
      {children}
    </main>
  );
}
