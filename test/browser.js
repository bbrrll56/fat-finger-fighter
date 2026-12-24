"use strict";
// Unity stops the whole game when a sound gets a position that is not a number. Drop such values instead.
(() => {
  let warned = false;
  const ok = values => {
    if (values.every(v => Number.isFinite(v))) return true;
    if (!warned) { warned = true; console.warn('Dropped an invalid sound value', values); }
    return false;
  };
  if (window.AudioParam) {
    const value = Object.getOwnPropertyDescriptor(AudioParam.prototype, 'value');
    if (value && value.set && value.configurable)
      Object.defineProperty(AudioParam.prototype, 'value', { ...value, set(v) { if (ok([v])) value.set.call(this, v); } });
  }
  for (const type of [window.PannerNode, window.AudioListener])
    for (const name of ['setPosition', 'setOrientation']) {
      const original = type && type.prototype[name];
      if (original) type.prototype[name] = function (...values) { if (ok(values)) original.apply(this, values); };
    }
})();
(() => {
  const canvas = document.getElementById("unity-canvas");
  const shell = document.getElementById("game-shell");
  const loading = document.getElementById("loading");
  const status = document.getElementById("load-status");
  const progress = document.getElementById("progress");
  const play = document.getElementById("play");
  const retry = document.getElementById("retry");
  const fullscreen = document.getElementById("fullscreen");
  const touchDevice = (navigator.maxTouchPoints || 0) > 0;
  document.documentElement.classList.toggle("touch-device", touchDevice);
  let instance = null, started = false, failed = false;
  const resize = () => {
    const viewport = window.visualViewport;
    document.body.style.width = (viewport?.width || window.innerWidth) + "px";
    document.body.style.height = (viewport?.height || window.innerHeight) + "px";
    document.body.style.left = (viewport?.offsetLeft || 0) + "px";
    document.body.style.top = (viewport?.offsetTop || 0) + "px";
    const box = shell.getBoundingClientRect();
    const fit = Math.max(1, Math.min(box.width / 16, box.height / 9));
    const cssWidth = fit * 16, cssHeight = fit * 9;
    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    // Phones have small CSS viewports (~700x390 in landscape): use the full device pixel ratio so the UI is
    // sharp. The 3D view has its own adaptive render scale inside Unity (AdaptiveResolution).
    const scale = Math.min(window.devicePixelRatio || 1, touchDevice ? 3 : 1.5,
      (touchDevice ? 2560 : 1920) / cssWidth, (touchDevice ? 1440 : 1080) / cssHeight);
    const width = Math.max(1, Math.round(cssWidth * scale));
    const height = Math.max(1, Math.round(cssHeight * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  };
  new ResizeObserver(resize).observe(shell);
  window.addEventListener("resize", resize);
  window.visualViewport?.addEventListener("resize", resize);
  window.visualViewport?.addEventListener("scroll", resize);
  window.addEventListener("orientationchange", resize);
  resize();
  const loseFocus = () => {
    if (instance && started) instance.SendMessage("WebPlayerBridge", "ReleaseBrowserInput");
  };
  window.addEventListener("blur", loseFocus);
  document.addEventListener("visibilitychange", () => { if (document.hidden) loseFocus(); });
  canvas.addEventListener("contextmenu", event => event.preventDefault());
  canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));
  canvas.addEventListener("pointercancel", loseFocus);
  canvas.addEventListener("touchmove", event => event.preventDefault(), { passive: false });
  canvas.addEventListener("keydown", event => {
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
  });
  const standalone = navigator.standalone || window.matchMedia?.("(display-mode: standalone)").matches || window.matchMedia?.("(display-mode: fullscreen)").matches;
  const enterFullscreen = async (showHelp) => {
    if (standalone) return;
    try {
      if (shell.requestFullscreen) {
        await shell.requestFullscreen();
        if (screen.orientation?.lock) await screen.orientation.lock("landscape").catch(() => {});
      } else if (showHelp) document.getElementById("install-help").hidden = false;
    } catch { if (showHelp) document.getElementById("install-help").hidden = false; }
  };
  document.getElementById("close-install-help").addEventListener("click", () => { document.getElementById("install-help").hidden = true; canvas.focus({ preventScroll: true }); });
  play.addEventListener("click", () => {
    if (touchDevice && shell.requestFullscreen && !standalone) enterFullscreen(false);
    started = true; loading.hidden = true;
    canvas.focus({ preventScroll: true });
    // This trusted gesture also lets Unity's browser audio unlock handlers run.
  });
  retry.addEventListener("click", () => location.reload());
  fullscreen.addEventListener("click", async () => {
    loseFocus();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await enterFullscreen(true);
    } catch { /* Browsers may deny fullscreen; the embedded player remains usable. */ }
    canvas.focus({ preventScroll: true }); resize();
  });
  if (standalone) fullscreen.hidden = true;
  document.addEventListener("fullscreenchange", resize);
  const fail = () => {
    if (failed) return; failed = true;
    loading.hidden = false; play.hidden = true; progress.hidden = true;
    status.textContent = "読み込みに失敗しました。通信環境とブラウザをご確認ください。";
    retry.hidden = false;
  };
  unityBuild.config.showBanner = (message, type) => { if (type === "error") fail(); };
  window.FFFShowInvite = url => window.setTimeout(() => {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return;
    // Called from Unity: defer until the current WebAssembly call has returned.
    // Do not call SendMessage back into Unity from this callback.
    const code = qrcode(0, "M"); code.addData(parsed.href); code.make();
    document.getElementById("lan-qr").innerHTML = code.createSvgTag({ cellSize: 6, margin: 24, scalable: true });
    const link = document.getElementById("lan-link"); link.href = parsed.href; link.textContent = parsed.href;
    document.getElementById("lan-invite").hidden = false;
  }, 0);
  const inviteButton = document.getElementById("show-invite");
  const query = new URLSearchParams(location.search);
  if (inviteButton && query.get("lan") === "1" && query.get("watch") === "1") {
    inviteButton.hidden = false;
    inviteButton.addEventListener("click", () => {
      const url = new URL(location.href);
      url.search = "";
      url.hash = "";
      url.searchParams.set("lan", "1");
      url.searchParams.set("server", query.get("server") || location.hostname);
      url.searchParams.set("port", query.get("port") || "7777");
      window.FFFShowInvite(url.href);
    });
  }
  document.getElementById("close-invite").addEventListener("click", () => {
    document.getElementById("lan-invite").hidden = true; canvas.focus({ preventScroll: true });
  });
  if (location.protocol === "file:") {
    fail(); status.textContent = "このゲームはWebサーバー経由で開いてください。"; return;
  }
  if (typeof WebAssembly === "undefined") { fail(); return; }
  const script = document.createElement("script");
  script.src = unityBuild.loaderUrl;
  script.onerror = fail;
  script.onload = () => {
    createUnityInstance(canvas, unityBuild.config, value => {
      progress.value = value;
      status.textContent = value >= .9 ? "ゲームを準備中…" : "ダウンロード中 " + Math.round(value * 100) + "%";
    }).then(game => {
      instance = game;
      if (failed) return;
      progress.hidden = true;
      status.textContent = "準備できました。音声はタップ後に有効になります。";
      play.hidden = false;
    }).catch(fail);
  };
  document.body.appendChild(script);
})();
