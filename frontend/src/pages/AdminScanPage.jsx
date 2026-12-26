import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import QrScanner from 'qr-scanner';
import CheckinDetailsCard from '../components/CheckinDetailsCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  getAdminBookingForCheckin,
  listAdminWorkshops,
  markBookingAttended,
} from '../lib/api.js';
import {
  getCheckinLoadErrorMessage,
  parseCheckinBookingId,
} from '../lib/checkin.js';
import '../styles/workshops.css';

function stopVideoTracks(videoEl) {
  const stream = videoEl?.srcObject;
  if (stream && typeof stream.getTracks === 'function') {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore stream cleanup errors.
      }
    }
  }
  if (videoEl) {
    try {
      videoEl.srcObject = null;
    } catch {
      // Ignore video element cleanup errors.
    }
  }
}

function getCameraErrorMessage(err) {
  const name = String(err?.name || '').toLowerCase();
  const message = String(err?.message || '').toLowerCase();

  if (
    name === 'notallowederror' ||
    name === 'permissiondeniederror' ||
    message.includes('permission') ||
    message.includes('denied')
  ) {
    return 'Camera permission was denied. Allow camera access in your browser settings and try again, or paste the check-in link below.';
  }

  if (
    name === 'notfounderror' ||
    name === 'devicesnotfounderror' ||
    message.includes('camera not found') ||
    message.includes('no camera')
  ) {
    return 'No camera was found on this device. Paste the check-in link below instead.';
  }

  if (
    name === 'notreadableerror' ||
    name === 'trackstarterror' ||
    message.includes('already in use')
  ) {
    return 'The camera is already in use by another app. Close it and try again, or paste the check-in link below.';
  }

  return 'Could not start the camera. Make sure you are on HTTPS and try again, or paste the check-in link below.';
}

