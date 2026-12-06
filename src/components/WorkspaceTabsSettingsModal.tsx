import { Eye, EyeOff, RotateCcw, Settings2, X } from 'lucide-react';
import { AppSection } from '../types/extensometer';
import { WORKSPACE_TABS } from '../constants/workspaceTabs';

interface WorkspaceTabsSettingsModalProps {
  isOpen: boolean;
  hiddenSections: Set<AppSection>;
  onToggleSection: (section: AppSection) => void;
  onShowAllSections: () => void;
  onClose: () => void;
}

export function WorkspaceTabsSettingsModal({
  isOpen,
  hiddenSections,
  onToggleSection,
  onShowAllSections,
  onClose,
}: WorkspaceTabsSettingsModalProps) {
  if (!isOpen) return null;

  const visibleCount = WORKSPACE_TABS.length - hiddenSections.size;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-tabs-settings-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Settings2 className="w-5 h-5 text-sky-700 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="workspace-tabs-settings-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                Workspace Tree Tabs
              </h2>
              <p className="text-xs text-slate-500">
                Hide modules you do not need ({visibleCount} of {WORKSPACE_TABS.length}{' '}
                shown)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace tab settings"
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5">
          <p className="text-xs text-slate-600 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 leading-relaxed">
            Turn off tabs to simplify the left-hand menu for your current site work.
            Hiding a tab never deletes any saved borehole, levelling, or report data.
          </p>

          <div className="space-y-2">
            {WORKSPACE_TABS.map((tab) => {
              const isVisible = !hiddenSections.has(tab.id);
              const isLastVisible = isVisible && visibleCount <= 1;

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="switch"
                  aria-checked={isVisible}
                  disabled={isLastVisible}
                  onClick={() => onToggleSection(tab.id)}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors ${
                    isVisible
                      ? 'border-sky-200 bg-sky-50/50 hover:bg-sky-50'
                      : 'border-slate-200 bg-white opacity-70 hover:opacity-100 hover:bg-slate-50'
                  } disabled:cursor-not-allowed`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isVisible ? (
                      <Eye
                        className="w-4 h-4 mt-0.5 text-sky-700 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <EyeOff
                        className="w-4 h-4 mt-0.5 text-slate-400 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        {tab.label}
                      </div>
                      <div className="text-xs text-slate-500 truncate sm:whitespace-normal">
                        {tab.description}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      isVisible ? 'bg-sky-600 justify-end' : 'bg-slate-300 justify-start'
                    }`}
                  >
                    <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 shrink-0">
          <button
            type="button"
            disabled={hiddenSections.size === 0}
            onClick={onShowAllSections}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Show All Tabs</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
