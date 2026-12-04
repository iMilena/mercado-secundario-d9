import type { ReactNode } from "react";
import { explorerAddress, explorerTx, labelOf } from "../chain";
import { short } from "../format";

export function Card({ title, subtitle, children, right, className = "" }: { title?: string; subtitle?: string; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={`glass p-5 ${className}`}>
      {(title || right) && (
        <header className="mb-4 flex items-start justify-between gap-4">
          <div>
            {title && <h2 className="text-lg font-semibold">{title}</h2>}
            {subtitle && <p className="mt-1 text-sm text-smoke">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

type Tone = "ok" | "bad" | "neutral" | "warn";
const tones: Record<Tone, string> = {
  ok: "border-pass/40 text-pass",
  bad: "border-cherry/70 text-cherry bg-cherry/10",
  warn: "border-amber-400/40 text-amber-300",
  neutral: "border-white/15 text-smoke",
};
export function Chip({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-smoke">{hint}</span>}
    </label>
  );
}

export function Row({ k, v, strong }: { k: ReactNode; v: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 py-2 ${strong ? "border-t border-white/10 pt-3 text-base font-semibold" : "text-sm"}`}>
      <span className={strong ? "" : "text-smoke"}>{k}</span>
      <span className="text-right">{v}</span>
    </div>
  );
}

export function Addr({ a }: { a: string }) {
  const label = labelOf(a);
  const url = explorerAddress(a);
  const body = (
    <span title={a}>
      {label ? <span className="text-white">{label}</span> : null}
      <span className={`mono text-xs text-smoke ${label ? "ml-2" : ""}`}>{short(a)}</span>
    </span>
  );
  return url ? <a href={url} target="_blank" rel="noreferrer" className="hover:underline">{body}</a> : body;
}

export function TxLink({ hash }: { hash: string }) {
  const url = explorerTx(hash);
  return url ? (
    <a className="mono text-xs underline" href={url} target="_blank" rel="noreferrer">{short(hash)} ↗</a>
  ) : (
    <span className="mono text-xs text-smoke" title={hash}>{short(hash)} (rede local)</span>
  );
}

export function BlockedBox({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="rounded-xl border-2 border-cherry bg-cherry/10 p-4">
      <p className="text-base font-semibold text-white">{title}</p>
      {lines.map((l) => (
        <p key={l} className="mt-2 text-sm text-white/80">{l}</p>
      ))}
    </div>
  );
}
