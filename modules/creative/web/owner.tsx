import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { useT } from "@aihot/web/lib/i18n";

const endpoint = "/api/personal/session";
const request = (init?: RequestInit) => fetch(endpoint, {
  ...init, cache: "no-store", credentials: "same-origin", mode: "same-origin", redirect: "error",
});

type State = "checking" | "disabled" | "locked" | "unlocked" | "unavailable";

/** Mount the private part only after verifying the session. The server checks
 * it on every request too, including when the page has been open for hours. */
export function OwnerGate({ children }: { children: ReactNode }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [state, setState] = useState<State>("checking");
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [warning, warn] = useState("");
  const generation = useRef(0);
  const check = () => retry((n) => n + 1);

  useEffect(() => {
    const controller = new AbortController();
    const checkId = ++generation.current;
    let expiry: number | undefined;
    request({ signal: controller.signal }).then(async (res) => {
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (controller.signal.aborted || generation.current !== checkId) return;
      if (data.enabled !== true) setState("disabled");
      else if (data.authorized && data.expiresAt > Date.now()) {
        setState("unlocked");
        expiry = window.setTimeout(() => setState("locked"), data.expiresAt - Date.now());
      } else setState("locked");
    }).catch(() => {
      if (!controller.signal.aborted && generation.current === checkId) setState("unavailable");
    });
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      window.clearTimeout(expiry);
      window.removeEventListener("focus", check);
    };
  }, [attempt]);

  async function change(login: boolean) {
    if (busy) return;
    ++generation.current;
    setBusy(true);
    warn("");
    const body = login ? JSON.stringify({ token: input.current?.value.trim() }) : undefined;
    if (input.current) input.current.value = "";
    try {
      const res = await request(login
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body }
        : { method: "DELETE" });
      if (login && res.status === 401) {
        warn(t("访问码不正确，请重新输入。", "Check your access code and try again."));
        setState("locked");
        return;
      }
      if (!res.ok && res.status !== 401) throw new Error();
      setState(login ? "checking" : "locked");
      check();
    } catch {
      warn(login
        ? t("未能解锁，请使用本机直连地址重试。", "Could not unlock. Retry from the local address.")
        : t("未确认退出，请重试或关闭本机服务。", "Could not confirm sign-out. Retry or stop the local server."));
      setState("unavailable");
    } finally {
      setBusy(false);
    }
  }

  if (state === "unlocked") return <>
    <div className="mb-3 flex items-center justify-between gap-3">
      <span className="text-ui-label text-ink-2" role="status">{t("本机已解锁", "Local session unlocked")}</span>
      <button type="button" className={buttonClass("secondary", "sm")} disabled={busy} onClick={() => void change(false)}>
        {t("退出解锁", "Lock settings")}
      </button>
    </div>
    {children}
  </>;

  return <section className="card max-w-xl space-y-3 p-5 text-ui-body text-ink-2">
    <h2 className="text-ui-body-lg font-semibold text-ink">{t("个人设置", "Personal settings")}</h2>
    {state === "checking" && <p role="status">{t("正在核对本机会话…", "Checking local session…")}</p>}
    {state === "disabled" && <p role="status">{t(
      "个人写入尚未启用。请在本机服务配置中设置个人地址和随机访问码后重启。公共阅读不受影响。",
      "Personal access is off. Configure the local address and a random access code, then restart. Public reading remains available.",
    )}</p>}
    {state === "unavailable" && <p role="status">{t("暂时无法核对本机会话，请检查访问地址和服务状态。", "Check your local address and server status.")}</p>}
    {state === "locked" && <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void change(true); }}>
      <label className="block font-medium text-ink" htmlFor={id}>{t("本机访问码", "Local access code")}</label>
      <input className="h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-ink focus:border-accent"
        type="password" id={id} ref={input} autoComplete="off" autoCapitalize="none" required maxLength={128} disabled={busy}
        aria-describedby={id + "-hint"} />
      <p id={id + "-hint"} className="text-ui-body-sm">{t(
        "请输入本机服务设置的访问码。解锁有效期 8 小时；重新登录会使上次会话失效。",
        "Use the code set on your computer. Sessions last 8 hours; signing in replaces the previous session.",
      )}</p>
      <button className={buttonClass("primary")} type="submit" disabled={busy}>{t("解锁个人设置", "Unlock settings")}</button>
    </form>}
    {warning && <p role="alert">{warning}</p>}
    {(state === "disabled" || state === "unavailable") && <button type="button" className={buttonClass()} onClick={() => { warn(""); check(); }}>
      {t("重新检查", "Check again")}
    </button>}
  </section>;
}
