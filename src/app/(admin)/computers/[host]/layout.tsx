import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { atLeast } from "@/lib/roles";
import { getComputerView } from "@/lib/computers";
import { formatWithin, heartbeatInterval, waitingText } from "@/lib/status";
import { HealthBadge } from "@/components/health-badge";
import { Chip } from "@/components/ui/chip";
import { Tabs } from "@/components/ui/tabs";
import { PageHeader } from "@/components/ui/page-header";
import { RenameComputer } from "./rename-computer";
import { ReloadButton } from "./reload-button";
import { RebootButton } from "./reboot-button";
import { ShutdownButton } from "./shutdown-button";

/** "11.35" */
function clock(d: Date) {
  return d.toLocaleTimeString("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" }).replace(":", ".");
}

export default async function ComputerLayout({ params, children }: LayoutProps<"/computers/[host]">) {
  const { role } = await requireAdmin();
  const { host } = await params;
  const c = await getComputerView(host);
  if (!c) notFound();

  const base = `/computers/${host}`;
  const shuttingDown = !!(c.shutdownRequestedAt || c.shutdownSentAt || c.stopping);
  // Switched off: from the admin (and no longer reporting), or as the computer said in its last report
  const fromAdmin = !!c.shutdownSentAt && c.evaluation.health === "offline";
  const off = fromAdmin || c.stopping === "shutdown";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        back={{ href: "/", label: "Enheter" }}
        heading={<RenameComputer host={c.host} name={c.name} label={c.label} panelName={c.computerName} canRename={atLeast(role, "redaktor")} />}
        tabs={
          <Tabs
            band
            label="Dator"
            tabs={[
              { href: base, label: "Översikt" },
              { href: `${base}/settings`, label: "Inställningar" },
              { href: `${base}/usage`, label: "Användning" },
              { href: `${base}/history`, label: "Historik" },
              { href: `${base}/tech`, label: "Teknik" },
            ]}
          />
        }
      >
        <div className="flex flex-wrap items-center gap-3 text-sm text-[#3d4450]">
          <span className="font-mono text-[13px]">{c.host}</span>
          {c.label && c.computerName && c.computerName !== c.label && <span>I panelen: {c.computerName}</span>}
          <HealthBadge health={c.evaluation.health} />
          <span>
            Profil:{" "}
            {c.profile ? (
              <Link href={`/config/profiles/${c.profile}`} className="font-semibold text-kth-blue">{c.profileLabel}</Link>
            ) : (
              "ingen"
            )}
          </span>
          {c.configState === "pending" && (
            <>
              <Chip tone="draft">Väntar på omstart</Chip>
              {!c.stopping && <ReloadButton
                host={c.host}
                requestedAt={c.reloadRequestedAt ? clock(c.reloadRequestedAt) : null}
                within={formatWithin(heartbeatInterval(c.status))}
                waiting={waitingText(c.status, "reload")}
              />}
            </>
          )}
          {/* Datorer med gamla configfiler, eller som inte är installerade, kör inte koden som kan starta om.
              En Tizen-skärm kan inte startas om utifrån (det kräver Samsungs partnercertifikat). */}
          {atLeast(role, "redaktor") && (c.configState === "current" || c.configState === "pending") && !c.reloadRequestedAt && c.platform !== "tizen" && !shuttingDown && (
            <RebootButton
              host={c.host}
              name={c.name}
              requestedAt={c.rebootRequestedAt ? clock(c.rebootRequestedAt) : null}
              within={formatWithin(heartbeatInterval(c.status))}
              waiting={waitingText(c.status, "reboot")}
            />
          )}
          {off ? (
            <Chip>{fromAdmin ? "Avstängd från PubLiAdmin" : "Avstängd"}</Chip>
          ) : (
            c.stopping === "reboot" && c.evaluation.health !== "offline" && <Chip tone="draft">Startar om</Chip>
          )}
          {/* "Stäng av datorn": bara IT, bara Linux-datorer som kör koden från admin */}
          {atLeast(role, "it") && c.platform === "linux" && (c.configState === "current" || c.configState === "pending" || shuttingDown) &&
            !off && c.stopping !== "reboot" && (
              <ShutdownButton
                host={c.host}
                name={c.name}
                requestedAt={c.shutdownRequestedAt ? clock(c.shutdownRequestedAt) : null}
                sentAt={c.shutdownSentAt ? clock(c.shutdownSentAt) : null}
                within={formatWithin(heartbeatInterval(c.status))}
                waiting={waitingText(c.status, "shutdown")}
                sign={c.status?.computerType === "signage"}
              />
            )}
          {c.configState === "legacy" && <Chip>Gamla configfiler</Chip>}
          {c.configState === "new" && <Chip tone="draft">{c.platform !== "linux" ? "Väntar på inskrivning" : "Väntar på installation"}</Chip>}
        </div>
      </PageHeader>
      {children}
    </div>
  );
}
