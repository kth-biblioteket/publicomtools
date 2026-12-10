import "server-only";
import { BlockList, isIP } from "node:net";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { SECURITY_WINDOW_HOURS } from "@/lib/status";

// Login attempts on the Linux computers (heartbeat field `security`, publicom 2026-12), summed over
// the last day from the stored reports, so a slow attack spread over many reports also shows.
// The limits are in src/lib/status.ts, which the client code also imports.

/**
 * Where SSH logins are expected from: KTH's network and private/local addresses. Anything else is
 * flagged. SSH_TRUSTED_NETWORKS (comma-separated CIDR) replaces the list.
 */
const DEFAULT_TRUSTED = "130.237.0.0/16,2001:6b0:1::/48,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8,::1/128";

let trusted: BlockList | null = null;
function trustedNetworks(): BlockList {
  if (trusted) return trusted;
  trusted = new BlockList();
  for (const cidr of (process.env.SSH_TRUSTED_NETWORKS || DEFAULT_TRUSTED).split(",")) {
    const [net, bits] = cidr.trim().split("/");
    const type = isIP(net ?? "");
    if (!type || bits === undefined) continue;
    trusted.addSubnet(net, Number(bits), type === 6 ? "ipv6" : "ipv4");
  }
  return trusted;
}

/** "kthb@130.237.1.2" → whether the address is outside the trusted networks (unparsable = untrusted) */
export function isUntrustedLogin(login: string): boolean {
  const address = login.slice(login.lastIndexOf("@") + 1).trim().replace(/^\[|\]$/g, "").replace(/^::ffff:/i, "");
  const type = isIP(address);
  if (!type) return true;
  return !trustedNetworks().check(address, type === 6 ? "ipv6" : "ipv4");
}

export type SecurityTotals = {
  /** Reports that carried the field in the window */
  reports: number;
  sshFailed: number;
  suFailed: number;
  /** Distinct successful SSH logins in the window */
  logins: string[];
  /** The logins from outside the trusted networks */
  untrusted: string[];
};

/** Per host (all hosts, or one), from the reports of the last SECURITY_WINDOW_HOURS. */
export async function securityTotals(host?: string): Promise<Map<string, SecurityTotals>> {
  const since = new Date(Date.now() - SECURITY_WINDOW_HOURS * 60 * 60 * 1000);
  const onlyHost = host ? Prisma.sql`AND "host" = ${host}` : Prisma.empty;
  const [sums, logins] = await Promise.all([
    db.$queryRaw<{ host: string; reports: number; ssh: number; su: number }[]>`
      SELECT "host", count(*)::int AS reports,
             COALESCE(SUM(("status"->'security'->>'sshFailed')::int), 0)::int AS ssh,
             COALESCE(SUM(("status"->'security'->>'suFailed')::int), 0)::int AS su
      FROM "Heartbeat"
      WHERE "receivedAt" > ${since} AND jsonb_typeof("status"->'security') = 'object' ${onlyHost}
      GROUP BY "host"`,
    db.$queryRaw<{ host: string; login: string }[]>`
      SELECT DISTINCT h."host", l AS login
      FROM "Heartbeat" h,
           jsonb_array_elements_text(
             CASE WHEN jsonb_typeof(h."status"->'security'->'sshLogins') = 'array'
                  THEN h."status"->'security'->'sshLogins' ELSE '[]'::jsonb END) l
      WHERE h."receivedAt" > ${since} ${host ? Prisma.sql`AND h."host" = ${host}` : Prisma.empty}`,
  ]);
  const out = new Map<string, SecurityTotals>();
  for (const s of sums) out.set(s.host, { reports: s.reports, sshFailed: s.ssh, suFailed: s.su, logins: [], untrusted: [] });
  for (const { host: h, login } of logins) {
    const t = out.get(h);
    if (!t) continue;
    t.logins.push(login);
    if (isUntrustedLogin(login)) t.untrusted.push(login);
  }
  for (const t of out.values()) {
    t.logins.sort();
    t.untrusted.sort();
  }
  return out;
}
