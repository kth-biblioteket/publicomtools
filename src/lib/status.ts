import type { HeartbeatStatus } from "@/lib/heartbeat";
import type { SecurityTotals } from "@/lib/security";

/** Login attempts (heartbeat field security) are summed over this many hours, see src/lib/security.ts */
export const SECURITY_WINDOW_HOURS = 24;
/** Failed SSH logins per day before the computer is flagged. On KTH's network a kiosk sees almost
 * none; a few are typos, dozens are someone guessing passwords. */
export const SSH_FAILED_LIMIT = 20;
/** Failed su attempts per day before the computer is flagged. Nobody should use su on a guest
 * computer, so even a few mean someone tries the admin password. */
export const SU_FAILED_LIMIT = 3;

/**
 * Minutes between a computer's heartbeats: 5, or HEARTBEAT_INTERVAL as the computer reports it
 * (plus up to 30 s random delay). Older computers don't report it and use 5.
 */
export function heartbeatInterval(status: Pick<HeartbeatStatus, "intervalMinutes"> | null | undefined): number {
  return status?.intervalMinutes ?? 5;
}

/** "varje minut", "var 5 minuter" */
export function formatInterval(minutes: number): string {
  return minutes === 1 ? "varje minut" : `var ${minutes} minuter`;
}

/** When the next heartbeat arrives at the latest: "inom en minut", "inom 5 minuter" */
export function formatWithin(minutes: number): string {
  return minutes === 1 ? "inom en minut" : `inom ${minutes} minuter`;
}

/** "Ingen kontakt" after three missed heartbeats. */
const MISSED_HEARTBEATS = 3;
const LOW_DISK_PERCENT = 10;
const LOW_BATTERY_PERCENT = 20;

export type Health = "ok" | "warning" | "offline";

/** A problem in plain Swedish, what to do about it, and the technical detail for IT. */
export type Problem = { text: string; hint: string; detail?: string };

export type Evaluation = { health: Health; problems: Problem[] };

/** Decides the colour shown on the status page, with the reasons in Swedish. */
export function evaluate(lastSeenAt: Date, status: HeartbeatStatus, now = new Date(), security?: SecurityTotals): Evaluation {
  const sinceMs = now.getTime() - lastSeenAt.getTime();
  if (sinceMs > MISSED_HEARTBEATS * heartbeatInterval(status) * 60 * 1000) {
    return {
      health: "offline",
      problems: [
        {
          text: `Ingen kontakt sedan ${formatWhen(lastSeenAt, now)}`,
          hint:
            status.platform === "tizen"
              ? "Kontrollera att skärmen är påslagen, ansluten till nätet och att PubLiPlayer är igång."
              : status.platform === "android"
              ? "Kontrollera att enheten är påslagen, har ström och är ansluten till Wi-Fi."
              : "Kontrollera att datorn är påslagen och att nätverkskabeln sitter i.",
          detail: `senaste heartbeat ${formatTime(lastSeenAt)}`,
        },
      ],
    };
  }

  const problems: Problem[] = [];
  if (status.platform === "tizen" && status.pageLoaded === false)
    problems.push({
      text: "Sidan har inte laddats",
      hint: "Kontrollera nätet och skyltens sidor. Stäng av och slå på skärmen om det inte löser sig.",
      detail: "pageLoaded: false",
    });
  if (status.platform === "android") {
    if (status.kioskLocked === false)
      problems.push({
        text: "Enheten är inte låst i kioskläge",
        hint: "Besökare kan ta sig ut ur appen. Starta appen igen, eller kontrollera att den är device owner.",
        detail: "kioskLocked: false",
      });
    if (status.pageLoaded === false)
      problems.push({
        text: "Startsidan har inte laddats",
        hint: "Kontrollera nätverket och startsidans adress. Starta om enheten om det inte löser sig.",
        detail: "pageLoaded: false",
      });
    if (status.batteryPercent !== undefined && status.batteryPercent < LOW_BATTERY_PERCENT && !status.charging)
      problems.push({
        text: `Batteriet är nästan slut (${status.batteryPercent} %)`,
        hint: "Kontrollera att laddaren sitter i.",
        detail: `${status.batteryPercent} %, laddar inte`,
      });
  }
  if (status.guestService !== undefined && status.guestService !== "active") {
    problems.push({
      text: "Gästprogrammet är inte igång",
      hint: "Vänta några minuter. Starta om datorn om det inte löser sig.",
      detail: `guest.service: ${status.guestService}`,
    });
  }
  if (status.failedUnits.length > 0) {
    problems.push({
      text: status.failedUnits.length === 1 ? "En tjänst på datorn har kraschat" : `${status.failedUnits.length} tjänster på datorn har kraschat`,
      hint: "Starta om datorn. Kontakta IT om det kommer tillbaka.",
      detail: status.failedUnits.join(", "),
    });
  }
  if (status.diskFreePercent !== undefined && status.diskFreePercent < LOW_DISK_PERCENT) {
    problems.push({
      text: `Disken är nästan full (${100 - status.diskFreePercent} %)`,
      hint: "Loggar rensas vid omstart. Kontakta IT om det kommer tillbaka.",
      detail: `${status.diskFreePercent} % ledigt`,
    });
  }
  if (status.rebootRequired) {
    problems.push({
      text: "Behöver startas om efter en systemuppdatering",
      hint: "Starta om datorn när ingen använder den, med Starta om datorn ovan. Annars startar den om av sig själv kl 03.30.",
      detail: "reboot-required",
    });
  }
  // Login attempts over the last day (publicom 2026-12): signs that someone tries to get in
  if (security) {
    const per = `senaste ${SECURITY_WINDOW_HOURS} timmarna`;
    if (security.sshFailed >= SSH_FAILED_LIMIT)
      problems.push({
        text: `${security.sshFailed} misslyckade SSH-inloggningar ${per}`,
        hint: "Någon kan försöka gissa lösenord för att ta sig in i datorn. Kontakta IT, som kan se vilka adresser försöken kommer från (journalctl -u ssh på datorn).",
        detail: `gräns ${SSH_FAILED_LIMIT} per dygn, senaste rapporten ${status.security?.sshFailed ?? 0}`,
      });
    if (security.suFailed >= SU_FAILED_LIMIT)
      problems.push({
        text: `${security.suFailed} misslyckade su-försök ${per}`,
        hint: "Någon har provat administratörslösenordet på datorn, vid tangentbordet eller via SSH. Kontakta IT.",
        detail: `gräns ${SU_FAILED_LIMIT} per dygn, senaste rapporten ${status.security?.suFailed ?? 0}`,
      });
    if (security.untrusted.length)
      problems.push({
        text: security.untrusted.length === 1 ? "SSH-inloggning från en okänd adress" : `SSH-inloggningar från ${security.untrusted.length} okända adresser`,
        hint: "Någon har loggat in med SSH från en adress utanför KTH:s nät. Kontrollera med IT om det var någon av dem; annars ska lösenordet för kontot bytas och IT-säkerhet kontaktas.",
        detail: security.untrusted.join(", "),
      });
  }
  return { health: problems.length > 0 ? "warning" : "ok", problems };
}

