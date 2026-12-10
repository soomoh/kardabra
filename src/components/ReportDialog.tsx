import { useEffect, useRef, useState } from 'react';
import type { PdfPage } from '../parser';
import {
  REPORT_EMAIL,
  buildReport,
  emailUrl,
  issueUrl,
  type ReportEntry,
} from '../import/feedback';
import { pdfjsVersion } from '../import/browserPdf';

type LayoutCopy = typeof import('../anonymize/files').layoutCopy;

interface ReportDialogProps {
  entries: ReportEntry[];
  /** Files whose text was read, so an anonymized layout copy can be made
   * (none on the card page: the PDF isn't kept after import). */
  layouts: { fileName: string; pages: PdfPage[] }[];
  onClose: () => void;
}

function download(fileName: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Revoked later, as for backups: some browsers start the download after
  // click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * "Report this problem", in a modal. Step 1: what the report holds (viewable)
 * and how to send it. Step 2, when there's read text: an anonymized copy of
 * each file's layout, downloaded to check and then attach by hand — the app
 * has no network, so nothing is attached or sent for the user.
 */
function ReportDialog({ entries, layouts, onClose }: ReportDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [via, setVia] = useState<'github' | 'email'>('github');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(layouts.slice(0, 1).map((l) => l.fileName)),
  );
  // The anonymizer and pdf.js's version, loaded once step 2 opens, so the
  // final click can make the copies at once (a click that awaits first
  // loses the browser's permission to open a tab).
  const [maker, setMaker] = useState<{
    layoutCopy: LayoutCopy;
    version: string;
  }>();
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (step !== 2 || maker !== undefined) return;
    let cancelled = false;
    Promise.all([import('../anonymize/files'), pdfjsVersion()]).then(
      ([files, version]) =>
        !cancelled && setMaker({ layoutCopy: files.layoutCopy, version }),
      () => !cancelled && setLoadFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [step, maker]);

  const report = buildReport(entries);
  const canEmail = REPORT_EMAIL !== '';
  const target = via === 'email' && canEmail ? 'email' : 'github';
  const href =
    target === 'email' ? emailUrl(REPORT_EMAIL, report) : issueUrl(report);
  const openLabel = target === 'email' ? 'Open email' : 'Open GitHub';

  /** Make and download each chosen copy; false when one couldn't be made
   * (the link then stays put, so nothing opens without its copy). */
  function downloadCopies(): boolean {
    if (maker === undefined) return true;
    try {
      const copies = layouts
        .filter((layout) => chosen.has(layout.fileName))
        .map((layout) => maker.layoutCopy(layout.pages, maker.version));
      for (const copy of copies) download(copy.fileName, copy.text);
      return true;
    } catch {
      setLoadFailed(true);
      return false;
    }
  }

  const openLink = (before?: () => boolean) => (
    <a
      className="button-link primary"
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        if (before !== undefined && !before()) {
          event.preventDefault();
          return;
        }
        onClose();
      }}
    >
      {openLabel}
    </a>
  );

  return (
    <dialog
      ref={dialog}
      className="report-dialog"
      aria-labelledby="report-title"
      // Escape: the parent unmounts it. Not onClose: the unmount's own
      // close() (and StrictMode's rehearsal of it) would fire that too.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {step === 1 ? (
        <>
          <h2 id="report-title">Report this problem</h2>
          <p>
            The report lists the file names and what went wrong. Nothing from
            inside your statements is in it. A file name can include your name
            or card digits, so check the report before you send it.
          </p>
          <details className="report-text">
            <summary>See the report</summary>
            <pre>{report}</pre>
          </details>
          {canEmail ? (
            <fieldset className="report-via">
              <legend>How do you want to send the report?</legend>
              <label>
                <input
                  type="radio"
                  name="report-via"
                  checked={via === 'github'}
                  onChange={() => setVia('github')}
                />
                <span>
                  GitHub
                  <span className="field-hint">
                    Opens a new issue with the report filled in.
                  </span>
                </span>
              </label>
              <label>
                <input
                  type="radio"
                  name="report-via"
                  checked={via === 'email'}
                  onChange={() => setVia('email')}
                />
                <span>
                  Email
                  <span className="field-hint">
                    Opens your email app with the report filled in.
                  </span>
                </span>
              </label>
            </fieldset>
          ) : (
            <p className="field-hint">
              GitHub opens a new issue with the report filled in.
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            {layouts.length > 0 ? (
              <button
                type="button"
                className="primary"
                onClick={() => setStep(2)}
              >
                Next
              </button>
            ) : (
              openLink()
            )}
          </div>
        </>
      ) : (
        <>
          <h2 id="report-title">Add the statement’s layout?</h2>
          <p>
            A new bank layout gets added fastest with an example. Kardabra can
            make a copy with your name, card number, and amounts replaced by
            made-up ones. Only the layout stays.
          </p>
          <fieldset className="report-copies">
            <legend className="visually-hidden">Files to copy</legend>
            {layouts.map((layout) => (
              <label key={layout.fileName}>
                <input
                  type="checkbox"
                  checked={chosen.has(layout.fileName)}
                  onChange={(event) => {
                    const next = new Set(chosen);
                    if (event.target.checked) next.add(layout.fileName);
                    else next.delete(layout.fileName);
                    setChosen(next);
                  }}
                />
                Add an anonymized copy of {layout.fileName}
              </label>
            ))}
          </fieldset>
          <p className="field-hint">
            The copy downloads first so you can check it. Then attach it to the{' '}
            {target === 'email' ? 'email' : 'issue'}.
          </p>
          {loadFailed && (
            <p className="error-text" role="alert">
              Kardabra couldn’t make the copy. Reload the page and try again, or
              send the report without it.
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" onClick={() => setStep(1)}>
              Back
            </button>
            {chosen.size > 0 && maker === undefined && !loadFailed ? (
              <button type="button" className="primary" disabled>
                Making the copy…
              </button>
            ) : (
              openLink(downloadCopies)
            )}
          </div>
        </>
      )}
    </dialog>
  );
}

export default ReportDialog;
