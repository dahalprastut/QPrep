"use client";
import { useEffect } from "react";

/** Registers the service worker (offline shell + push notifications). */
export function PwaSetup() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}

export async function enablePush(vapidPublicKey: string): Promise<PushSubscriptionJSON | { error: string }> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return { error: "This browser does not support push notifications. On iPhone, first add QPrep to your Home Screen (Share → Add to Home Screen)." };
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return { error: "Notifications are blocked for this site. You can allow them in your browser's site settings." };
  const reg = await navigator.serviceWorker.ready;
  const pad = "=".repeat((4 - (vapidPublicKey.length % 4)) % 4);
  const raw = atob((vapidPublicKey + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const key = Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  return sub.toJSON();
}
