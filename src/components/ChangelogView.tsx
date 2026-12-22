import { CHANGELOG_ENTRIES } from '../constants/changelogData';
import { APP_REVISION, APP_VERSION } from '../constants/version';

export function ChangelogView() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Changelog · Geotechnical Installation Tool v{APP_VERSION}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Simplified summary of features added, improvements made, and bugs fixed up to Revision {APP_REVISION}.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {CHANGELOG_ENTRIES.map((entry) => (
          <section
            key={entry.revision}
            className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2.5">
              <h2 className="text-base font-bold text-slate-900">
                Revision {entry.revision} (v{entry.version}) — {entry.title}
              </h2>
              <span className="text-xs sm:text-sm font-mono tabular-nums text-slate-500">
                {entry.date}
              </span>
            </div>

            {entry.added && entry.added.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs sm:text-sm font-semibold text-emerald-800">Added</div>
                <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                  {entry.added.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {entry.changed && entry.changed.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs sm:text-sm font-semibold text-sky-800">Changed</div>
                <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                  {entry.changed.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {entry.fixed && entry.fixed.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs sm:text-sm font-semibold text-amber-800">Fixed</div>
                <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                  {entry.fixed.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
