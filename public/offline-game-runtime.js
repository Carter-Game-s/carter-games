(function bootstrap(seed, offlinePoki, offlineGD) {
  "use strict";
  if (window.__orbitGameRuntime) return;
  window.__orbitGameRuntime = true;

  if (typeof navigator !== "undefined") {
    Object.defineProperty(navigator, "serviceWorker", { value: undefined });
  }
  offlineGD = offlineGD || location.pathname.endsWith("/pack-eggy-car");
  if (offlineGD) {
    let options = {};
    const resume = () => {
      options.onEvent?.({ name: "SDK_GAME_START" });
      return Promise.resolve();
    };
    window.gdsdk = { showBanner: resume, play: resume, customLog() {} };
    Object.defineProperty(window, "GD_OPTIONS", {
      get: () => options,
      set(value) {
        options = value || {};
        if (options.onEvent)
          setTimeout(() => options.onEvent?.({ name: "SDK_READY" }), 0);
      },
    });
  }
  offlinePoki = offlinePoki || location.pathname.endsWith("/pack-drive-mad");
  if (offlinePoki) {
    const sdk = {
      init: () => Promise.resolve(),
      commercialBreak: () => Promise.resolve(),
      rewardedBreak: () => Promise.resolve(true),
      customEvent() {},
      gameLoadingStart() {},
      gameLoadingFinished() {},
      gameplayStart() {},
      gameplayStop() {},
    };
    const reward = sdk.rewardedBreak;
    Object.defineProperty(sdk, "rewardedBreak", {
      get: () => reward,
      set() {},
      enumerable: true,
      configurable: false,
    });
    Object.defineProperty(window, "PokiSDK", {
      get: () => sdk,
      set() {},
    });
  }
  // Opaque game frames cannot access browser cookies. Keep their cookie state
  // inside this frame, separate from the application's authentication cookies.
  const cookies = new Map();
  Object.defineProperty(document, "cookie", {
    configurable: true,
    get() {
      const now = Date.now();
      for (const [name, value] of cookies)
        if (value.until <= now) cookies.delete(name);
      return [...cookies]
        .map(([name, value]) => name + "=" + value.text)
        .join("; ");
    },
    set(input) {
      const [pair, ...attributes] = String(input).split(";");
      const separator = pair.indexOf("=");
      if (separator < 1 || pair.length > 4096) return;
      const name = pair.slice(0, separator).trim();
      const text = pair.slice(separator + 1).trim();
      if (!name || /[\s;,]/.test(name)) return;
      let until = Infinity;
      let maxAge;
      for (const attribute of attributes) {
        const [key, ...parts] = attribute.trim().split("=");
        const value = parts.join("=");
        if (key.toLowerCase() === "max-age" && /^-?\d+$/.test(value))
          maxAge = Number(value);
        if (
          key.toLowerCase() === "expires" &&
          Number.isFinite(Date.parse(value))
        )
          until = Date.parse(value);
      }
      if (maxAge !== undefined) until = Date.now() + maxAge * 1000;
      if (until <= Date.now()) {
        cookies.delete(name);
        return;
      }
      const bytes = [...cookies].reduce(
        (size, [key, value]) =>
          size + (key === name ? 0 : key.length + value.text.length),
        0,
      );
      if (
        (!cookies.has(name) && cookies.size >= 64) ||
        bytes + name.length + text.length > 8192
      )
        return;
      cookies.set(name, { text, until });
    },
  });
  let initial = seed || {};
  if (!seed && location.hash.startsWith("#orbit-save=")) {
    try {
      initial = JSON.parse(decodeURIComponent(location.hash.slice(12)));
    } catch {}
  }
  const limit = 128 * 1024;

  const nativeWrite = document.write.bind(document);
  document.write = (...parts) =>
    nativeWrite(
      ...parts.map((part) => {
        const html = String(part);
        const gadget =
          /<Content\b[^>]*>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/Content>/i.exec(
            html,
          );
        return gadget
          ? "<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}object,embed{width:100%;height:100%}</style>" +
              gadget[1]
          : html;
      }),
    );
  function storage(values, persistent) {
    const data = Object.assign(Object.create(null), values);
    function changed() {
      if (persistent)
        parent.postMessage(
          { type: "orbit-game-storage", values: { ...data } },
          "*",
        );
    }
    const api = {
      getItem(key) {
        return Object.hasOwn(data, String(key)) ? data[String(key)] : null;
      },
      setItem(key, value) {
        const next = { ...data, [String(key)]: String(value) };
        if (JSON.stringify(next).length > limit)
          throw new DOMException("Save storage is full", "QuotaExceededError");
        data[String(key)] = String(value);
        changed();
      },
      removeItem(key) {
        delete data[String(key)];
        changed();
      },
      clear() {
        Object.keys(data).forEach((key) => delete data[key]);
        changed();
      },
      key(index) {
        return Object.keys(data)[index] ?? null;
      },
      get length() {
        return Object.keys(data).length;
      },
    };
    return new Proxy(api, {
      get(target, key) {
        return Reflect.has(target, key)
          ? Reflect.get(target, key)
          : (data[key] ?? undefined);
      },
      set(_target, key, value) {
        api.setItem(key, value);
        return true;
      },
      deleteProperty(_target, key) {
        api.removeItem(key);
        return true;
      },
      ownKeys() {
        return Object.keys(data);
      },
      getOwnPropertyDescriptor(_target, key) {
        return Object.hasOwn(data, key)
          ? {
              configurable: true,
              enumerable: true,
              writable: true,
              value: data[key],
            }
          : undefined;
      },
    });
  }
  const local = storage(initial, true);
  Object.defineProperty(window, "localStorage", {
    value: local,
    configurable: true,
  });
  Object.defineProperty(window, "sessionStorage", {
    value: storage({}, false),
    configurable: true,
  });

  const NativeBlob = window.Blob;
  window.Blob = class extends NativeBlob {
    constructor(parts, options) {
      if (options?.type?.toLowerCase().startsWith("text/html")) {
        const values = {};
        for (let i = 0; i < local.length; i++) {
          const key = local.key(i);
          values[key] = local.getItem(key);
        }
        const source = `(${bootstrap.toString()})(${JSON.stringify(values).replace(/</g, "\\u003c")}, ${Boolean(offlinePoki)}, ${Boolean(offlineGD)});`;
        parts = ["<script>" + source + "<" + "/script>", ...parts];
      }
      super(parts, options);
    }
  };
  window.addEventListener("message", (event) => {
    if (
      event.origin === "null" &&
      event.source !== window &&
      event.data?.type === "orbit-game-storage"
    ) {
      parent.postMessage(event.data, "*");
    }
  });
  let lastActivity = 0;
  function activity() {
    if (Date.now() - lastActivity < 1000) return;
    lastActivity = Date.now();
    parent.postMessage({ type: "orbit-game-active" }, "*");
  }
  if (typeof document.addEventListener === "function") {
    document.addEventListener("pointerdown", activity, { passive: true });
    document.addEventListener("keydown", activity, { passive: true });
  }
  parent.postMessage({ type: "orbit-game-ready" }, "*");
})();
