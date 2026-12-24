"use strict";
(() => {
  let session = null;
  const newer = (a, b) => ((a - b) | 0) > 0;
  window.FFFRTC = {
    connect(host, webPort, gamePort) {
      this.close();
      if (typeof RTCPeerConnection !== 'function') return false;
      const pc = new RTCPeerConnection({ iceServers: [] });
      const s = session = { pc, queue: [], latest: [], sequence: 0, received: 0, hasReceived: false, opened: false, closed: false, rtt: 0 };
      s.control = pc.createDataChannel('control', { ordered: true });
      s.state = pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 });
      const disconnect = () => { if (!s.closed) { s.closed = true; s.queue.push({ kind: 3 }); } };
      for (const channel of [s.control, s.state]) {
        channel.binaryType = 'arraybuffer';
        channel.onopen = () => {
          if (!s.opened && s.control.readyState === 'open' && s.state.readyState === 'open') { s.opened = true; s.queue.push({ kind: 1 }); }
        };
        channel.onclose = disconnect;
        channel.onmessage = event => {
          let data = new Uint8Array(event.data);
          if (channel === s.control) { if (data[0] === 0) { disconnect(); return; } if (data[0] !== 1) return; data = data.subarray(1); }
          if (channel === s.state) {
            if (data.length < 4) return;
            const n = new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true);
            if (s.hasReceived && !newer(n, s.received)) return;
            s.hasReceived = true; s.received = n; data = data.subarray(4);
          }
          if (channel === s.state) { if (s.latest.length >= 16) s.latest.shift(); s.latest.push({ kind: 2, data }); }
          else if (s.queue.length < 512) s.queue.push({ kind: 2, data }); else disconnect();
        };
      }
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') disconnect(); };
      (async () => {
        await pc.setLocalDescription(await pc.createOffer());
        if (pc.iceGatheringState !== 'complete') await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('ICE gathering timeout')), 5000);
          pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } });
        });
        if (s.closed) return;
        const response = await fetch(`${location.protocol}//${host}:${webPort}/api/rtc/offer`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ offer: pc.localDescription, gamePort }), signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw Error('WebRTC gateway rejected the connection');
        await pc.setRemoteDescription((await response.json()).answer);
      })().catch(error => { console.error('WebRTC:', error); disconnect(); });
      return true;
    },
    send(data, reliable) {
      const s = session; if (!s || s.closed) return;
      const channel = reliable ? s.control : s.state;
      if (channel.readyState !== 'open' || (!reliable && channel.bufferedAmount > 16384)) return;
      if (reliable && channel.bufferedAmount > 1048576) { this.close(); return; }
      if (!reliable) { const framed = new Uint8Array(data.length + 4); new DataView(framed.buffer).setUint32(0, ++s.sequence, true); framed.set(data, 4); data = framed; }
      else { const framed = new Uint8Array(data.length + 1); framed[0] = 1; framed.set(data, 1); data = framed; }
      channel.send(data);
    },
    poll() { return session?.queue.shift() || session?.latest.shift(); },
    close() { if (session) { const s = session; s.closed = true; if (s.control.readyState === 'open') s.control.send(new Uint8Array([0])); setTimeout(() => s.pc.close(), 50); session = null; } }
  };
  window.addEventListener('pagehide', () => window.FFFRTC.close());
})();
