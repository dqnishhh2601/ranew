"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Camera, Cat, Home, Plus, UserRound } from "lucide-react";
import { cx } from "./ui";

const ITEMS = [
  { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
  { href: "/cats", label: "Cats", icon: Cat, match: (p: string) => p.startsWith("/cats") || p.startsWith("/logs") },
  { href: "/add", label: "Add", icon: Plus, match: (p: string) => p.startsWith("/add") || p.startsWith("/identify") || p.startsWith("/log") && !p.startsWith("/logs") },
  { href: "/photos", label: "Photos", icon: Camera, match: (p: string) => p.startsWith("/photos") },
  { href: "/me", label: "Me", icon: UserRound, match: (p: string) => p.startsWith("/me") || p.startsWith("/moderation") || p.startsWith("/report") },
];

/** Bottom bar on phones and tablets (thumb reach), left rail on wide screens. */
export function Nav({ neighbourhood }: { neighbourhood: string }) {
  const path = usePathname();
  return (
    <>
      <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-cream-200 bg-cream-50/95 backdrop-blur lg:hidden">
        <ul className="mx-auto flex max-w-xl items-end justify-between px-2 pt-1.5">
          {ITEMS.map(({ href, label, icon: Icon, match }) => {
            const active = match(path);
            const add = href === "/add";
            return (
              <li key={href} className="flex-1">
                <Link href={href} aria-current={active ? "page" : undefined}
                  className={cx("mx-auto flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-semibold",
                    active ? "text-ember-700" : "text-cocoa-700")}>
                  <span className={cx("flex items-center justify-center rounded-full",
                    add ? "-mt-5 size-12 bg-ember-600 text-white shadow-card ring-4 ring-cream-50" : cx("h-7 w-12", active && "bg-apricot-100"))}>
                    <Icon className={add ? "size-6" : "size-5"} aria-hidden="true" />
                  </span>
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-1 border-r border-cream-200 px-3 py-6 lg:flex">
        <Link href="/" className="mb-5 px-3">
          <span className="font-display text-2xl font-semibold text-ember-700">Ranew</span>
          <span className="block text-sm text-cocoa-500 [overflow-wrap:anywhere]">{neighbourhood}</span>
        </Link>
        {ITEMS.map(({ href, label, icon: Icon, match }) => {
          const active = match(path);
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined}
              className={cx("flex min-h-12 items-center gap-3 rounded-2xl px-3 font-semibold", active ? "bg-apricot-100 text-ember-800" : "text-cocoa-700 hover:bg-cream-100")}>
              <Icon className="size-5" aria-hidden="true" />
              {label === "Add" ? "Add or identify" : label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
