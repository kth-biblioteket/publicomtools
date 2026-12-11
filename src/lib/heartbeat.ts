import "server-only";
import { z } from "zod";

/**
 * What publicom's /usr/local/bin/heartbeat.sh sends every 5 minutes (HEARTBEAT_INTERVAL changes it).
 * Everything except the identity fields is optional, so older and newer
 * client versions can report to the same server.
 */
export const heartbeatSchema = z.object({
  clientVersion: z.number().int(),
  host: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  hostname: z.string().min(1).max(253),
  profile: z.string().max(64).optional(),
  computerType: z.string().max(64).optional(),
  computerName: z.string().max(200).optional(),
  branch: z.string().max(100).optional(),
  deployedAt: z.string().max(40).optional(),
  deployFilesChanged: z.number().int().optional(),
  uptimeSeconds: z.number().int().nonnegative(),
  os: z.string().max(200).optional(),
  kernel: z.string().max(100).optional(),
  /** Linux: systemctl is-active guest.service. Android sends pageLoaded instead. */
  guestService: z.string().max(40).optional(),
  sessionStartedAt: z.string().max(40).optional(),
  guestRestarts: z.number().int().optional(),
  failedUnits: z.array(z.string().max(200)).max(50).default([]),
  rebootRequired: z.boolean().default(false),
  diskFreePercent: z.number().int().min(0).max(100).optional(),
  /** PUBLICOM_CONFIG_VERSION of the settings the running session started with */
  configVersion: z.string().max(64).optional(),
  /** Minutes between heartbeats (HEARTBEAT_INTERVAL as the computer applies it) */
  intervalMinutes: z.number().int().min(1).max(60).optional(),
  /**
   * A requested "Hämta nya inställningar"/"Starta om" the computer is waiting to carry out, and why
   * (publicom 2026-10, only while it waits): in_use = input in the last 2 minutes, logged_in = a
   * booking or login is going on, interval = it did the same a few minutes ago.
   */
  pendingAction: z
    .object({
      mode: z.enum(["reload", "reboot", "shutdown"]),
      since: z.string().max(40),
      reason: z.string().max(40).optional(),
      idleSeconds: z.number().int().min(0).optional(),
    })
    .optional()
    // An unknown mode from newer code drops only this field, not the whole report
    .catch(undefined),
  /**
   * The last report before the computer switches off or restarts (publicom 2026-12), sent just
   * before systemctl poweroff/reboot. Missing in ordinary reports, so the next report after the
   * start clears it. An unknown value drops only this field.
   */
  stopping: z.enum(["shutdown", "reboot"]).optional().catch(undefined),

  // Android (PubLiKiosk) and Tizen (PubLiPlayer, the same fields except battery, kiosk lock and visits)
  platform: z.enum(["linux", "android", "tizen"]).optional(),
  appVersion: z.string().max(40).optional(),
  model: z.string().max(100).optional(),
  webViewVersion: z.string().max(40).optional(),
  batteryPercent: z.number().int().min(0).max(100).optional(),
  charging: z.boolean().optional(),
  /** The start page has loaded (false = it failed, e.g. no network or a page error) */
  pageLoaded: z.boolean().optional(),
  /** Device owner and locked in kiosk mode */
  kioskLocked: z.boolean().optional(),
  /** The latest event in the settings menu, e.g. "PIN bytt 2026-10-05 21:03" or "upplåst från publicomtools …" */
  menuEvent: z.string().max(120).optional(),
  /**
   * PubLiKiosk 3.29: the latest events on the device, oldest first, "yyyy-MM-dd HH:mm:ss text" in the
   * device's time (start, activity stopped, memory pressure, focus, left kiosk mode, crash …), to find
   * out why a kiosk went away. Shown under Teknik.
   */
  events: z.array(z.string().max(300)).max(50).optional(),
  /**
   * PubLiKiosk 3.32: memory on the device in MB. memTotalMb = RAM, memAvailMb = available now,
   * memLow = the system considers itself low on memory, appPssMb = the app's own process (the
   * WebView renderer is a separate process and not included). Shown under Teknik.
   */
  memTotalMb: z.number().int().min(0).max(1_000_000).optional(),
  memAvailMb: z.number().int().min(0).max(1_000_000).optional(),
  memLow: z.boolean().optional(),
  appPssMb: z.number().int().min(0).max(1_000_000).optional(),

  /**
   * publicom 2026-12 (Linux): login attempts since the previous successful report, read from the
   * journal on the computer. windowSeconds = the period counted (at most a day), sshFailed/suFailed
   * = failed SSH logins and su attempts in it, sshLogins = successful SSH logins as "user@address"
   * (at most 10). A malformed field is dropped instead of rejecting the whole report.
   */
  security: z
    .object({
      windowSeconds: z.number().int().min(1).max(86_400),
      sshFailed: z.number().int().min(0).max(100_000),
      suFailed: z.number().int().min(0).max(100_000),
      sshLogins: z.array(z.string().max(200)).max(10).default([]).catch([]),
      /**
       * publicom be5539a: failed SSH logins per source address, most first (at most 10). users =
       * the user names tried, only real accounts on the computer or common attack names; anything
       * else arrives as "(annat)", because people sometimes type their password as the user name.
       * Never try to recover or show the original. last = the latest attempt (epoch seconds).
       */
      sshFailedFrom: z
        .array(
          z.object({
            addr: z.string().regex(/^[0-9a-fA-F:.]{2,64}$/),
            n: z.number().int().min(0).max(100_000),
            users: z.array(z.string().max(64)).max(5).default([]),
            last: z.number().int().positive().optional(),
          }),
        )
        .max(10)
        .optional()
        .catch(undefined),
      /** publicom be5539a: failed su attempts: who ran su (ruser), the account tried, the terminal */
      suFailedBy: z
        .array(
          z.object({
            user: z.string().max(64),
            target: z.string().max(64),
            tty: z.string().max(64).default(""),
            n: z.number().int().min(0).max(100_000),
          }),
        )
        .max(5)
        .optional()
        .catch(undefined),
    })
    .optional()
    .catch(undefined),

  /**
   * Visits that ended since the last acknowledged heartbeat (epoch seconds). The device keeps them
   * until the answer has visitsAck=true; duplicates are ignored (host + start is unique).
   */
  visits: z
    .array(
      z.object({
        start: z.number().int().positive(),
        end: z.number().int().positive(),
        reason: z.string().max(20).optional(),
        pages: z.number().int().min(0).max(10000).optional(),
        /** Seconds per service (the address and name in APPS) during the visit; kiosks from PubLiKiosk 3.22 / publicom 2026-10 */
        apps: z
          .array(z.object({ url: z.string().min(1).max(500), name: z.string().max(100), s: z.number().int().min(0) }))
          .max(36)
          .optional(),
      }),
    )
    .max(500)
    .optional(),
});

