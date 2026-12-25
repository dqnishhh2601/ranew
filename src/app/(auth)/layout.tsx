import { Wordmark } from "@/components/Wordmark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="on-petrol safe-top mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-10 pt-6 outline-none">
      <Wordmark className="mb-5" />
      {children}
    </main>
  );
}
