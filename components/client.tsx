"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? "요청을 처리하지 못했어요.");
  return data as T;
}

export function post<T = unknown>(url: string, body: unknown): Promise<T> {
  return api<T>(url, { method: "POST", body: JSON.stringify(body) });
}

export type Flash = { text: string; error?: boolean } | null;

/** 화면 아래에 잠깐 나타나는 알림 */
export function useFlash(): [Flash, (text: string, error?: boolean) => void, () => void] {
  const [flash, setFlash] = useState<Flash>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, error = false) => {
    if (timer.current) clearTimeout(timer.current);
    setFlash({ text, error });
    timer.current = setTimeout(() => setFlash(null), error ? 5000 : 3500);
  }, []);
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setFlash(null);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return [flash, show, clear];
}

export function FlashBox({ flash }: { flash: Flash }) {
  if (!flash) return null;
  return (
    <div className={`flash${flash.error ? " error" : ""}`} role="status">
      {flash.text}
    </div>
  );
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "-";
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 60) return "방금";
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}분 전`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.round(h / 24)}일 전`;
}

export function countWords(text: string): number {
  return (text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).length;
}

/** 문장 속 focus 부분을 강조 표시 */
export function Highlight({ text, focus }: { text: string; focus?: string | null }) {
  if (!focus) return <>{text}</>;
  const i = text.toLowerCase().indexOf(focus.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="focus">{text.slice(i, i + focus.length)}</mark>
      {text.slice(i + focus.length)}
    </>
  );
}
