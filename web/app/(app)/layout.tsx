// The app frame (L-frame: sidebar, top bar, ticker, phone tab bar) for every route except /welcome.
import { Sidebar } from "@/components/nav/Sidebar";
import { TopBar } from "@/components/nav/TopBar";
import { MobileNav } from "@/components/nav/MobileNav";
import { TopTicker } from "@/components/nav/TopTicker";
import { OwnerCookie } from "@/components/OwnerCookie";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ons-shell overflow-hidden">
      <OwnerCookie />
      <div className="ons-app">
        <Sidebar />
        <TopBar />
        <main className="ons-sheet-main">
          <TopTicker />
          <div className="flex-1 overflow-y-auto ons-scroll">{children}</div>
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
