"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { OnsIcon, GlobeMark } from "@/components/ui/icons";
import { NAV, isActive } from "@/lib/nav";

// NAV and isActive moved to web/lib/nav.ts (core menu + plug entries); re-exported for existing imports.
export { NAV, isActive };

/** The group and label for the current route, for the breadcrumb. */
export function routeLabel(path: string): { group: string; label: string } {
  let group = "";
  for (const item of NAV) {
    if (item.kind === "section") { group = item.label; continue; }
    if (isActive(path, item.href)) return { group, label: item.label };
  }
  return { group: "", label: "" };
}

export function Sidebar() {
  const path = usePathname();

  return (
    <aside className="ons-sidebar bg-frame flex flex-col overflow-hidden">
      <Link href="/week" className="flex items-center gap-[10px] px-5 no-underline text-hue" style={{ height: 48, flex: "none" }}>
        <GlobeMark size={24} stroke="currentColor" sw={1.5} />
        <span className="ons-brand-name font-semibold text-ink" style={{ fontSize: 15 }}>ONS</span>
      </Link>

      <nav aria-label="Main" className="flex-1 overflow-y-auto ons-scroll" style={{ padding: "4px 12px 16px" }}>
        {NAV.map((item, i) => {
          if (item.kind === "section") {
            return (
              <div key={i} className="ons-navsec text-muted" style={{ fontSize: 12, padding: "16px 10px 4px" }}>
                {item.label}
              </div>
            );
          }
          const active = isActive(path, item.href);
          const iconColor = active ? "var(--hue)" : item.area ? `var(--${item.area}-mark)` : "var(--icon)";
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="flex items-center gap-[10px] no-underline hover:bg-[var(--hover)]"
              style={{
                height: 32,
                marginBottom: 2,
                padding: "0 10px",
                borderRadius: 6,
                fontSize: 14,
                color: active ? "var(--ink)" : "var(--ink-2)",
                background: active ? "var(--active)" : undefined,
                fontWeight: active ? 500 : 400,
              }}
            >
              <span className="flex" style={{ color: iconColor }}>
                <OnsIcon name={item.icon} size={16} stroke={1.5} />
              </span>
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
