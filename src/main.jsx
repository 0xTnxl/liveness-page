import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '@aws-amplify/ui-react';
import { FaceLivenessDetector } from '@aws-amplify/ui-react-liveness';
import '@aws-amplify/ui-react/styles.css';

// The app passes { session_id, region, credentials } in the URL fragment, which is never sent to a
// server. Results go back through the Flutter JS channel `ZendLiveness`.
function post(msg) {
  try {
    window.ZendLiveness.postMessage(msg);
  } catch (_) {}
  // Web: the app embeds this page in an iframe and listens for the result.
  try {
    if (window.parent !== window) window.parent.postMessage(msg, '*');
  } catch (_) {}
}

function readPayload() {
  try {
    const b64 = location.hash.slice(1).replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)),
    );
    history.replaceState(null, '', location.pathname);
    return JSON.parse(json);
  } catch (_) {
    return null;
  }
}

const payload = readPayload();

// TEMPORARY diagnostics for the Android web failure: when the widget reports an error, ask the
// browser for the camera ourselves and print exactly what it says. Remove once the cause is known.
async function probeCamera() {
  const out = [];
  try {
    const pp = document.permissionsPolicy || document.featurePolicy;
    out.push('policy allows camera: ' + (pp ? pp.allowsFeature('camera') : 'unknown'));
  } catch (e) {
    out.push('policy: ' + e.name);
  }
  try {
    const q = await navigator.permissions.query({ name: 'camera' });
    out.push('permission state: ' + q.state);
  } catch (e) {
    out.push('permission state: ' + e.name);
  }
  out.push('top frame: ' + (window.top === window ? 'yes' : 'no (iframe)'));
  if (!navigator.mediaDevices) {
    out.push('no navigator.mediaDevices');
    return out.join('\n');
  }
  const attempt = async (label, video) => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      const t = s.getVideoTracks()[0];
      const st = t.getSettings();
      out.push(`${label}: ok ${st.width}x${st.height}@${st.frameRate} "${t.label}"`);
      s.getTracks().forEach((x) => x.stop());
    } catch (e) {
      out.push(`${label}: ${e.name}: ${e.message}`);
    }
  };
  await attempt('plain', true);
  await attempt('widget', {
    width: { min: 320, ideal: 640 },
    height: { min: 240, ideal: 480 },
    frameRate: { min: 15, ideal: 30, max: 60 },
    facingMode: 'user',
  });
  try {
    const d = (await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === 'videoinput');
    out.push('cameras: ' + (d.length ? d.map((x) => x.label || '(no label)').join(' | ') : 'none'));
  } catch (e) {
    out.push('cameras: ' + e.name);
  }
  return out.join('\n');
}

function App() {
  const [detail, setDetail] = useState('');
  if (!payload || !payload.session_id || !payload.credentials) {
    post('error');
    return <div className="msg">That didn't go through. Try again.</div>;
  }
  const c = payload.credentials;
  return (
    <ThemeProvider>
      <FaceLivenessDetector
        sessionId={payload.session_id}
        region={payload.region}
        onAnalysisComplete={() => post('done')}
        onUserCancel={() => post('cancel')}
        // The widget shows its own screen for every error (camera, frame rate, timeout, connection)
        // with a Try again button, which fires onUserCancel. Posting 'error' here would replace that
        // screen with a generic message and hide the cause, so only log it.
        onError={(e) => {
          const head = `widget: ${e && e.state} / ${e && e.error && e.error.message}`;
          console.error('liveness error', head);
          setDetail(head);
          probeCamera()
            .then((r) => setDetail(head + '\n' + r))
            .catch((err) => setDetail(head + '\nprobe failed: ' + (err && err.message)));
        }}
        displayText={{
          photosensitivyWarningHeadingText: 'Photosensitivity warning',
          clientHeaderText: 'That didn\'t go through',
          clientMessageText: 'Try again. If it keeps happening, check that nothing else is using your camera.',
          serverHeaderText: 'That didn\'t go through',
          serverMessageText: 'Try again in a moment.',
        }}
        config={{
          credentialProvider: async () => ({
            accessKeyId: c.access_key_id,
            secretAccessKey: c.secret_access_key,
            sessionToken: c.session_token,
            expiration: new Date(c.expiration * 1000),
          }),
        }}
      />
      {detail && (
        <pre
          style={{
            position: 'fixed', left: 0, right: 0, bottom: 0, margin: 0, padding: '8px 10px',
            maxHeight: '38%', overflow: 'auto', background: '#fff', color: '#333',
            borderTop: '1px solid #ccc', fontSize: 11, whiteSpace: 'pre-wrap', zIndex: 99999,
          }}
        >
          {detail}
        </pre>
      )}
    </ThemeProvider>
  );
}

createRoot(document.getElementById('root')).render(<App />);
