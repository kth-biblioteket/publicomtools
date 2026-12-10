"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { asPlatform, enrolls } from "@/lib/platforms";
import { newEnrollCode } from "@/lib/enroll";

/** The name in the admin list. Admin only; never sent to the computer. Empty = use the computer's own name. */
export async function renameComputerAction(host: string, label: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireRole("redaktor");
  const value = label.trim().slice(0, 80) || null;
  const updated = await db.computer.updateMany({ where: { host }, data: { label: value } });
  if (!updated.count) return { ok: false, error: "Datorn finns inte längre." };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** "Hämta nya inställningar nu": the computer's next heartbeat tells it to fetch its config. */
export async function requestReloadAction(host: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireRole("innehall");
  const updated = await db.computer.updateMany({
    where: { host },
    data: { reloadRequestedAt: new Date(), reloadRequestedBy: user.email },
  });
  if (!updated.count) return { ok: false, error: "Datorn finns inte längre." };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** "Starta om datorn": the computer's next heartbeat tells it to reboot when nobody is using it. */
export async function requestRebootAction(host: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireRole("redaktor");
  const updated = await db.computer.updateMany({
    where: { host },
    data: { rebootRequestedAt: new Date(), rebootRequestedBy: user.email },
  });
  if (!updated.count) return { ok: false, error: "Datorn finns inte längre." };
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * "Stäng av datorn" (IT only, Linux): the next heartbeat tells the computer once to switch off
 * when nobody is using it. It can't be turned on again from here.
 */
export async function requestShutdownAction(host: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireRole("it");
  const c = await db.computer.findUnique({ where: { host }, select: { platform: true } });
  if (!c) return { ok: false, error: "Datorn finns inte längre." };
  if (asPlatform(c.platform) !== "linux") return { ok: false, error: "Bara Linux-datorer kan stängas av härifrån." };
  await db.computer.update({ where: { host }, data: { shutdownRequestedAt: new Date(), shutdownRequestedBy: user.email } });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Takes back "Stäng av datorn" before the computer has got it */
export async function cancelShutdownAction(host: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireRole("it");
  const { count } = await db.computer.updateMany({
    where: { host, shutdownRequestedAt: { not: null } },
    data: { shutdownRequestedAt: null, shutdownRequestedBy: null },
  });
  revalidatePath("/", "layout");
  return count ? { ok: true } : { ok: false, error: "Datorn har redan fått beskedet." };
}

/**
 * Android, Tizen: a new one-time enrollment code (valid a day), shown once. Revokes the device's
 * current token, so the device has to be enrolled again with the code.
 */
export async function newEnrollCodeAction(host: string): Promise<{ ok: true; code: string; expiresAt: string } | { ok: false; error: string }> {
  await requireRole("it");
  const c = await db.computer.findUnique({ where: { host }, select: { platform: true } });
  if (!c) return { ok: false, error: "Enheten finns inte längre." };
  if (!enrolls(asPlatform(c.platform))) return { ok: false, error: "Linux-datorer skrivs inte in med kod." };
  const { code, expiresAt } = await newEnrollCode(host);
  revalidatePath("/", "layout");
  return { ok: true, code, expiresAt: expiresAt.toISOString() };
}

/** Android: "Ta skärmdump". The tablet sends one with its next heartbeat. */
export async function requestScreenshotAction(host: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireRole("innehall");
  const updated = await db.computer.updateMany({
    where: { host, platform: "android" },
    data: { screenshotRequestedAt: new Date(), screenshotRequestedBy: user.email },
  });
  if (!updated.count) return { ok: false, error: "Enheten finns inte längre." };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Android: "Lås upp menyn" after too many wrong PINs. Sent once with the next heartbeat. */
export async function requestPinUnlockAction(host: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireRole("it");
  const updated = await db.computer.updateMany({
    where: { host, platform: "android" },
    data: { pinUnlockRequestedAt: new Date(), pinUnlockRequestedBy: user.email },
  });
  if (!updated.count) return { ok: false, error: "Enheten finns inte längre." };
  revalidatePath("/", "layout");
  return { ok: true };
}
