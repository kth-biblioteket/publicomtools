"use client";

import { useMemo, useState } from "react";

export type ReportAddress = {
  addr: string;
  trusted: boolean;
  n: number;
  users: string[];
  first: string;
  last: string;
  hosts: { name: string; hostname: string; ip: string | null; n: number }[];
};
export type ReportLogin = { name: string; hostname: string; login: string };

const when = (iso: string) =>
  new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

const users = (u: string[]) => u.map((x) => (x === "(annat)" ? "andra namn (sparas inte)" : x)).join(", ");

/**
 * A text to send to IT, from the addresses ticked in the list: what to block, when, against which
 * computers. Addresses outside KTH are ticked from the start.
 */
export function ReportText({ addresses, logins, period }: { addresses: ReportAddress[]; logins: ReportLogin[]; period: string }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(addresses.filter((a) => !a.trusted).map((a) => a.addr)));
  const [withLogins, setWithLogins] = useState(logins.length > 0);
  const [copied, setCopied] = useState(false);

  const text = useMemo(() => {
    const chosen = addresses.filter((a) => picked.has(a.addr));
    const lines: string[] = [];
    if (chosen.length) {
      lines.push(`Misslyckade SSH-inloggningar mot KTH Bibliotekets publika datorer (${period}). Vi ber er spärra följande adresser:`, "");
      for (const a of chosen) {
        lines.push(`${a.addr}${a.trusted ? " (inom KTH:s nät)" : ""}: ${a.n} försök mot ${a.hosts.length} ${a.hosts.length === 1 ? "dator" : "datorer"}, ${when(a.first)} – ${when(a.last)}`);
        if (a.users.length) lines.push(`  provade användarnamn: ${users(a.users)}`);
        lines.push(`  datorer: ${a.hosts.map((h) => `${h.hostname}${h.ip ? ` (${h.ip})` : ""}: ${h.n}`).join(", ")}`);
      }
    }
    if (withLogins && logins.length) {
      if (lines.length) lines.push("");
      lines.push("Lyckade SSH-inloggningar från adresser utanför KTH:s nät, som vi inte känner igen:", "");
      for (const l of logins) lines.push(`${l.login} på ${l.hostname}`);
      lines.push("", "Kontot kan behöva spärras eller få nytt lösenord.");
    }
    return lines.join("\n");
  }, [addresses, logins, picked, withLogins, period]);

  function toggle(addr: string) {
    const next = new Set(picked);
    if (next.has(addr)) next.delete(addr);
    else next.add(addr);
    setPicked(next);
    setCopied(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (!addresses.length && !logins.length) return null;
  return (
    <div className="flex flex-col gap-3">
      {addresses.length > 0 && (
        <fieldset>
          <legend className="text-sm font-bold">Adresser att be IT spärra</legend>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
            {addresses.map((a) => (
              <label key={a.addr} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={picked.has(a.addr)} onChange={() => toggle(a.addr)} />
                <span className="font-mono text-[12.5px]">{a.addr}</span>
                <span className="text-muted">{a.n} försök{a.trusted ? ", KTH:s nät" : ""}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {logins.length > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={withLogins} onChange={(e) => { setWithLogins(e.target.checked); setCopied(false); }} />
          Ta med lyckade inloggningar utanför KTH:s nät ({logins.length})
        </label>
      )}
      <label htmlFor="it-text" className="sr-only">Text till IT</label>
      <textarea
        id="it-text"
        readOnly
        value={text || "Välj minst en adress."}
        rows={Math.min(16, Math.max(4, text.split("\n").length + 1))}
        className="w-full rounded-lg border border-field bg-[#f8f9fa] px-3 py-2.5 font-mono text-xs leading-5"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={copy}
          disabled={!text}
          className="h-[38px] rounded-lg bg-kth-blue px-4 text-sm font-semibold text-white disabled:opacity-50"
        >
          Kopiera texten
        </button>
        <span role="status" className="text-sm text-muted">{copied ? "Kopierad. Klistra in i ärendet till IT." : ""}</span>
      </div>
    </div>
  );
}
