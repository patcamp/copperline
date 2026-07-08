import Link from "next/link";
import { Logo } from "@/components/Logo";

const STRIP = [
  { w: "38%", c: "#177A3E", label: "Current" },
  { w: "26%", c: "#D89B62", label: "1–30" },
  { w: "18%", c: "#B4651F", label: "31–60" },
  { w: "12%", c: "#8C4A12", label: "61–90" },
  { w: "6%", c: "#5C2E08", label: "90+" },
];

export default function Landing() {
  return (
    <main className="min-h-screen bg-canvas">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-3">
          <Link href="/login" className="btn-secondary">Sign in</Link>
          <Link href="/login?mode=signup" className="btn-primary">Start free</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-5xl px-6 pt-16 pb-20">
        <p className="text-xs font-semibold uppercase tracking-widest text-copper-deep">
          For electrical contractors on QuickBooks
        </p>
        <h1 className="font-display text-4xl md:text-5xl font-semibold tracking-tight mt-4 max-w-2xl leading-[1.1]">
          Get paid without the awkward phone calls.
        </h1>
        <p className="mt-5 max-w-xl text-ink-soft leading-relaxed">
          Copperline watches your open invoices in QuickBooks and sends polite, persistent
          follow-ups when they go past due — on a schedule you set once. You wire the panels.
          It chases the money.
        </p>
        <div className="mt-8 flex items-center gap-3">
          <Link href="/login?mode=signup" className="btn-primary">Connect QuickBooks</Link>
          <span className="text-xs text-ink-faint">Read-only access · nothing is written to your books</span>
        </div>

        {/* The signature, doing sales work: your receivables, aging in copper. */}
        <div className="card mt-14 p-6 max-w-3xl">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-semibold">Outstanding by age</p>
            <p className="num font-display font-semibold text-lg">$48,240.00</p>
          </div>
          <div className="mt-3 flex h-4 w-full overflow-hidden rounded-full">
            {STRIP.map((s) => (
              <div key={s.label} style={{ width: s.w, background: s.c }} title={s.label} />
            ))}
          </div>
          <p className="mt-3 text-xs text-ink-faint">
            The longer money sits, the hotter the wire. Copperline exists to keep this strip green.
          </p>
        </div>
      </section>

      <section className="border-t border-line bg-white">
        <div className="mx-auto grid max-w-5xl gap-10 px-6 py-16 md:grid-cols-3">
          <div>
            <h3 className="font-display font-semibold">Connect once</h3>
            <p className="mt-2 text-sm text-ink-soft leading-relaxed">
              Authorize read-only access to QuickBooks Online. Copperline pulls your open
              invoices and stays in sync automatically — webhooks plus a scheduled sweep, so
              a payment never slips past it.
            </p>
          </div>
          <div>
            <h3 className="font-display font-semibold">Set your ladder</h3>
            <p className="mt-2 text-sm text-ink-soft leading-relaxed">
              A friendly nudge at 7 days, a second notice at 14, a final at 30 — the defaults
              work day one, and every word of every template is yours to edit.
            </p>
          </div>
          <div>
            <h3 className="font-display font-semibold">Every send, on the record</h3>
            <p className="mt-2 text-sm text-ink-soft leading-relaxed">
              Each reminder is logged: what went out, to whom, and when. One reminder per
              invoice per rule — guaranteed by the database, not by hope.
            </p>
          </div>
        </div>
      </section>

      <footer className="mx-auto max-w-5xl px-6 py-8 text-xs text-ink-faint">
        © {new Date().getFullYear()} Copperline. Not affiliated with Intuit or QuickBooks.
      </footer>
    </main>
  );
}
