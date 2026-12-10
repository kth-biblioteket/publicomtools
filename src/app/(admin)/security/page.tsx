import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { displayName } from "@/lib/names";
import { securityOverview } from "@/lib/security";
import { SSH_FAILED_LIMIT, SU_FAILED_LIMIT } from "@/lib/status";
import { HEARTBEAT_RETENTION_DAYS } from "@/lib/heartbeat";
import { PageHeader } from "@/components/ui/page-header";
import { FailedFromTable, FailedSuTable } from "@/components/security/failed-tables";
import { ReportText } from "./report-text";

export const dynamic = "force-dynamic";

const CARD = "min-w-0 rounded-xl border border-line bg-white px-4 py-5 shadow-sm sm:px-6";
const PERIODS: [number, string][] = [
  [1, "Senaste dygnet"],
  [7, "Senaste 7 dagarna"],
  [HEARTBEAT_RETENTION_DAYS, `Senaste ${HEARTBEAT_RETENTION_DAYS} dagarna`],
];

/**
 * Login attempts on all Linux computers (heartbeat field security), per address: the same address
 * against several computers is a scan. A text to send to IT, to block addresses or accounts.
 */
export default async function SecurityPage({ searchParams }: PageProps<"/security">) {
  await requireRole("it");
  const { d } = await searchParams;
  const days = PERIODS.find(([n]) => String(n) === d)?.[0] ?? 1;
  const [o, computers] = await Promise.all([
    securityOverview(days),
    db.computer.findMany({ select: { host: true, hostname: true, computerName: true, label: true, lastIp: true, platform: true } }),
  ]);
  const byHost = new Map(computers.map((c) => [c.host, c]));
  const name = (host: string) => {
    const c = byHost.get(host);
    return c ? displayName(c) : host;
  };
  const ip = (host: string) => byHost.get(host)?.lastIp?.replace(/^::ffff:/, "") ?? null;
  const linux = computers.filter((c) => c.platform === "linux").length;
  const period = PERIODS.find(([n]) => n === days)![1].toLowerCase();
  const outside = o.addresses.filter((a) => !a.trusted);
  const scans = o.addresses.filter((a) => a.hosts.length > 1);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Säkerhet"
        lead={`Misslyckade inloggningar på Linux-datorerna, från deras statusrapporter. ${o.reportingHosts} av ${linux} datorer har rapporterat det ${period}; de andra kör äldre kod.`}
        actions={
          <nav aria-label="Period" className="seg">
            {PERIODS.map(([n, l]) => (
              <Link key={n} href={n === 1 ? "/security" : `/security?d=${n}`} aria-current={n === days ? "page" : undefined}>
                {l}
              </Link>
            ))}
          </nav>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Misslyckade SSH", o.sshFailed, false],
          ["Adresser utanför KTH", outside.length, outside.length > 0],
          ["Mot flera datorer", scans.length, scans.length > 0],
          ["Misslyckade su", o.suFailed, o.suFailed > 0],
        ].map(([label, n, bad]) => (
          <div key={String(label)} className={`rounded-xl border px-4 py-3 ${bad ? "border-[#f3c9c4] bg-[#fffafa]" : "border-line bg-white"}`}>
            <div className="text-2xl font-extrabold tabular-nums">{String(n)}</div>
            <div className="text-[13px] text-muted">{String(label)}</div>
          </div>
        ))}
      </div>

      <section className={CARD}>
        <h2 className="text-base font-extrabold">SSH, per adress</h2>
        <p className="mt-1 text-sm text-muted">
          Utanför KTH:s nät först. Samma adress mot flera datorer är en skanning. En dator varnar vid {SSH_FAILED_LIMIT} misslyckade SSH eller {SU_FAILED_LIMIT} su
          på ett dygn. Användarnamn som inte är konton på datorn visas som &quot;annat namn&quot; och sparas aldrig, eftersom det kan vara ett lösenord.
        </p>
        <div className="mt-3">
          {o.addresses.length ? (
            <FailedFromTable rows={o.addresses.map((a) => ({ ...a, hosts: a.hosts.map((h) => ({ ...h, name: name(h.host) })) }))} />
          ) : (
            <p className="text-sm text-muted">Inga misslyckade SSH-inloggningar {period}.</p>
          )}
        </div>
      </section>

      {o.su.length > 0 && (
        <section className={CARD}>
          <h2 className="text-base font-extrabold">su</h2>
          <p className="mt-1 text-sm text-muted">Någon har provat ett annat kontos lösenord på datorn. Terminalen visar om det var via SSH eller ett terminalfönster (pts) eller vid själva datorn (tty).</p>
          <div className="mt-3"><FailedSuTable rows={o.su.map((s) => ({ ...s, name: name(s.host) }))} /></div>
        </section>
      )}

      {o.untrustedLogins.length > 0 && (
        <section className={CARD}>
          <h2 className="text-base font-extrabold">Lyckade SSH-inloggningar utanför KTH:s nät</h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {o.untrustedLogins.map((l) => (
              <li key={`${l.host}${l.login}`}>
                <span className="font-mono text-[12.5px] font-bold text-bad-ink">{l.login}</span> på{" "}
                <Link href={`/computers/${l.host}/tech`} className="text-kth-blue">{name(l.host)}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(o.addresses.length > 0 || o.untrustedLogins.length > 0) && (
        <section className={CARD}>
          <h2 className="text-base font-extrabold">Text till IT</h2>
          <p className="mt-1 mb-3 text-sm text-muted">Välj adresser, kopiera texten och klistra in den i ett ärende till IT. Adresserna utanför KTH:s nät är förvalda.</p>
          <ReportText
            period={period}
            addresses={o.addresses.map((a) => ({
              ...a,
              first: a.first.toISOString(),
              last: a.last.toISOString(),
              hosts: a.hosts.map((h) => ({ name: name(h.host), hostname: byHost.get(h.host)?.hostname ?? h.host, ip: ip(h.host), n: h.n })),
            }))}
            logins={o.untrustedLogins.map((l) => ({ name: name(l.host), hostname: byHost.get(l.host)?.hostname ?? l.host, login: l.login }))}
          />
        </section>
      )}
    </div>
  );
}
