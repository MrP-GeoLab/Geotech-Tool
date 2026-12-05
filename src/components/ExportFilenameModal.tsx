import { FormEvent, useEffect, useRef, useState } from 'react';
import { FileDown, X } from 'lucide-react';
import {
  normalizeExportFilename,
  registerExportFilenamePrompt,
  splitFilenameParts,
} from '../utils/fileExport';

interface PendingPrompt {
  defaultFilename: string;
  extension: string;
  resolve: (value: string | null) => void;
}

export function ExportFilenameModal() {
  const [pending, setPending] = useState<PendingPrompt | null>(null);
  const [stemDraft, setStemDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<
    Array<{
      suggested: string;
      resolve: (value: string | null) => void;
    }>
  >([]);
  const activeRef = useRef<PendingPrompt | null>(null);

  useEffect(() => {
    const openNext = () => {
      if (activeRef.current || queueRef.current.length === 0) return;
      const next = queueRef.current.shift()!;
      const { stem, extension } = splitFilenameParts(next.suggested);
      const item: PendingPrompt = {
        defaultFilename: next.suggested,
        extension,
        resolve: next.resolve,
      };
      activeRef.current = item;
      setStemDraft(stem);
      setPending(item);
    };

    registerExportFilenamePrompt((suggestedFilename) => {
      return new Promise<string | null>((resolve) => {
        queueRef.current.push({ suggested: suggestedFilename, resolve });
        openNext();
      });
    });

    return () => {
      registerExportFilenamePrompt(null);
      if (activeRef.current) {
        activeRef.current.resolve(null);
        activeRef.current = null;
      }
      while (queueRef.current.length > 0) {
        const queued = queueRef.current.shift()!;
        queued.resolve(null);
      }
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(id);
  }, [pending]);

  const finishPrompt = (result: string | null) => {
    const current = activeRef.current;
    activeRef.current = null;
    setPending(null);
    if (current) {
      current.resolve(result);
    }
    if (queueRef.current.length > 0) {
      const next = queueRef.current.shift()!;
      const { stem, extension } = splitFilenameParts(next.suggested);
      const item: PendingPrompt = {
        defaultFilename: next.suggested,
        extension,
        resolve: next.resolve,
      };
      activeRef.current = item;
      setStemDraft(stem);
      setPending(item);
    }
  };

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishPrompt(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending]);

  if (!pending) return null;

  const finalPreview = normalizeExportFilename(
    stemDraft,
    pending.defaultFilename
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    finishPrompt(finalPreview);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4"
      onClick={() => finishPrompt(null)}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-filename-title"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <FileDown className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <h2
              id="export-filename-title"
              className="text-sm font-bold text-slate-900"
            >
              Name Export File
            </h2>
          </div>
          <button
            type="button"
            onClick={() => finishPrompt(null)}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            aria-label="Cancel export"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label
              htmlFor="export-filename-input"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              File Name
            </label>
            <div className="flex items-stretch">
              <input
                ref={inputRef}
                id="export-filename-input"
                type="text"
                value={stemDraft}
                onChange={(e) => setStemDraft(e.target.value)}
                placeholder="Enter file name"
                className={`min-h-[44px] flex-1 min-w-0 border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none ${
                  pending.extension ? 'rounded-l-lg border-r-0' : 'rounded-lg'
                }`}
              />
              {pending.extension && (
                <span className="inline-flex items-center rounded-r-lg border border-slate-300 bg-slate-100 px-3 text-xs font-mono font-semibold text-slate-700">
                  {pending.extension}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 font-mono truncate">
              Will save as: <span className="text-slate-700">{finalPreview}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={() => finishPrompt(null)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <FileDown className="w-4 h-4" aria-hidden="true" />
            <span>Save / Export</span>
          </button>
        </div>
      </form>
    </div>
  );
}
