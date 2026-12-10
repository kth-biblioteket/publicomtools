"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Health } from "@/lib/status";
import type { ConfigState } from "@/lib/computers";
import { HealthBadge } from "@/components/health-badge";
import { Chip } from "@/components/ui/chip";
import { PauseIcon, PlayIcon, SearchIcon } from "@/components/ui/icons";
import { enrolls, PLATFORMS, PLATFORM_LABEL, PLATFORM_SHORT, type Platform } from "@/lib/platforms";

export type ComputerRow = {
  host: string;
  platform: Platform;
  name: string;
  /** The computer's own name, when the admin list shows another one */
  panelName: string | null;
  profile: string | null;
  health: Health;
  seen: string;
  /** Last report (ms), null if the device never reported */
  seenAt: number | null;
  problems: string[];
  configState: ConfigState;
};

type Filter = "all" | "action" | "offline" | "warning" | "pending";

/** Sorting: null = the server's order (needs action first, then host name) */
type SortKey = "name" | "type" | "status" | "profile" | "seen" | "todo";
type Sort = { key: SortKey; dir: "asc" | "desc" } | null;

const SORT_LABEL: Record<SortKey, string> = {
  name: "Enhet", type: "Typ", status: "Status", profile: "Profil", seen: "Senast kontakt", todo: "Att göra",
};
const SORT_STORE = "publiadmin.computers.sort";
const SEVERITY: Record<Health, number> = { offline: 0, warning: 1, ok: 2 };
const collator = new Intl.Collator("sv", { numeric: true, sensitivity: "base" });

/** Ascending order per column; empty values (no profile, never seen) always last */
function compare(key: SortKey, a: ComputerRow, b: ComputerRow): number {
  const text = (x: string | null, y: string | null) => (x && y ? collator.compare(x, y) : x ? -1 : y ? 1 : 0);
  switch (key) {
    case "name": return collator.compare(a.name, b.name);
    case "type": return collator.compare(TYPE[a.platform], TYPE[b.platform]);
    case "status": return SEVERITY[a.health] - SEVERITY[b.health];
    case "profile": return text(a.profile, b.profile);
    // Ascending = most recent contact first
    case "seen": return a.seenAt != null && b.seenAt != null ? b.seenAt - a.seenAt : a.seenAt != null ? -1 : b.seenAt != null ? 1 : 0;
    // Ascending = most to do first
    case "todo": return (b.problems.length + (b.configState === "current" ? 0 : 1)) - (a.problems.length + (a.configState === "current" ? 0 : 1));
  }
}

function sortRows(rows: ComputerRow[], sort: Sort): ComputerRow[] {
  if (!sort) return rows;
  const empty = (r: ComputerRow) => (sort.key === "profile" ? !r.profile : sort.key === "seen" ? r.seenAt == null : false);
  return rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => {
      // Empty values stay last in both directions
      if (empty(x.r) !== empty(y.r)) return empty(x.r) ? 1 : -1;
      const c = compare(sort.key, x.r, y.r);
      return (sort.dir === "asc" ? c : -c) || x.i - y.i; // ties keep the server's order
    })
    .map((x) => x.r);
}

