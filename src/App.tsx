import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes } from "react-router-dom";
import { BarChart3, CalendarRange, Cloud, Flower2, HardDrive, Map, PanelLeftClose, PanelLeftOpen, MessageSquareText, Sprout, Tractor, TriangleAlert, User } from "lucide-react";
import { useStore } from "./lib/store";
import { useCopilot } from "./lib/copilotStore";
import Copilot from "./components/Copilot";

const ExplorePage = lazy(() => import("./pages/ExplorePage"));
const FarmPage = lazy(() => import("./pages/FarmPage"));
const SimulationPage = lazy(() => import("./pages/SimulationPage"));
const AssociationsPage = lazy(() => import("./pages/AssociationsPage"));
const ProjectPage = lazy(() => import("./pages/ProjectPage"));
const TrackingPage = lazy(() => import("./pages/TrackingPage"));
const AccountPage = lazy(() => import("./pages/AccountPage"));

const RAIL_KEY = "terra.rail";

function Loading() {
  return <div className="page row" style={{ justifyContent: "center" }}><span className="loader" /></div>;
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#193B2D" />
      <path d="M9 22.5c3.2-7.6 9.6-10.6 14-11-0.8 6.4-5.6 11.6-14 11z" fill="#F6F5EC" />
      <path d="M9 22.5l8.4-7.2" stroke="#193B2D" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function Item({ to, icon: Icon, label, count, end }: { to: string; icon: typeof Map; label: string; count?: number; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className="rail-item" title={label} aria-label={count ? `${label} (${count})` : label}>
      <Icon size={17} strokeWidth={1.75} />
      <span className="label">{label}</span>
      {count ? <span className="count">{count}</span> : null}
    </NavLink>
  );
}

export default function App() {
  const { ready, init, repo, session, syncError, parcels } = useStore();
  const copilotOpen = useCopilot((s) => s.open);
  const toggleCopilot = useCopilot((s) => s.toggle);
  const [railPreference, setRailPreference] = useState(() => localStorage.getItem(RAIL_KEY));
  const collapsed = railPreference == null ? parcels.length === 0 : railPreference === "1";
  useEffect(() => {
    void init();
  }, [init]);
  useEffect(() => {
    if (railPreference != null) localStorage.setItem(RAIL_KEY, railPreference);
  }, [railPreference]);

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <div className={`app${collapsed ? " rail-collapsed" : ""}`}>
        <nav className="rail" aria-label="Navigation principale">
          <Link to="/" className="brand" aria-label="TERRA, accueil">
            <Logo />
            <b>TERRA</b>
          </Link>
          <Item to="/" end icon={Map} label="Carte" />
          <Item to="/exploitation" icon={Tractor} label="Mes parcelles" count={parcels.length} />
          <Item to="/simulation" icon={Sprout} label="Plan de cultures" />
          <Item to="/culture-mixte" icon={Flower2} label="Cultures associées" />
          <Item to="/projet" icon={CalendarRange} label="Projet" />
          <Item to="/suivi" icon={BarChart3} label="Suivi" />
          <span className="spacer" />
          <button className={`rail-item${copilotOpen ? " active" : ""}`} onClick={() => toggleCopilot()} title="Assistant" aria-label="Assistant" aria-expanded={copilotOpen}>
            <MessageSquareText size={17} strokeWidth={1.75} />
            <span className="label">Assistant</span>
          </button>
          {syncError && (
            <span className="rail-item sync-err" title={syncError}>
              <TriangleAlert size={17} strokeWidth={1.75} />
              <span className="label">Synchronisation interrompue</span>
            </span>
          )}
          <div className="rail-foot">
            <NavLink to="/compte" className="account" title={session?.user.email ?? "Mon compte"} aria-label="Mon compte">
              <span className="avatar">{session?.user.email ? session.user.email[0].toUpperCase() : <User size={14} strokeWidth={2} />}</span>
              <span className="account-label">Compte</span>
              <span className="meta">
                <b>{session?.user.email ?? "Mon compte"}</b>
                <span>
                  {repo.kind === "cloud" ? <Cloud size={11} /> : <HardDrive size={11} />}
                  {repo.kind === "cloud" ? "Synchronisé" : "Sur cet appareil"}
                </span>
              </span>
            </NavLink>
            <span className="spacer" />
            <button className="btn ghost icon sm collapse" onClick={() => setRailPreference(collapsed ? "0" : "1")} aria-expanded={!collapsed} title={collapsed ? "Déplier le menu" : "Replier le menu"} aria-label={collapsed ? "Déplier le menu" : "Replier le menu"}>
              {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>
        </nav>
        <main className="main">
          {!ready ? (
            <Loading />
          ) : (
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/" element={<ExplorePage />} />
                <Route path="/exploitation" element={<FarmPage />} />
                <Route path="/simulation" element={<SimulationPage />} />
                <Route path="/culture-mixte" element={<AssociationsPage />} />
                <Route path="/projet" element={<ProjectPage />} />
                <Route path="/suivi" element={<TrackingPage />} />
                <Route path="/compte" element={<AccountPage />} />
                <Route path="*" element={<div className="page"><div className="empty">Cette page n&apos;existe pas. <Link to="/">Retour à la carte</Link></div></div>} />
              </Routes>
            </Suspense>
          )}
        </main>
        <Copilot />
      </div>
    </BrowserRouter>
  );
}
