import { QRCodeSVG } from 'qrcode.react';

export function formatPassCode(bookingId) {
  if (!bookingId) return '';
  return String(bookingId).slice(0, 8).toUpperCase();
}

export default function QrPass({ bookingId, heading = 'Entry pass' }) {
  if (!bookingId) return null;

  const checkinUrl = `${window.location.origin}/admin/checkin/${bookingId}`;
  const passCode = formatPassCode(bookingId);

  return (
    <div className="qr-pass" aria-label={`QR entry pass ${passCode}`}>
      <div className="qr-pass-info">
        <span className="qr-pass-heading">{heading}</span>
        <p className="qr-pass-note">
          Show this pass at the venue for check-in.
        </p>
        <div className="qr-pass-code-group">
          <span className="qr-pass-code-label">Pass code</span>
          <span className="qr-pass-code mono">{passCode}</span>
        </div>
        <span className="qr-confirmed-stamp">CONFIRMED</span>
      </div>

      <div className="qr-pass-stub">
        <div className="qr-pass-frame">
          <QRCodeSVG
            value={checkinUrl}
            size={200}
            bgColor="#ffffff"
            fgColor="#141413"
            level="M"
            marginSize={4}
            title={`Entry QR pass ${passCode}`}
          />
        </div>
        <span className="qr-pass-stub-code mono">{passCode}</span>
      </div>
    </div>
  );
}