/** "3 d 4 h", "2 h 5 min", "12 min", "40 s" */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min`;
  return `${s} s`;
}

export function formatTime(value: Date | string | undefined): string {
  if (!value) return "–";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" });
}

/** "nyss", "för 12 min sedan", "för 3 tim sedan", "för 2 dagar sedan" */
export function formatAgo(date: Date, now = new Date()): string {
  const s = Math.max(0, (now.getTime() - date.getTime()) / 1000);
  if (s < 60) return "nyss";
  if (s < 3600) return `för ${Math.floor(s / 60)} min sedan`;
  if (s < 86400) return `för ${Math.floor(s / 3600)} tim sedan`;
  const d = Math.floor(s / 86400);
  return `för ${d} ${d === 1 ? "dag" : "dagar"} sedan`;
}

const TZ = "Europe/Stockholm";
const WEEKDAYS = ["söndags", "måndags", "tisdags", "onsdags", "torsdags", "fredags", "lördags"];

/** "kl 11.32", "igår kl 11.32", "i fredags kl 11.32", "12 sep kl 11.32" */
export function formatWhen(date: Date, now = new Date()): string {
  const day = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ });
  const time = date.toLocaleTimeString("sv-SE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).replace(":", ".");
  const daysAgo = Math.round((new Date(day(now)).getTime() - new Date(day(date)).getTime()) / 86400000);
  if (daysAgo === 0) return `kl ${time}`;
  if (daysAgo === 1) return `igår kl ${time}`;
  if (daysAgo < 7) {
    const wd = new Date(date.toLocaleString("en-US", { timeZone: TZ })).getDay();
    return `i ${WEEKDAYS[wd]} kl ${time}`;
  }
  return `${date.toLocaleDateString("sv-SE", { timeZone: TZ, day: "numeric", month: "short" })} kl ${time}`;
}

/** "11.35" in Stockholm */
const clockOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" }).replace(":", ".");
};

/**
 * Why a requested reload or reboot hasn't happened yet, as the computer reported it in its latest
 * status (pendingAction); null when it doesn't say (older versions, or it isn't waiting).
 */
export function waitingText(status: Pick<HeartbeatStatus, "pendingAction"> | null | undefined, mode: "reload" | "reboot" | "shutdown"): string | null {
  const p = status?.pendingAction;
  if (!p || p.mode !== mode) return null;
  const since = clockOf(p.since);
  const why =
    p.reason === "logged_in"
      ? "någon är inloggad eller har en bokning igång"
      : p.reason === "interval"
        ? "det gjordes för några minuter sedan, så den väntar en stund"
        : p.reason === "in_use"
          ? `datorn används${p.idleSeconds !== undefined ? ` (senaste aktivitet för ${p.idleSeconds < 90 ? `${p.idleSeconds} s` : `${Math.round(p.idleSeconds / 60)} min`} sedan)` : ""}`
          : "datorn används";
  return `Väntar${since ? ` sedan ${since}` : ""}: ${why}.`;
}
