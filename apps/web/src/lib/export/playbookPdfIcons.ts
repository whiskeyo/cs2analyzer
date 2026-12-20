import { NADE_WEAPON } from "@/lib/match/roundEvents";
import type { GrenadeKind } from "@/lib/replay/replayTypes";
import { publicUrl } from "@/lib/shared/publicUrl";
import { parsePlaybookPdfSvg, type PlaybookPdfSvgIcon } from "./playbookPdfSvg";

export interface PlaybookPdfIcons {
  c4: PlaybookPdfSvgIcon | null;
  nades: Partial<Record<GrenadeKind, PlaybookPdfSvgIcon>>;
}

async function readSvgText(file: string): Promise<string | null> {
  const publicPath = publicUrl(`weapons/${file}`);
  try {
    const res = await fetch(publicPath);
    if (res.ok) return await res.text();
  } catch {
    // Vitest / node has no origin; fall through to the repo file.
  }
  try {
    const { readFile } = await import("node:fs/promises");
    const { fileURLToPath } = await import("node:url");
    const url = new URL(`../../../public/weapons/${file}`, import.meta.url);
    return await readFile(fileURLToPath(url), "utf8");
  } catch {
    return null;
  }
}

async function loadIcon(file: string): Promise<PlaybookPdfSvgIcon | null> {
  const svg = await readSvgText(file);
  return svg ? parsePlaybookPdfSvg(svg) : null;
}

export async function loadPlaybookPdfIcons(): Promise<PlaybookPdfIcons> {
  const nades: PlaybookPdfIcons["nades"] = {};
  await Promise.all(
    (Object.keys(NADE_WEAPON) as GrenadeKind[]).map(async (kind) => {
      const icon = await loadIcon(`${NADE_WEAPON[kind]}.svg`);
      if (icon) nades[kind] = icon;
    }),
  );
  return { c4: await loadIcon("c4.svg"), nades };
}
