import { useEffect, useRef, useState } from "react";
import { useMatchPdfExport } from "@/lib/export/useMatchPdfExport";
import { useMessages } from "@/lib/i18n/messages";
import { downloadBlob } from "@/lib/shared/download";
import { publicUrl } from "@/lib/shared/publicUrl";
import { computeStats, exportStatsCsv, matchEndTick } from "@/lib/stats/stats";
import { useApp } from "@/lib/state/appState";
import { isAggregatedView } from "@/lib/parse/seriesMode";
import { prettyMap } from "@/lib/weapons/weapons";
import type { Replay } from "@/lib/replay/replayTypes";
import { useNavigate } from "react-router";
import { ROUTES, usePathname } from "@/lib/app/devNavigate";
import {
  isContactPath,
  isFaqPath,
  isLayoutsPath,
  isPlaybookPath,
  isRatingPath,
} from "@/lib/app/routes";
import { isAnalyzerSessionVisible, isTutorialPlaybookPath } from "@/lib/tutorial/query";
import { AccountMenu } from "@/components/cloud/AccountMenu";
import { AddDemoControl } from "./AddDemoControl";
import { SettingsMenu } from "./SettingsMenu";
import { SiteNav } from "./SiteNav";

function downloadCsv(replay: Replay, fileName: string) {
  const csv = exportStatsCsv(replay, computeStats(replay, matchEndTick(replay)));
  const base = fileName.replace(/\.dem$/i, "") || "demo";
  downloadBlob(`${base}-stats.csv`, "text/csv", csv);
}

function ExportMenu({
  replay,
  fileName,
  aggregated,
}: {
  replay: Replay;
  fileName: string;
  aggregated: boolean;
}) {
  const messages = useMessages();
  const header = messages.header;
  const matchPdf = useMatchPdfExport();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="export-menu" ref={rootRef}>
      <button
        type="button"
        className="ghost"
        data-tutorial="pdf"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {matchPdf.busy ? header.exporting : header.export}
      </button>
      {open ? (
        <div className="export-menu-pop" role="menu">
          <button
            type="button"
            className="ghost"
            role="menuitem"
            disabled={aggregated}
            title={aggregated ? header.exportCsvAggregated : undefined}
            onClick={() => {
              downloadCsv(replay, fileName);
              setOpen(false);
            }}
          >
            {header.exportCsv}
          </button>
          <button
            type="button"
            className="ghost"
            role="menuitem"
            disabled={!matchPdf.canExport || matchPdf.busy || aggregated}
            title={aggregated ? header.exportPdfAggregated : (matchPdf.error ?? undefined)}
            onClick={() => {
              setOpen(false);
              void matchPdf.exportPdf();
            }}
          >
            {matchPdf.busy ? header.exporting : header.exportPdf}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Shared top bar: brand, nav, match chrome, and the settings gear. */
export function Header() {
  const { session, habits } = useApp();
  const pathname = usePathname();
  const replay =
    session.replay != null && isAnalyzerSessionVisible(pathname, session.demo?.id)
      ? session.replay
      : null;
  const aggregated = replay != null && isAggregatedView(session.series, habits);

  const navigate = useNavigate();
  const onLayouts = import.meta.env.DEV && isLayoutsPath(pathname);
  const onFaq = isFaqPath(pathname);
  const onRating = isRatingPath(pathname);
  const onContact = isContactPath(pathname);
  const onPlaybook = isPlaybookPath(pathname) || isTutorialPlaybookPath(pathname);
  const showMatchChrome =
    replay != null && !onFaq && !onRating && !onContact && !onLayouts && !onPlaybook;

  return (
    <header className="top">
      <div className="brand-row">
        <button
          type="button"
          className="brand"
          onClick={() => {
            session.close();
            navigate(ROUTES.home);
          }}
          aria-label="Home"
        >
          <img
            className="brand-mark"
            src={publicUrl("favicon.svg")}
            width={28}
            height={28}
            alt=""
          />
          <h1>CS2 Analyzer</h1>
        </button>
        <SiteNav />
        <span className="pre-release" tabIndex={0}>
          [pre-release testing]
          <span className="pre-release-tip" role="tooltip">
            Changes may not be backward compatible. Notes saved in this browser might stop working
            after newer versions.
          </span>
        </span>
        {onLayouts ? (
          <span className="dev-badge" title="Development-only tool; not shipped in production">
            [dev]
          </span>
        ) : null}
      </div>
      <div className="top-center">
        {onLayouts ? (
          <span className="file-meta">Callout Layout Editor</span>
        ) : replay && showMatchChrome ? (
          <span className="file-meta">
            {prettyMap(replay.header.map_name)}
            {session.fileName ? ` · ${session.fileName}` : ""} · {replay.kills.length} kills ·{" "}
            {replay.grenades.length} nades
          </span>
        ) : null}
      </div>
      <div className="top-actions">
        {replay && showMatchChrome ? <AddDemoControl /> : null}
        {replay && showMatchChrome ? (
          <button type="button" className="ghost" onClick={session.close}>
            New demo
          </button>
        ) : null}
        {replay && showMatchChrome ? (
          <ExportMenu replay={replay} fileName={session.fileName} aggregated={aggregated} />
        ) : null}
        {replay && showMatchChrome ? (
          <span className="top-actions-divider" aria-hidden="true" />
        ) : null}
        <AccountMenu />
        <SettingsMenu />
      </div>
    </header>
  );
}
