import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { publishDirectory, type Via } from '../api';
import type { Directory } from '../directory';
import { Icon } from './Icon';

export interface Published {
  at: string;
  via: Via;
  note?: string;
  /** fingerprint of the plan that was published, to spot later changes */
  sig: string;
}

/** A random id and edit key for this browser, kept so re-publishing updates the same QR link. */
export function credentials() {
  const rand = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join('');
  let id = localStorage.getItem('ss-wedding-id');
  let key = localStorage.getItem('ss-edit-key');
  if (!id) localStorage.setItem('ss-wedding-id', (id = rand(10)));
  if (!key) localStorage.setItem('ss-edit-key', (key = rand(32)));
  return { id, key };
}

export function SharePanel({
  eventKey,
  eventName,
  build,
  sig,
  published,
  onPublished,
  hasPlan,
}: {
  eventKey: string;
  eventName: string;
  build: (id: string) => Directory;
  sig: string;
  published?: Published;
  onPublished: (p: Published) => void;
  hasPlan: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const id = `${credentials().id}-${eventKey}`;
  const link = `${location.origin}${location.pathname}?find=${id}`;

  useEffect(() => {
    if (!published) return setQr(null);
    QRCode.toDataURL(link, { width: 520, margin: 1, color: { dark: '#2a1520', light: '#ffffff' } }).then(setQr);
  }, [published, link]);

  async function publish() {
    setBusy(true);
    const r = await publishDirectory(build(id), credentials().key);
    onPublished({ at: new Date().toISOString(), via: r.via, note: r.note, sig });
    setBusy(false);
  }

  function poster() {
    if (!qr) return;
    const w = window.open('', '_blank', 'width=700,height=900');
    if (!w) return;
    w.document.write(`<!doctype html><title>Find your table</title>
<style>body{font-family:Georgia,serif;text-align:center;color:#2a1520;padding:40px}h1{font-size:44px;margin:10px 0}
p{font-family:system-ui,sans-serif;font-size:18px;color:#6b5560}img{width:420px;margin:24px auto;display:block}
.k{letter-spacing:.2em;text-transform:uppercase;font-size:13px;color:#7a1f3d}</style>
<p class="k">${eventName}</p><h1>Find your table</h1><p>Scan with your phone camera and type your name.</p>
<img src="${qr}" alt="QR code"><p>${link}</p><script>onload=()=>print()</script>`);
    w.document.close();
  }

  const stale = published && published.sig !== sig;
  return (
    <div className="card share">
      <h2>Find my table</h2>
      <p className="muted">
        Guests scan a QR code at the entrance, type their name, and see their table with a map from the door. Only matching names are shown,
        never the whole list.
      </p>
      {!hasPlan && <p className="muted small">Seat everyone first, then publish.</p>}
      {hasPlan && (
        <button className="btn primary block" onClick={publish} disabled={busy}>
          <Icon name="qr" />
          {busy ? 'Publishing…' : published ? (stale ? 'Publish the changes' : 'Publish again') : `Publish ${eventName} seating`}
        </button>
      )}
      {stale && <p className="warn small">The plan changed since you published. Guests still see the old tables.</p>}
      {published && (
        <>
          <div className="qr-box">
            {qr ? <img src={qr} alt="QR code that opens the Find my table page" /> : <div className="qr-ph" />}
          </div>
          <p className="small muted center">
            Published {new Date(published.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
            {published.via === 'aws' ? 'stored in Amazon DynamoDB' : 'saved on this device (offline demo)'}
          </p>
          {published.note && <p className="small warn">{published.note}</p>}
          <div className="share-actions">
            <button
              className="btn"
              onClick={() => {
                navigator.clipboard?.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <Icon name={copied ? 'check' : 'link'} /> {copied ? 'Copied' : 'Copy link'}
            </button>
            <a className="btn" href={link} target="_blank" rel="noreferrer">
              <Icon name="phone" /> Open guest page
            </a>
            {qr && (
              <a className="btn" href={qr} download={`find-my-table-${eventKey}.png`}>
                <Icon name="download" /> QR image
              </a>
            )}
            <button className="btn" onClick={poster} disabled={!qr}>
              <Icon name="print" /> Print poster
            </button>
          </div>
        </>
      )}
    </div>
  );
}
