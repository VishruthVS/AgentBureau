import Link from "next/link";

const links = [
  { href: "/", label: "AgentBureau" },
  { href: "/ledger", label: "Ledger" },
  { href: "/tachi", label: "Tachi Guard" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/80 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-400/15 text-sm font-bold text-emerald-300">
            AM
          </span>
          <span className="text-sm font-semibold tracking-wide text-slate-100">
            AgentBureau
            <span className="ml-2 rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
              testnet
            </span>
          </span>
        </Link>
        <nav className="flex flex-wrap gap-1 text-xs">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md px-2.5 py-1.5 text-slate-400 transition hover:bg-white/5 hover:text-slate-100"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
