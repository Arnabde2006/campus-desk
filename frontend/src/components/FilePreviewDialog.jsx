import { useEffect, useRef, useState } from 'react';
import './FilePreviewDialog.css';

function detectKind(signedUrl) {
  try {
    const pathname = new URL(signedUrl).pathname.toLowerCase();
    if (pathname.endsWith('.pdf')) return 'pdf';
    if (
      pathname.endsWith('.png') ||
      pathname.endsWith('.jpg') ||
      pathname.endsWith('.jpeg') ||
      pathname.endsWith('.webp')
    ) {
      return 'image';
    }
  } catch {
    // Fall through to iframe if URL parsing fails.
  }
  return 'pdf';
}

export default function FilePreviewDialog({
  open,
  itemKey,
  title,
  subtitle = null,
  caption = '',
  fetchUrl,
  onRequestClose,
  closeDisabled = false,
  footer = null,
}) {
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const fetchUrlRef = useRef(fetchUrl);
  fetchUrlRef.current = fetchUrl;

  const requestIdRef = useRef(0);
  const [retryCount, setRetryCount] = useState(0);
  const [urlState, setUrlState] = useState({
    status: 'idle',
    signedUrl: null,
    kind: null,
    error: null,
  });

  // Open/close native <dialog>, manage scroll lock, and restore focus on close.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open) {
      openerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      if (!dialog.open) {
        dialog.showModal();
      }

      return () => {
        document.body.style.overflow = previousOverflow;
        if (dialog.open) {
          dialog.close();
        }
        const opener = openerRef.current;
        openerRef.current = null;
        if (opener && opener.isConnected) {
          opener.focus();
        }
      };
    }

    if (dialog.open) {
      dialog.close();
    }
    return undefined;
  }, [open]);

  // Always fetch a fresh signed URL whenever opened or switched to another entry.
  // Discard late responses from previously opened entries.
  useEffect(() => {
    if (!open || !itemKey) {
      setUrlState({ status: 'idle', signedUrl: null, kind: null, error: null });
      return undefined;
    }

    let cancelled = false;
    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;

    setUrlState({ status: 'loading', signedUrl: null, kind: null, error: null });

    Promise.resolve()
      .then(() => fetchUrlRef.current())
      .then((result) => {
        if (cancelled || requestIdRef.current !== reqId) return;
        const signedUrl = result?.signed_url || result?.signedUrl || '';
        if (!signedUrl) {
          setUrlState({
            status: 'error',
            signedUrl: null,
            kind: null,
            error: 'No preview URL was returned.',
          });
          return;
        }
        setUrlState({
          status: 'ready',
          signedUrl,
          kind: detectKind(signedUrl),
          error: null,
        });
      })
      .catch((err) => {
        if (cancelled || requestIdRef.current !== reqId) return;
        setUrlState({
          status: 'error',
          signedUrl: null,
          kind: null,
          error: err?.message || 'Could not load the file preview.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [open, itemKey, retryCount]);

  function handleSafeCloseRequest() {
    if (closeDisabled) return;
    onRequestClose();
  }

  function handleKeyDown(event) {
    // Handle Escape on keydown as well as cancel because some browsers force-close
    // a <dialog> on a second Escape press even when cancel is prevented.
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      handleSafeCloseRequest();
    }
  }

  function handleCancel(event) {
    event.preventDefault();
    handleSafeCloseRequest();
  }

  function handleBackdropClick(event) {
    const dialog = dialogRef.current;
    if (!dialog || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (clickedOutside) {
      handleSafeCloseRequest();
    }
  }

  const trimmedCaption = String(caption || '').trim();

  return (
    <dialog
      ref={dialogRef}
      className="preview-dialog"
      aria-labelledby="file-preview-title"
      onKeyDown={handleKeyDown}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
    >
      <div className="preview-header">
        <div className="preview-heading-group">
          <h2 id="file-preview-title" className="preview-title">
            {title}
          </h2>
          {subtitle ? <p className="preview-subtitle">{subtitle}</p> : null}
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={closeDisabled}
          onClick={handleSafeCloseRequest}
        >
          Close
        </button>
      </div>

      <div className="preview-caption-bar">
        <span className="preview-caption-label">Caption:</span>
        {trimmedCaption ? (
          <span>{trimmedCaption}</span>
        ) : (
          <span className="preview-caption-empty">No caption</span>
        )}
      </div>

      <div className="preview-stage">
        {urlState.status === 'loading' ? (
          <div className="preview-state" aria-live="polite">
            <span className="status-badge status-pending">
              <span className="status-dot" aria-hidden="true" />
              Loading
            </span>
            <span>Loading file preview...</span>
          </div>
        ) : urlState.status === 'error' ? (
          <div className="preview-state preview-state-error" role="alert">
            <span>{urlState.error}</span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setRetryCount((prev) => prev + 1)}
            >
              Retry
            </button>
          </div>
        ) : urlState.status === 'ready' && urlState.signedUrl ? (
          <>
            <div className="preview-media-wrap">
              {urlState.kind === 'image' ? (
                <img
                  src={urlState.signedUrl}
                  alt={title}
                  className="preview-image"
                />
              ) : (
                <iframe
                  src={urlState.signedUrl}
                  title={title}
                  className="preview-iframe"
                />
              )}
            </div>
            <div className="preview-fallback-bar">
              <a
                href={urlState.signedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                Open in new tab
              </a>
            </div>
          </>
        ) : null}
      </div>

      {footer ? <div className="preview-footer">{footer}</div> : null}
    </dialog>
  );
}
