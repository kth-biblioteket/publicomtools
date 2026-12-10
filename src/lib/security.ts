import "server-only";
import { BlockList, isIP } from "node:net";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { heartbeatSchema } from "@/lib/heartbeat";
import { SECURITY_WINDOW_HOURS } from "@/lib/status";

// Login attempts on the Linux computers (heartbeat field `security`, publicom 2026-12), summed from
// the stored reports, so a slow attack spread over many reports also shows. The limits are in
// src/lib/status.ts, which the client code also imports.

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

/** Whether an address is inside the trusted networks (unparsable = not trusted) */
export function isTrustedAddress(raw: string): boolean {
  const address = raw.trim().replace(/^\[|\]$/g, "").replace(/^::ffff:/i, "");
  const type = isIP(address);
  return type ? trustedNetworks().check(address, type === 6 ? "ipv6" : "ipv4") : false;
}

/** "kthb@130.237.1.2" → whether the address is outside the trusted networks */
export function isUntrustedLogin(login: string): boolean {
  return !isTrustedAddress(login.slice(login.lastIndexOf("@") + 1));
}

const securitySchema = heartbeatSchema.shape.security;
type Security = NonNullable<ReturnType<typeof securitySchema.parse>>;

/** Failed SSH logins from one address */
export type FailedFrom = {
  addr: string;
  trusted: boolean;
  n: number;
  /** User names tried; "(annat)" = a name that is not an account, never shown as typed */
  users: string[];
  first: Date;
  last: Date;
};

/** Failed su attempts by one user against one account from one terminal */
export type FailedSu = { user: string; target: string; tty: string; n: number; last: Date };

export type SecurityTotals = {
  sshFailed: number;
  suFailed: number;
  /** Distinct successful SSH logins */
  logins: string[];
  /** The logins from outside the trusted networks */
  untrusted: string[];
  /** Per address, most attempts first */
  from: FailedFrom[];
  su: FailedSu[];
};

type Row = { host: string; receivedAt: Date; security: Security };

/** The reports since `since` that carry the field (one host or all) */
async function loadRows(since: Date, host?: string): Promise<Row[]> {
  const rows = await db.$queryRaw<{ host: string; receivedAt: Date; security: unknown }[]>`
    SELECT "host", "receivedAt", "status"->'security' AS security
    FROM "Heartbeat"
    WHERE "receivedAt" > ${since} AND jsonb_typeof("status"->'security') = 'object'
      ${host ? Prisma.sql`AND "host" = ${host}` : Prisma.empty}`;
  return rows.flatMap((r) => {
    const s = securitySchema.safeParse(r.security);
    return s.success && s.data ? [{ host: r.host, receivedAt: r.receivedAt, security: s.data }] : [];
  });
}

function addFrom(map: Map<string, FailedFrom>, e: NonNullable<Security["sshFailedFrom"]>[number], receivedAt: Date) {
  const at = e.last ? new Date(e.last * 1000) : receivedAt;
  const prev = map.get(e.addr);
  if (!prev) {
    map.set(e.addr, { addr: e.addr, trusted: isTrustedAddress(e.addr), n: e.n, users: [...e.users], first: at, last: at });
    return;
  }
  prev.n += e.n;
  for (const u of e.users) if (!prev.users.includes(u)) prev.users.push(u);
  if (at < prev.first) prev.first = at;
  if (at > prev.last) prev.last = at;
}

function aggregate(rows: Row[]): SecurityTotals {
  const from = new Map<string, FailedFrom>();
  const su = new Map<string, FailedSu>();
  const logins = new Set<string>();
  let sshFailed = 0;
  let suFailed = 0;
  for (const { security: s, receivedAt } of rows) {
    sshFailed += s.sshFailed;
    suFailed += s.suFailed;
    for (const l of s.sshLogins) logins.add(l);
    for (const e of s.sshFailedFrom ?? []) addFrom(from, e, receivedAt);
    for (const e of s.suFailedBy ?? []) {
      const key = `${e.user}\n${e.target}\n${e.tty}`;
      const prev = su.get(key);
      if (prev) {
        prev.n += e.n;
        if (receivedAt > prev.last) prev.last = receivedAt;
      } else su.set(key, { ...e, last: receivedAt });
    }
  }
  const sortedLogins = [...logins].sort();
  return {
    sshFailed,
    suFailed,
    logins: sortedLogins,
    untrusted: sortedLogins.filter(isUntrustedLogin),
    from: [...from.values()].sort((a, b) => b.n - a.n || b.last.getTime() - a.last.getTime()),
    su: [...su.values()].sort((a, b) => b.n - a.n),
  };
}

/** Per host (all hosts, or one), from the reports of the last SECURITY_WINDOW_HOURS. */
export async function securityTotals(host?: string): Promise<Map<string, SecurityTotals>> {
  const rows = await loadRows(new Date(Date.now() - SECURITY_WINDOW_HOURS * 60 * 60 * 1000), host);
  const byHost = new Map<string, Row[]>();
  for (const r of rows) byHost.set(r.host, [...(byHost.get(r.host) ?? []), r]);
  return new Map([...byHost].map(([h, rs]) => [h, aggregate(rs)]));
}

/** One address across all computers: the same address against several computers is a scan */
export type FleetAddress = FailedFrom & { hosts: { host: string; n: number }[] };

export type SecurityOverview = {
  since: Date;
  sshFailed: number;
  suFailed: number;
  addresses: FleetAddress[];
  su: (FailedSu & { host: string })[];
  untrustedLogins: { host: string; login: string }[];
  /** Hosts that reported the field at all in the period (the others run older code) */
  reportingHosts: number;
};

/** All computers over the last `days` days (the reports are kept 30). */
export async function securityOverview(days: number): Promise<SecurityOverview> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await loadRows(since);
  const byHost = new Map<string, Row[]>();
  for (const r of rows) byHost.set(r.host, [...(byHost.get(r.host) ?? []), r]);

  const addresses = new Map<string, FleetAddress>();
  const su: SecurityOverview["su"] = [];
  const untrustedLogins: SecurityOverview["untrustedLogins"] = [];
  let sshFailed = 0;
  let suFailed = 0;
  for (const [host, rs] of byHost) {
    const t = aggregate(rs);
    sshFailed += t.sshFailed;
    suFailed += t.suFailed;
    for (const f of t.from) {
      const prev = addresses.get(f.addr);
      if (!prev) {
        addresses.set(f.addr, { ...f, users: [...f.users], hosts: [{ host, n: f.n }] });
        continue;
      }
      prev.n += f.n;
      prev.hosts.push({ host, n: f.n });
      for (const u of f.users) if (!prev.users.includes(u)) prev.users.push(u);
      if (f.first < prev.first) prev.first = f.first;
      if (f.last > prev.last) prev.last = f.last;
    }
    for (const s of t.su) su.push({ ...s, host });
    for (const login of t.untrusted) untrustedLogins.push({ host, login });
  }
  return {
    since,
    sshFailed,
    suFailed,
    addresses: [...addresses.values()]
      .map((a) => ({ ...a, hosts: a.hosts.sort((x, y) => y.n - x.n) }))
      // Outside KTH first, then most attempts
      .sort((a, b) => Number(a.trusted) - Number(b.trusted) || b.n - a.n),
    su: su.sort((a, b) => b.n - a.n),
    untrustedLogins,
    reportingHosts: byHost.size,
  };
}