export default function AdminScanPage() {
  const { workshopId } = useParams();
  const { accessToken } = useAuth();

  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const mountedRef = useRef(true);
  const startAttemptIdRef = useRef(0);
  const lookupAbortRef = useRef(null);
  const scanBusyRef = useRef(false);
  const activeBookingIdRef = useRef(null);
  const activeInvalidRawRef = useRef(null);

  const [workshop, setWorkshop] = useState(null);
  const [workshopLoading, setWorkshopLoading] = useState(true);
  const [workshopError, setWorkshopError] = useState(null);

  const [cameraState, setCameraState] = useState('idle'); // idle | starting | scanning | paused
  const [cameraError, setCameraError] = useState(null);

  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState(null);

  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState(null);
  const [invalidPassNotice, setInvalidPassNotice] = useState(false);
  const [wrongWorkshopTitle, setWrongWorkshopTitle] = useState(null);

  const [record, setRecord] = useState(null);
  const [marking, setMarking] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);

  const loadWorkshop = useCallback(
    async (signal) => {
      if (!accessToken || !workshopId) return;
      setWorkshopLoading(true);
      setWorkshopError(null);
      try {
        const list = await listAdminWorkshops(accessToken, signal);
        const match = Array.isArray(list)
          ? list.find((item) => String(item.id) === String(workshopId))
          : null;
        if (!match) {
          setWorkshop(null);
          setWorkshopError('Workshop not found.');
        } else {
          setWorkshop(match);
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setWorkshop(null);
        setWorkshopError(err?.message || 'Could not load workshop details.');
      } finally {
        if (!signal || !signal.aborted) {
          setWorkshopLoading(false);
        }
      }
    },
    [accessToken, workshopId]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadWorkshop(controller.signal);
    return () => controller.abort();
  }, [loadWorkshop]);

  const destroyScanner = useCallback(() => {
    startAttemptIdRef.current += 1;
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        instance.stop();
      } catch {
        // Ignore stop errors.
      }
      try {
        instance.destroy();
      } catch {
        // Ignore destroy errors.
      }
    }
    stopVideoTracks(videoRef.current);
  }, []);

  const pauseScanner = useCallback(() => {
    const instance = scannerRef.current;
    if (instance) {
      try {
        instance.pause();
      } catch {
        // Ignore pause errors.
      }
    }
    if (mountedRef.current) {
      setCameraState((prev) => (prev === 'scanning' ? 'paused' : prev));
    }
  }, []);

  const clearResult = useCallback(() => {
    if (lookupAbortRef.current) {
      lookupAbortRef.current.abort();
      lookupAbortRef.current = null;
    }
    activeBookingIdRef.current = null;
    activeInvalidRawRef.current = null;
    scanBusyRef.current = false;
    setRecord(null);
    setLookupLoading(false);
    setLookupError(null);
    setInvalidPassNotice(false);
    setWrongWorkshopTitle(null);
    setActionNotice(null);
  }, []);

  const lookupBooking = useCallback(
    async (bookingId) => {
      if (!accessToken || !bookingId) return;
      if (lookupAbortRef.current) {
        lookupAbortRef.current.abort();
      }
      const controller = new AbortController();
      lookupAbortRef.current = controller;

      activeBookingIdRef.current = bookingId;
      activeInvalidRawRef.current = null;
      scanBusyRef.current = true;

      setLookupLoading(true);
      setLookupError(null);
      setInvalidPassNotice(false);
      setWrongWorkshopTitle(null);
      setActionNotice(null);
      setRecord(null);

      try {
        const result = await getAdminBookingForCheckin(
          accessToken,
          bookingId,
          controller.signal
        );
        if (!mountedRef.current || controller.signal.aborted) return;

        if (String(result.workshop?.id) !== String(workshopId)) {
          setWrongWorkshopTitle(result.workshop?.title || 'another workshop');
          setRecord(null);
        } else {
          setRecord(result);
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (!mountedRef.current) return;
        setRecord(null);
        setLookupError(getCheckinLoadErrorMessage(err));
      } finally {
        if (!controller.signal.aborted && mountedRef.current) {
          setLookupLoading(false);
        }
        if (lookupAbortRef.current === controller) {
          lookupAbortRef.current = null;
        }
      }
    },
    [accessToken, workshopId]
  );

  const handleDecode = useCallback(
    (result) => {
      if (!mountedRef.current || document.hidden) return;
      const rawText = typeof result === 'string' ? result : result?.data;
      if (typeof rawText !== 'string') return;
      const trimmed = rawText.trim();
      if (!trimmed) return;

      // Ignore repeat reads while a result or error is showing.
      if (scanBusyRef.current) return;

      const bookingId = parseCheckinBookingId(trimmed, window.location.origin);
      if (!bookingId) {
        if (activeInvalidRawRef.current === trimmed) return;
        activeInvalidRawRef.current = trimmed;
        activeBookingIdRef.current = null;
        scanBusyRef.current = true;
        pauseScanner();
        setRecord(null);
        setLookupError(null);
        setWrongWorkshopTitle(null);
        setActionNotice(null);
        setInvalidPassNotice(true);
        return;
      }

      if (activeBookingIdRef.current === bookingId) return;

      pauseScanner();
      lookupBooking(bookingId);
    },
    [lookupBooking, pauseScanner]
  );

  const decodeRef = useRef(handleDecode);
  decodeRef.current = handleDecode;

  const stopCamera = useCallback(() => {
    destroyScanner();
    if (mountedRef.current) {
      setCameraState('idle');
    }
  }, [destroyScanner]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setManualError(null);
    clearResult();

    const previous = scannerRef.current;
    scannerRef.current = null;
    if (previous) {
      try {
        previous.stop();
      } catch {
        // Ignore stop errors.
      }
      try {
        previous.destroy();
      } catch {
        // Ignore destroy errors.
      }
    }
    stopVideoTracks(videoRef.current);

    const attemptId = startAttemptIdRef.current + 1;
    startAttemptIdRef.current = attemptId;
    setCameraState('starting');

    let hasCamera = false;
    try {
      hasCamera = await QrScanner.hasCamera();
    } catch {
      hasCamera = false;
    }

    if (
      attemptId !== startAttemptIdRef.current ||
      !mountedRef.current ||
      document.hidden
    ) {
      stopVideoTracks(videoRef.current);
      if (mountedRef.current) {
        setCameraState('idle');
      }
      return;
    }

    if (!hasCamera) {
      setCameraState('idle');
      setCameraError(
        'No camera was found on this device. Paste the check-in link below instead.'
      );
      return;
    }

    const videoEl = videoRef.current;
    if (!videoEl) {
      setCameraState('idle');
      return;
    }

    let scanner;
    try {
      scanner = new QrScanner(videoEl, (result) => decodeRef.current(result), {
        preferredCamera: 'environment',
        highlightScanRegion: true,
        highlightCodeOutline: true,
        maxScansPerSecond: 5,
        returnDetailedScanResult: true,
      });
      scannerRef.current = scanner;
      await scanner.start();
    } catch (err) {
      if (scanner) {
        if (scannerRef.current === scanner) {
          scannerRef.current = null;
        }
        try {
          scanner.stop();
        } catch {
          // Ignore stop errors.
        }
        try {
          scanner.destroy();
        } catch {
          // Ignore destroy errors.
        }
      }
      stopVideoTracks(videoEl);

      if (
        attemptId !== startAttemptIdRef.current ||
        !mountedRef.current ||
        document.hidden
      ) {
        return;
      }

      setCameraState('idle');
      setCameraError(getCameraErrorMessage(err));
      return;
    }

    // Stop the stream immediately if camera permission finished after leaving or hiding.
    if (
      attemptId !== startAttemptIdRef.current ||
      !mountedRef.current ||
      document.hidden
    ) {
      if (scannerRef.current === scanner) {
        scannerRef.current = null;
      }
      try {
        scanner.stop();
      } catch {
        // Ignore stop errors.
      }
      try {
        scanner.destroy();
      } catch {
        // Ignore destroy errors.
      }
      stopVideoTracks(videoEl);
      if (mountedRef.current) {
        setCameraState('idle');
      }
      return;
    }

    setCameraState('scanning');
  }, [clearResult, handleDecode]);

  const handleScanNext = useCallback(async () => {
    clearResult();
    setManualError(null);
    setCameraError(null);

    const instance = scannerRef.current;
    if (!instance || document.hidden) {
      destroyScanner();
      setCameraState('idle');
      return;
    }

    const attemptId = startAttemptIdRef.current + 1;
    startAttemptIdRef.current = attemptId;
    setCameraState('starting');

    try {
      await instance.start();
    } catch (err) {
      destroyScanner();
      if (
        attemptId !== startAttemptIdRef.current ||
        !mountedRef.current ||
        document.hidden
      ) {
        return;
      }
      setCameraState('idle');
      setCameraError(getCameraErrorMessage(err));
      return;
    }

    if (
      attemptId !== startAttemptIdRef.current ||
      !mountedRef.current ||
      document.hidden
    ) {
      destroyScanner();
      if (mountedRef.current) {
        setCameraState('idle');
      }
      return;
    }

    setCameraState('scanning');
  }, [clearResult, destroyScanner]);

  async function handleMarkAttended() {
    if (!record) return;
    setMarking(true);
    setActionNotice(null);
    try {
      await markBookingAttended(accessToken, record.id);
      if (!mountedRef.current) return;
      setActionNotice({
        tone: 'ok',
        message: 'Marked as attended. The seat remains counted.',
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setActionNotice({
        tone: 'error',
        message: err?.message || 'Could not mark attendance.',
      });
    }

    // Refresh details and keep the result on screen until "Scan next" is tapped.
    try {
      const updated = await getAdminBookingForCheckin(accessToken, record.id);
      if (mountedRef.current) {
        setRecord(updated);
      }
    } catch {
      // Keep existing record and banner visible if refresh fails.
    } finally {
      if (mountedRef.current) {
        setMarking(false);
      }
    }
  }

  function handleManualSubmit(event) {
    event.preventDefault();
    setManualError(null);

    const bookingId = parseCheckinBookingId(manualInput, window.location.origin);
    if (!bookingId) {
      setManualError('Not a Campus Desk pass');
      return;
    }

    if (scannerRef.current) {
      pauseScanner();
    }
    lookupBooking(bookingId);
  }

  // Stop camera immediately when leaving the page or hiding the tab.
  useEffect(() => {
    mountedRef.current = true;

    function handleVisibilityChange() {
      if (document.hidden) {
        destroyScanner();
        if (mountedRef.current) {
          setCameraState('idle');
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (lookupAbortRef.current) {
        lookupAbortRef.current.abort();
        lookupAbortRef.current = null;
      }
      destroyScanner();
    };
  }, [destroyScanner]);

  if (workshopLoading && !workshop) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading scanner</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p style={{ margin: 0 }}>Loading workshop details.</p>
        </div>
      </section>
    );
  }

  if (workshopError || !workshop) {
    return (
      <div>
        <Link to="/admin/workshops" className="back-link">
          Back to workshops
        </Link>
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Workshop unavailable</h1>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p style={{ margin: 0 }}>{workshopError || 'Workshop not found.'}</p>
          </div>
          <div className="card-footer">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => loadWorkshop()}
            >
              Retry
            </button>
          </div>
        </section>
      </div>
    );
  }

  const hasActiveResult =
    lookupLoading ||
    Boolean(lookupError) ||
    invalidPassNotice ||
    Boolean(wrongWorkshopTitle) ||
    Boolean(record);
  const cameraActive = cameraState === 'starting' || cameraState === 'scanning';

  return (
    <div className="stack">
      <div>
        <Link to="/admin/workshops" className="back-link">
          Back to workshops
        </Link>

        <div className="admin-header-row" style={{ marginBottom: '16px' }}>
          <div>
            <h1 className="page-title">{workshop.title}</h1>
            <p className="page-lead" style={{ marginBottom: 0 }}>
              Scan passes for this workshop using the rear camera. Scanning only
              looks up the pass and never changes attendance until you tap Mark
              attended.
            </p>
          </div>
          <Link
            to={`/admin/workshops/${workshop.id}/bookings`}
            className="btn"
          >
            Bookings
          </Link>
        </div>

        {cameraError ? (
          <div className="banner banner-error" role="alert">
            {cameraError}
          </div>
        ) : null}

        <section className="card">
          <div className="card-header">
            <h2 className="card-title">Camera scanner</h2>
            <span
              className={`status-badge ${
                cameraState === 'scanning' ? 'status-ok' : 'status-pending'
              }`}
            >
              <span className="status-dot" aria-hidden="true" />
              {cameraState === 'scanning'
                ? 'Scanning'
                : cameraState === 'starting'
                  ? 'Starting'
                  : cameraState === 'paused'
                    ? 'Paused'
                    : 'Camera off'}
            </span>
          </div>

          <div className="card-body">
            <div
              className={`scanner-frame${
                cameraState === 'idle' ? ' scanner-frame-idle' : ''
              }`}
            >
              <video
                ref={videoRef}
                className="scanner-video"
                playsInline
                muted
                aria-label="QR camera preview"
              />
              {cameraState === 'idle' ? (
                <div className="scanner-placeholder">
                  <p style={{ margin: 0 }}>
                    Camera is off. Tap Start scanning to open the rear camera.
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div className="card-footer">
            <div className="btn-row">
              {cameraState === 'idle' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={startCamera}
                >
                  Start scanning
                </button>
              ) : cameraState === 'paused' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleScanNext}
                  >
                    Scan next
                  </button>
                  <button type="button" className="btn" onClick={stopCamera}>
                    Stop scanning
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn"
                  onClick={stopCamera}
                  disabled={!cameraActive}
                >
                  Stop scanning
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      {lookupLoading ? (
        <section className="card" aria-live="polite">
          <div className="card-header">
            <h2 className="card-title">Looking up pass</h2>
            <span className="status-badge status-pending">
              <span className="status-dot" aria-hidden="true" />
              Loading
            </span>
          </div>
          <div className="card-body">
            <p style={{ margin: 0 }}>Fetching booking details.</p>
          </div>
        </section>
      ) : null}

      {invalidPassNotice ? (
        <section className="card" role="alert">
          <div className="card-header">
            <h2 className="card-title">Not a Campus Desk pass</h2>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Invalid
            </span>
          </div>
          <div className="card-body">
            <p style={{ margin: 0 }}>
              This QR code does not match a Campus Desk check-in link for this site.
            </p>
          </div>
          <div className="card-footer">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleScanNext}
            >
              Scan next
            </button>
          </div>
        </section>
      ) : null}

      {wrongWorkshopTitle ? (
        <section className="card" role="alert">
          <div className="card-header">
            <h2 className="card-title">Wrong workshop</h2>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Mismatch
            </span>
          </div>
          <div className="card-body">
            <p style={{ margin: 0 }}>This pass is for {wrongWorkshopTitle}</p>
          </div>
          <div className="card-footer">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleScanNext}
            >
              Scan next
            </button>
          </div>
        </section>
      ) : null}

      {lookupError ? (
        <section className="card" role="alert">
          <div className="card-header">
            <h2 className="card-title">Pass unavailable</h2>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p style={{ margin: 0 }}>{lookupError}</p>
          </div>
          <div className="card-footer">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleScanNext}
            >
              Scan next
            </button>
          </div>
        </section>
      ) : null}

      {record ? (
        <CheckinDetailsCard
          record={record}
          marking={marking}
          actionNotice={actionNotice}
          onMarkAttended={handleMarkAttended}
          extraActions={
            <button
              type="button"
              className="btn"
              onClick={handleScanNext}
              disabled={marking}
            >
              Scan next
            </button>
          }
          showAllBookingsLink
        />
      ) : null}

      <form className="card" onSubmit={handleManualSubmit} noValidate>
        <div className="card-header">
          <h2 className="card-title">Paste check-in link</h2>
        </div>
        <div className="card-body">
          <div className="field">
            <label className="field-label" htmlFor="manual-checkin-link">
              Check-in URL
            </label>
            <input
              id="manual-checkin-link"
              type="url"
              className={`input mono${manualError ? ' input-error' : ''}`}
              placeholder={`${window.location.origin}/admin/checkin/...`}
              value={manualInput}
              onChange={(e) => {
                setManualInput(e.target.value);
                if (manualError) setManualError(null);
              }}
            />
            <span className="field-hint">
              Use this if the camera is unavailable or permission was denied.
            </span>
            {manualError ? (
              <span className="field-error" role="alert">
                {manualError}
              </span>
            ) : null}
          </div>
        </div>
        <div className="card-footer">
          <div className="btn-row">
            <button type="submit" className="btn btn-primary">
              Look up pass
            </button>
            {hasActiveResult ? (
              <button
                type="button"
                className="btn"
                onClick={handleScanNext}
                disabled={marking}
              >
                Scan next
              </button>
            ) : null}
          </div>
        </div>
      </form>
    </div>
  );
}
