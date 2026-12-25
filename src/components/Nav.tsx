"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookHeart, Camera, MapPin, UserRound, UsersRound } from "lucide-react";
import { Wordmark } from "./Wordmark";
import { cx } from "./ui";

type Item = { href: string; label: string; icon: typeof MapPin; match: (p: string) => boolean };
const under = (p: string, ...roots: string[]) => roots.some((r) => p === r || p.startsWith(r + "/"));

// Five destinations. Older addresses (/cats, /identify, /photos, /tasks, /me/fieldbook…) still open and light up the
// tab they now live under.
const MAP: Item = { href: "/", label: "Map", icon: MapPin, match: (p) => p === "/" || under(p, "/report", "/log", "/logs") };
const COLLECTION: Item = { href: "/collection", label: "Collection", icon: BookHeart, match: (p) => under(p, "/collection", "/cats", "/me/fieldbook") };
const SCAN: Item = { href: "/scan", label: "Scan", icon: Camera, match: (p) => under(p, "/scan", "/identify", "/add") };
const COMMUNITY: Item = { href: "/community", label: "Community", icon: UsersRound, match: (p) => under(p, "/community", "/photos", "/tasks", "/reports") };
const PROFILE: Item = { href: "/me", label: "Profile", icon: UserRound, match: (p) => (under(p, "/me") && !under(p, "/me/fieldbook")) || under(p, "/moderation", "/guest") };
const ITEMS = [MAP, COLLECTION, SCAN, COMMUNITY, PROFILE];

/** Bottom bar on phones and tablets, a slim rail on wide screens. Scan is the one raised, coloured control. */
export function Nav({ neighbourhood }: { neighbourhood: string }) {
  const path = usePathname();
  return (
    <>
      <nav aria-label="Main" className="on-petrol fixed inset-x-0 bottom-0 z-30 border-t border-petrol-700 bg-petrol-950 pb-[env(safe-area-inset-bottom)] lg:hidden">
        <ul className="mx-auto flex h-[4.5rem] max-w-xl items-stretch justify-between px-1">
          {ITEMS.map((item) => {
            const { href, label, icon: Icon } = item;
            const active = item.match(path);
            if (item === SCAN) {
              return (
                <li key={href} className="min-w-0 flex-1 basis-0">
                  <Link href={href} aria-current={active ? "page" : undefined} data-testid="nav-scan"
                    className="group flex h-full w-full flex-col items-center justify-end gap-0.5 pb-2 text-[0.8125rem] font-bold leading-none text-ivory">
                    <span className={cx("-mt-5 flex size-[3.75rem] items-center justify-center rounded-full bg-tangerine text-white shadow-[0_0_0_4px_var(--color-petrol-950),0_6px_14px_rgb(0_0_0/0.45)] ring-2 ring-tangerine-bright ring-offset-0 transition-transform group-active:scale-95", active && "ring-ivory")}>
                      <Icon className="size-7" strokeWidth={2.2} aria-hidden="true" />
                    </span>
                    <span className={cx("max-w-full truncate px-0.5", active && "text-tangerine-bright")}>{label}</span>
                  </Link>
                </li>
              );
            }
            return (
              <li key={href} className="min-w-0 flex-1 basis-0">
                <Link href={href} aria-current={active ? "page" : undefined}
                  className={cx("relative flex h-full w-full flex-col items-center justify-center gap-1 text-[0.8125rem] leading-none max-[350px]:text-[0.75rem] max-[350px]:tracking-tight", active ? "font-bold text-tangerine-bright" : "font-medium text-ivory")}>
                  <Icon className="size-6" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                  {/* with very large text the label shortens; all five destinations stay on screen */}
                  <span className="max-w-full truncate">{label}</span>
                  {active ? <span aria-hidden="true" className="absolute bottom-1 h-0.5 w-8 rounded-full bg-tangerine-bright" /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <nav aria-label="Main" className="on-petrol sticky top-0 z-30 hidden h-dvh w-[6.5rem] shrink-0 flex-col items-center gap-1 border-r border-petrol-700 bg-petrol-950 px-2 py-5 lg:flex">
        <Link href="/" className="mb-3 flex size-12 flex-col items-center justify-center rounded-2xl hover:bg-petrol-800" aria-label={`Ranew, ${neighbourhood}`}>
          <Wordmark compact />
        </Link>
        {ITEMS.map((item) => {
          const { href, label, icon: Icon } = item;
          const active = item.match(path);
          const scan = item === SCAN;
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined} data-testid={scan ? "nav-scan" : undefined}
              className={cx("flex w-full flex-col items-center gap-1 rounded-2xl px-1 py-2.5 text-[0.8125rem] leading-none",
                scan ? "my-1 font-bold text-ivory" : active ? "bg-petrol-800 font-bold text-tangerine-bright" : "font-medium text-ivory hover:bg-petrol-800")}>
              {scan
                ? <span className={cx("flex size-14 items-center justify-center rounded-full bg-tangerine text-white ring-2 ring-tangerine-bright", active && "ring-ivory")}><Icon className="size-7" strokeWidth={2.2} aria-hidden="true" /></span>
                : <Icon className="size-6" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />}
              <span className="max-w-full truncate">{label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
