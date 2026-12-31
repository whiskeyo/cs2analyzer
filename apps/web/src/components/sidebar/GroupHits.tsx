import { formatGroupHitPercent, type GroupHits as GroupHitsData } from "@/lib/match/groupHits";
import { useMessages } from "@/lib/i18n/messages";

/** Share of sampled time spent in each layout filter group. */
export function GroupHits({
  hits,
  hint,
}: {
  hits: GroupHitsData | null | undefined;
  hint: string;
}) {
  const copy = useMessages().groupHits;
  if (!hits || hits.roundCount === 0 || hits.entries.length === 0) return null;
  return (
    <>
      <p className="tab-hint">{hint}</p>
      <ul className="series-group-list" aria-label={copy.list}>
        {hits.entries.map((entry) => {
          const percent = formatGroupHitPercent(entry.samples, hits.sampleCount);
          return (
            <li key={entry.id} className="series-group-row">
              <span className="series-group-label" title={`${entry.label} ${percent}`}>
                {entry.label}
              </span>
              <span className="series-group-track" aria-hidden="true">
                <span className="series-group-fill" style={{ width: `${entry.share * 100}%` }} />
              </span>
              <span className="series-group-count">{percent}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
