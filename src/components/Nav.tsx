"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cat, Images, Map as MapIcon, ScanSearch, UserRound } from "lucide-react";
import { Wordmark } from "./Wordmark";
import { cx } from "./ui";

const ITEMS = [
  { href: "/", label: "Map", icon: MapIcon, match: (p: string) => p === "/" },
  { href: "/cats", label: "Cats", icon: Cat, match: (p: string) => p.startsWith("/cats") || p.startsWith("/logs") || (p.startsWith("/log") && !p.startsWith("/logs")) },
  { href: "/identify", label: "Identify", icon: ScanSearch, match: (p: string) => p.startsWith("/identify") || p.startsWith("/add") },
  { href: "/photos", label: "Photos", icon: Images, match: (p: string) => p.startsWith("/photos") },
  { href: "/me", label: "Me", icon: UserRound, match: (p: string) => p.startsWith("/me") || p.startsWith("/moderation") || p.startsWith("/report") || p.startsWith("/tasks") || p.startsWith("/guest") },
];

/** Bottom bar on phones and tablets (thumb reach), left rail on wide screens. Five equal destinations; no raised button. */
export function Nav({ neighbourhood }: { neighbourhood: string }) {
  const path = usePathname();
  return (
    <>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden">
        <ul className="mx-auto flex h-16 max-w-xl items-stretch justify-between px-1">
          {ITEMS.map(({ href, label, icon: Icon, match }) => {
            const active = match(path);
            return (
              <li key={href} className="min-w-0 flex-1 basis-0">
                <Link href={href} aria-current={active ? "page" : undefined}
                  className={cx("flex h-full w-full flex-col items-center justify-center gap-0.5 text-[0.8125rem] leading-none", active ? "font-bold text-ink" : "font-medium text-muted")}>
                  <span className={cx("flex h-8 w-14 max-w-full items-center justify-center rounded-full", active && "bg-apricot")}>
                    <Icon className="size-[1.375rem]" strokeWidth={active ? 2.4 : 2} aria-hidden="true" />
                  </span>
                  {/* with very large text the label shortens; all five destinations stay on screen */}
                  <span className="max-w-full truncate px-0.5">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col gap-1 border-r border-hairline px-3 py-6 lg:flex">
        <Link href="/" className="mb-5 px-3">
          <Wordmark />
          <span className="mt-1 block text-sm text-muted [overflow-wrap:anywhere]">{neighbourhood}</span>
        </Link>
        {ITEMS.map(({ href, label, icon: Icon, match }) => {
          const active = match(path);
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined}
              className={cx("flex min-h-12 items-center gap-3 rounded-xl px-3", active ? "bg-apricot font-bold text-ink" : "font-medium text-ink hover:bg-cream-100")}>
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
