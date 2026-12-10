import Link from "next/link";

/** Failed logins in tables, shared by Teknik (one computer) and Säkerhet (all computers). */

const when = (d: Date) =>
  d.toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const TH = "border-b border-line px-3 py-2";
const TD = "px-3 py-2 align-top";

/** "(annat)" is a name that is not an account on the computer: never stored as typed */
function Users({ users }: { users: string[] }) {
  if (!users.length) return <span className="text-faint">–</span>;
  return (
    <span className="font-mono text-[12.5px]">
      {users.map((u, i) => (
        <span key={u}>
          {i > 0 && ", "}
          {u === "(annat)" ? (
            <span className="font-sans text-muted" title="Ett namn som inte är ett konto på datorn. Det sparas inte, eftersom det kan vara ett lösenord som skrivits i fel fält.">
              annat namn
            </span>
          ) : (
            u
          )}
        </span>
      ))}
    </span>
  );
}

export type FromRow = {
  addr: string;
  trusted: boolean;
  n: number;
  users: string[];
  first: Date;
  last: Date;
  hosts?: { host: string; name: string; n: number }[];
};

export function FailedFromTable({ rows }: { rows: FromRow[] }) {
  const fleet = rows.some((r) => r.hosts);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-[11.5px] font-bold uppercase tracking-wide text-muted">
            <th className={TH}>Adress</th>
            <th className={TH}>Försök</th>
            {fleet && <th className={TH}>Datorer</th>}
            <th className={TH}>Provade användarnamn</th>
            <th className={TH}>Första</th>
            <th className={TH}>Senaste</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.addr} className={`border-b border-line-soft last:border-0 ${r.trusted ? "" : "bg-[#fffafa]"}`}>
              <td className={TD}>
                <span className="font-mono text-[12.5px] font-bold">{r.addr}</span>
                <div className={`text-xs ${r.trusted ? "text-muted" : "font-semibold text-bad-ink"}`}>{r.trusted ? "KTH:s nät" : "utanför KTH:s nät"}</div>
              </td>
              <td className={`${TD} font-bold`}>{r.n}</td>
              {fleet && (
                <td className={TD}>
                  {r.hosts!.length > 1 && <div className="text-xs font-semibold text-bad-ink">{r.hosts!.length} datorer</div>}
                  {r.hosts!.map((h) => (
                    <div key={h.host}>
                      <Link href={`/computers/${h.host}/tech`} className="text-kth-blue">{h.name}</Link>
                      <span className="text-muted"> · {h.n}</span>
                    </div>
                  ))}
                </td>
              )}
              <td className={TD}><Users users={r.users} /></td>
              <td className={`${TD} whitespace-nowrap`}>{when(r.first)}</td>
              <td className={`${TD} whitespace-nowrap`}>{when(r.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type SuRow = { host?: string; name?: string; user: string; target: string; tty: string; n: number; last: Date };

export function FailedSuTable({ rows }: { rows: SuRow[] }) {
  const fleet = rows.some((r) => r.host);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-[11.5px] font-bold uppercase tracking-wide text-muted">
            {fleet && <th className={TH}>Dator</th>}
            <th className={TH}>Körde su</th>
            <th className={TH}>Provade kontot</th>
            <th className={TH}>Terminal</th>
            <th className={TH}>Försök</th>
            <th className={TH}>Senaste rapport</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.host ?? ""}${r.user}${r.target}${r.tty}`} className="border-b border-line-soft last:border-0">
              {fleet && (
                <td className={TD}>
                  <Link href={`/computers/${r.host}/tech`} className="text-kth-blue">{r.name ?? r.host}</Link>
                </td>
              )}
              <td className={`${TD} font-mono text-[12.5px]`}>{r.user || "–"}</td>
              <td className={`${TD} font-mono text-[12.5px]`}>{r.target || "–"}</td>
              <td className={`${TD} font-mono text-[12.5px]`}>
                {r.tty || "–"}
                {r.tty && <div className="font-sans text-xs text-muted">{r.tty.includes("pts") ? "fjärr eller terminalfönster" : "vid datorn"}</div>}
              </td>
              <td className={`${TD} font-bold`}>{r.n}</td>
              <td className={`${TD} whitespace-nowrap`}>{when(r.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
