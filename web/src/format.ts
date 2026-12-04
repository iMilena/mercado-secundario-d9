export const brl = (cents: bigint) =>
  (Number(cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const short = (addr: string) => `${addr.slice(0, 6)}…${addr.slice(-4)}`;

export const pct = (bps: number | bigint) => `${(Number(bps) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}%`;

export const dateTime = (unix: bigint | number) =>
  Number(unix) === 0 ? "—" : new Date(Number(unix) * 1000).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** "faltam 2h 05min" / "há 3min" em relação ao relógio da blockchain */
export function relative(target: bigint | number, now: bigint | number): string {
  const diff = Number(target) - Number(now);
  const abs = Math.abs(diff);
  const d = Math.floor(abs / 86400);
  const h = Math.floor((abs % 86400) / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const txt = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${String(m).padStart(2, "0")}min` : m > 0 ? `${m}min` : `${abs}s`;
  return diff >= 0 ? `em ${txt}` : `há ${txt}`;
}

export const JURISDICTIONS: Record<number, string> = { 1: "J1", 2: "J2", 9: "J9" };
export const STATUS = ["Não cadastrada", "Pendente", "Aprovada", "Revogada"] as const;
export const OFFER_STATUS = ["Aberta", "Liquidada", "Cancelada", "Expirada"] as const;
