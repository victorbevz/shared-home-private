"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function PwaControls() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const updateRequested = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
      return;
    }

    const onControllerChange = () => {
      if (!updateRequested.current) return;
      updateRequested.current = false;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onInstallPrompt);

    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).then((current) => {
      setRegistration(current);
      if (current.waiting && navigator.serviceWorker.controller) setUpdateReady(true);
      current.addEventListener("updatefound", () => {
        const worker = current.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            setUpdateReady(true);
          }
        });
      });
    }).catch(() => undefined);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  }, [installEvent]);

  const update = useCallback(() => {
    const worker = registration?.waiting ?? navigator.serviceWorker.controller;
    updateRequested.current = true;
    worker?.postMessage({ type: "SKIP_WAITING" });
    setUpdateReady(false);
  }, [registration]);

  if (!installEvent && !updateReady) return null;

  return (
    <div
      role="status"
      className="ui-group fixed inset-x-3 bottom-[calc(var(--tab-height)+env(safe-area-inset-bottom)+0.75rem)] z-50 mx-auto flex max-w-md flex-col gap-2 p-4 text-sm lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0"
    >
      {installEvent ? (
        <>
          <p className="font-medium">Install Shared Home for quick access.</p>
          <button
            type="button"
            onClick={() => void install()}
            className="ui-button ui-button-primary"
          >
            Install app
          </button>
        </>
      ) : null}
      {updateReady ? (
        <>
          <p className="font-medium">A new version is available.</p>
          <button
            type="button"
            onClick={update}
            className="ui-button ui-button-secondary"
          >
            Update now
          </button>
        </>
      ) : null}
    </div>
  );
}
