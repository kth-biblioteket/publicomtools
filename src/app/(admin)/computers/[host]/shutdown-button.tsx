"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelShutdownAction, requestShutdownAction } from "./actions";

/**
 * "Stäng av datorn" (IT only). The computer gets it once with its next status report and switches
 * off when nobody is using it (a sign at once). It can't be turned on again from here.
 */
export function ShutdownButton({
  host,
  name,
  requestedAt,
  sentAt,
  within,
  waiting,
  sign,
}: {
  host: string;
  name: string;
  /** Asked for, not yet handed to the computer */
  requestedAt: string | null;
  /** Handed to the computer */
  sentAt: string | null;
  within: string;
  waiting?: string | null;
  sign: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (sentAt)
    return (
      <span className="text-[13px] text-muted">
        Avstängning skickad kl {sentAt}. {waiting ?? (sign ? "Skylten stängs av direkt." : "Datorn stängs av när ingen använder den.")}
      </span>
    );
  if (requestedAt)
    return (
      <span className="flex items-center gap-2 text-[13px] text-muted">
        Avstängning begärd kl {requestedAt}, datorn får beskedet {within}.
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await cancelShutdownAction(host);
              if (!res.ok) setError(res.error);
              router.refresh();
            })
          }
          className="font-semibold text-kth-blue underline disabled:opacity-60"
        >
          Ångra
        </button>
        {error && <span role="alert" className="font-semibold text-bad-ink">{error}</span>}
      </span>
    );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setUnderstood(false);
          setOpen(true);
        }}
        className="h-[26px] rounded-md border border-[#e3b4ad] bg-white px-2.5 text-[12.5px] font-semibold text-bad-ink hover:border-bad-ink"
      >
        Stäng av datorn…
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-[rgba(20,24,32,.45)] px-4 pt-[15vh]"
          onKeyDown={(e) => e.key === "Escape" && !pending && setOpen(false)}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="shutdown-h" className="flex w-full max-w-[520px] flex-col gap-3.5 rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="shutdown-h" className="text-xl font-extrabold">Stäng av {name}?</h2>
            <p className="rounded-lg bg-bad-bg px-3.5 py-3 text-sm font-semibold leading-relaxed text-bad-ink">
              Datorn kan inte startas igen härifrån. Någon måste slå på den med strömknappen, eller med Wake-on-LAN om det är påslaget i
              datorns BIOS och nätverkskort.
            </p>
            <p className="text-sm leading-relaxed text-muted">
              Datorn får beskedet med nästa statusrapport, {within}.{" "}
              {sign
                ? "En skylt stängs av direkt."
                : "Den stängs av när ingen använder den: ingen inloggad och ingen aktivitet på 2 minuter, senast efter 8 timmar."}{" "}
              Tills den har fått beskedet kan du ångra.
            </p>
            <label className="flex items-start gap-2.5 text-sm">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-0.5" />
              Jag förstår att datorn måste startas på plats.
            </label>
            {error && <p role="alert" className="text-sm font-semibold text-bad-ink">{error}</p>}
            <div className="flex justify-end gap-2.5">
              <button type="button" disabled={pending} onClick={() => setOpen(false)} className="h-9 rounded-lg border border-[#d7dbe0] bg-white px-3.5 text-[13.5px] font-semibold">
                Avbryt
              </button>
              <button
                type="button"
                disabled={pending || !understood}
                onClick={() =>
                  start(async () => {
                    const res = await requestShutdownAction(host);
                    if (!res.ok) return setError(res.error);
                    setOpen(false);
                    router.refresh();
                  })
                }
                className="h-9 rounded-lg bg-bad-ink px-3.5 text-[13.5px] font-semibold text-white disabled:opacity-50"
              >
                {pending ? "Begär…" : "Stäng av datorn"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