export type HeartbeatStatus = z.infer<typeof heartbeatSchema>;

export const HEARTBEAT_RETENTION_DAYS = 30;
/** Visits and online time per day are kept two years, so a term can be compared with the year before */
export const USAGE_RETENTION_DAYS = 760;
/** A visit longer than this is a stuck tracker, not a visit */
const MAX_VISIT_SECONDS = 12 * 60 * 60;

export type ReportedVisit = NonNullable<HeartbeatStatus["visits"]>[number];

/** The reported visits that make sense: end after start, at most 12 hours, not in the future. */
export function plausibleVisits(visits: ReportedVisit[] | undefined, now: Date): ReportedVisit[] {
  const nowSeconds = Math.floor(now.getTime() / 1000) + 300; // device clocks may be a little ahead
  return (visits ?? [])
    .filter((v) => v.end >= v.start && v.end - v.start <= MAX_VISIT_SECONDS && v.end <= nowSeconds)
    .map((v) => ({ ...v, apps: visitApps(v) }));
}

/**
 * The services of a visit, one per address (summed), never more time in all than the visit (+5 s
 * for rounding on the device): a larger sum is scaled down, so the statistics never show more
 * time in the services than in the visits.
 */
export function visitApps(v: ReportedVisit): { url: string; name: string; s: number }[] {
  const byUrl = new Map<string, { url: string; name: string; s: number }>();
  for (const a of v.apps ?? []) {
    const url = a.url.trim();
    if (!url) continue;
    const prev = byUrl.get(url);
    byUrl.set(url, { url, name: a.name.trim() || prev?.name || url, s: (prev?.s ?? 0) + a.s });
  }
  const list = [...byUrl.values()].filter((a) => a.s > 0);
  const total = list.reduce((n, a) => n + a.s, 0);
  const max = v.end - v.start + 5;
  return total > max ? list.map((a) => ({ ...a, s: Math.floor((a.s * max) / total) })) : list;
}