function SortHeader({ k, sort, onSort, className = "" }: { k: SortKey; sort: Sort; onSort: (k: SortKey) => void; className?: string }) {
  const active = sort?.key === k;
  return (
    <th
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`border-b border-line px-2 py-1.5 ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1.5 uppercase tracking-wide hover:bg-[#f0f3f7] ${active ? "text-kth-blue" : ""}`}
      >
        {SORT_LABEL[k]}
        <span aria-hidden="true" className={`text-[10px] ${active ? "" : "opacity-30"}`}>
          {active ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

const REFRESH_MS = 30_000;

/** The Typ column */
const TYPE: Record<Platform, string> = { linux: "Dator (Linux)", android: "Android-enhet", tizen: "Tizen-skärm" };

function ConfigChip({ state, platform }: { state: ConfigState; platform: Platform }) {
  if (state === "pending") return <Chip tone="draft" title="Inställningar har ändrats efter att datorn senast startade">Väntar på omstart</Chip>;
  if (state === "new" && enrolls(platform))
    return <Chip tone="draft" title="Tillagd i admin, men enheten är inte inskriven och har inte hämtat sina inställningar än">Väntar på inskrivning</Chip>;
  if (state === "new") return <Chip tone="draft" title="Tillagd i admin, men datorn har inte installerats och hämtat sina inställningar än">Väntar på installation</Chip>;
  if (state === "legacy") return <Chip title="Datorn hämtar fortfarande sina inställningar från de gamla configfilerna på GitHub">Gamla configfiler</Chip>;
  return null;
}

function Todo({ problems }: { problems: string[] }) {
  if (!problems.length) return <span className="text-faint">–</span>;
  return (
    <span>
      {problems[0]}
      {problems.length > 1 && <span className="text-muted"> +{problems.length - 1} till</span>}
    </span>
  );
}

export function ComputerList({ rows, renderedAt }: { rows: ComputerRow[]; renderedAt: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [profile, setProfile] = useState("");
  const [platform, setPlatform] = useState<Platform | "">("");
  const [paused, setPaused] = useState(false);
  const [sort, setSort] = useState<Sort>(null);

  // The chosen sorting is remembered in this browser
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SORT_STORE) ?? "null") as Sort;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration
      if (saved && saved.key in SORT_LABEL && (saved.dir === "asc" || saved.dir === "desc")) setSort(saved);
    } catch {}
  }, []);

  function changeSort(next: Sort) {
    setSort(next);
    try {
      if (next) localStorage.setItem(SORT_STORE, JSON.stringify(next));
      else localStorage.removeItem(SORT_STORE);
    } catch {}
  }

  // Click: ascending → descending → back to the default order
  function onSort(key: SortKey) {
    if (sort?.key !== key) changeSort({ key, dir: "asc" });
    else if (sort.dir === "asc") changeSort({ key, dir: "desc" });
    else changeSort(null);
  }

  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(id);
  }, [router, paused]);

  const counts = {
    all: rows.length,
    action: rows.filter((r) => r.health !== "ok").length,
    offline: rows.filter((r) => r.health === "offline").length,
    warning: rows.filter((r) => r.health === "warning").length,
    pending: rows.filter((r) => r.configState === "pending").length,
  };
  const profiles = useMemo(() => [...new Set(rows.map((r) => r.profile).filter((p): p is string => !!p))].sort(), [rows]);
  const platforms = PLATFORMS.filter((p) => rows.some((r) => r.platform === p));

  const needle = q.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (filter === "all" ||
        (filter === "action" && r.health !== "ok") ||
        (filter === "pending" && r.configState === "pending") ||
        r.health === filter) &&
      (!profile || r.profile === profile) &&
      (!platform || r.platform === platform) &&
      (!needle || `${r.name} ${r.panelName ?? ""} ${r.host} ${r.profile ?? ""}`.toLowerCase().includes(needle))
  );
  const shown = sortRows(filtered, sort);

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "Alla" },
    { id: "offline", label: "Ingen kontakt" },
    { id: "warning", label: "Behöver tittas på" },
    ...(counts.pending ? [{ id: "pending" as const, label: "Väntar på omstart" }] : []),
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <SearchIcon className="absolute left-3 top-[11px] text-muted" />
          <label htmlFor="q" className="sr-only">Sök dator</label>
          <input
            id="q"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Sök namn eller värdnamn"
            className="h-[38px] w-full rounded-lg border border-field bg-white pl-9 pr-3 text-sm"
          />
        </div>

        {/* Segmented filter on desktop, "Behöver åtgärd" shortcut on phones */}
        <div className="seg hidden md:inline-flex" role="group" aria-label="Filtrera på status">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label} <span className="text-xs font-bold opacity-75">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2 md:hidden">
          {(["all", "action"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`h-9 rounded-full border px-3.5 text-sm font-semibold ${
                filter === id ? "border-kth-blue bg-kth-blue text-white" : "border-[#d7dbe0] bg-white text-[#3d444d]"
              }`}
            >
              {id === "all" ? "Alla" : "Behöver åtgärd"} {counts[id]}
            </button>
          ))}
        </div>

        {/* Phones have no column headers: sorting as a menu */}
        <label htmlFor="sort" className="sr-only">Sortera</label>
        <select
          id="sort"
          value={sort ? `${sort.key}:${sort.dir}` : ""}
          onChange={(e) => {
            const [key, dir] = e.target.value.split(":") as [SortKey, "asc" | "desc"];
            changeSort(e.target.value ? { key, dir } : null);
          }}
          className="h-[38px] rounded-lg border border-field bg-white px-2.5 text-sm md:hidden"
        >
          <option value="">Behöver åtgärd först</option>
          <option value="name:asc">Namn A–Ö</option>
          <option value="name:desc">Namn Ö–A</option>
          <option value="seen:asc">Senast kontakt, nyast först</option>
          <option value="seen:desc">Senast kontakt, äldst först</option>
          <option value="profile:asc">Profil A–Ö</option>
          <option value="type:asc">Typ</option>
        </select>

        {platforms.length > 1 && (
          <>
            <label htmlFor="platform" className="sr-only">Typ</label>
            <select
              id="platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Platform | "")}
              className="h-[38px] rounded-lg border border-field bg-white px-2.5 text-sm"
            >
              <option value="">Alla typer</option>
              {platforms.map((p) => (
                <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>
              ))}
            </select>
          </>
        )}

        {profiles.length > 1 && (
          <>
            <label htmlFor="profile" className="sr-only">Profil</label>
            <select
              id="profile"
              value={profile}
              onChange={(e) => setProfile(e.target.value)}
              className="h-[38px] rounded-lg border border-field bg-white px-2.5 text-sm"
            >
              <option value="">Alla profiler</option>
              {profiles.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </>
        )}

        <div className="flex items-center gap-2 text-[13px] text-muted lg:ml-auto">
          <span className={`size-[7px] rounded-full ${paused ? "bg-faint" : "bg-[#2e8540]"}`} aria-hidden="true" />
          {paused ? "Uppdateringen är pausad" : `Uppdateras var 30:e sekund · senast ${renderedAt}`}
          <button
            type="button"
            onClick={() => setPaused(!paused)}
            className="inline-flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 font-semibold text-[#3d444d] hover:bg-white"
          >
            {paused ? <PlayIcon /> : <PauseIcon />}
            {paused ? "Fortsätt" : "Pausa"}
          </button>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-6 text-sm">
          {rows.length === 0 ? (
            "Inga datorer än. En dator visas här efter sin första statusrapport."
          ) : (
            <>
              Inga datorer matchar.{" "}
              <button type="button" className="font-semibold text-kth-blue underline" onClick={() => { setQ(""); setFilter("all"); setProfile(""); }}>
                Visa alla
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {/* Desktop: table */}
          <div className="hidden overflow-hidden rounded-xl border border-line bg-white shadow-sm md:block">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs font-extrabold text-kth-navy">
                  <SortHeader k="name" sort={sort} onSort={onSort} className="w-[26%]" />
                  <SortHeader k="type" sort={sort} onSort={onSort} />
                  <SortHeader k="status" sort={sort} onSort={onSort} className="w-[14%]" />
                  <SortHeader k="profile" sort={sort} onSort={onSort} className="w-[14%]" />
                  <SortHeader k="seen" sort={sort} onSort={onSort} className="w-[14%]" />
                  <SortHeader k="todo" sort={sort} onSort={onSort} />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.host} className={`border-b border-line-soft last:border-0 ${r.health === "offline" ? "bg-[#fffafa]" : ""}`}>
                    <td className="px-4 py-3">
                      <Link href={`/computers/${r.host}`} className="font-bold text-kth-navy hover:text-kth-blue hover:underline">
                        {r.name}
                      </Link>
                      <div className="mt-0.5 font-mono text-[12.5px] text-muted">
                        {r.host}
                        {r.panelName && <span className="font-sans"> · i panelen: {r.panelName}</span>}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">{TYPE[r.platform]}</td>
                    <td className="px-4 py-3"><HealthBadge health={r.health} /></td>
                    <td className="px-4 py-3">{r.profile ?? "–"}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{r.seen}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {r.problems.length > 0 && <Todo problems={r.problems} />}
                        <ConfigChip state={r.configState} platform={r.platform} />
                        {!r.problems.length && r.configState === "current" && <span className="text-faint">–</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phones: cards */}
          <div className="flex flex-col gap-2.5 md:hidden">
            {shown.map((r) => (
              <Link
                key={r.host}
                href={`/computers/${r.host}`}
                className="flex flex-col gap-1.5 rounded-xl border border-line bg-white px-4 py-3.5 text-ink"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-base font-bold">
                    {r.name}
                    {r.platform !== "linux" && <span className="ml-2 align-middle"><Chip>{PLATFORM_SHORT[r.platform]}</Chip></span>}
                  </span>
                  <HealthBadge health={r.health} />
                </span>
                <span className="font-mono text-[12.5px] text-muted">
                  {r.host}
                  {r.profile ? ` · ${r.profile}` : ""} · {r.seen}
                </span>
                {r.problems.length > 0 && <span className="text-sm"><Todo problems={r.problems} /></span>}
                {r.configState !== "current" && <span><ConfigChip state={r.configState} platform={r.platform} /></span>}
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}
