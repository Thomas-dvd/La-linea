import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, NavLink, Route, Routes, Link } from "react-router-dom";
import { BarChart3, Cloud, Flower2, HardDrive, Map, Sprout, Tractor, User } from "lucide-react";
import { useStore } from "./lib/store";
import Copilot from "./components/Copilot";

const ExplorePage = lazy(() => import("./pages/ExplorePage"));
const FarmPage = lazy(() => import("./pages/FarmPage"));
const SimulationPage = lazy(() => import("./pages/SimulationPage"));
const AssociationsPage = lazy(() => import("./pages/AssociationsPage"));
const TrackingPage = lazy(() => import("./pages/TrackingPage"));
const AccountPage = lazy(() => import("./pages/AccountPage"));

function Loading() {
  return <div className="page row" style={{ justifyContent: "center" }}><span className="loader" /></div>;
}

export default function App() {
  const { ready, init, repo, session, syncError } = useStore();
  useEffect(() => {
    void init();
  }, [init]);

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <div className="app">
        <aside className="sidebar">
          <Link to="/" className="brand" aria-label="TERRA, accueil">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="9" fill="#19170F" /><path d="M9 22.5c3.2-7.6 9.6-10.6 14-11-0.8 6.4-5.6 11.6-14 11z" fill="#1DA57C" /><path d="M9 22.5l8.4-7.2" stroke="#19170F" strokeWidth="1.5" strokeLinecap="round" /></svg>
            <span>
              <div className="brand-name">TERRA</div>
              <div className="brand-sub">par Helix</div>
            </span>
          </Link>
          <nav className="nav" aria-label="Navigation principale">
            <NavLink to="/" end><Map size={17} strokeWidth={1.75} /> Carte</NavLink>
            <NavLink to="/exploitation"><Tractor size={17} strokeWidth={1.75} /> Mes parcelles</NavLink>
            <div className="nav-label">Décider</div>
            <NavLink to="/simulation"><Sprout size={17} strokeWidth={1.75} /> Simulation</NavLink>
            <NavLink to="/culture-mixte"><Flower2 size={17} strokeWidth={1.75} /> Cultures associées</NavLink>
            <div className="nav-label">Suivre</div>
            <NavLink to="/suivi"><BarChart3 size={17} strokeWidth={1.75} /> Résultats</NavLink>
          </nav>
          <span className="spacer" />
          {syncError && <span className="pill err" title={syncError}>Synchronisation interrompue</span>}
          <NavLink to="/compte" className="account-chip">
            <span className="avatar">{session?.user.email ? session.user.email[0].toUpperCase() : <User size={15} strokeWidth={1.75} />}</span>
            <span className="meta">
              <b>{session?.user.email ?? "Mon compte"}</b>
              <span className="row" style={{ gap: 5 }}>
                {repo.kind === "cloud" ? <Cloud size={12} /> : <HardDrive size={12} />}
                {repo.kind === "cloud" ? "Synchronisé" : "Sur cet appareil"}
              </span>
            </span>
          </NavLink>
          <div className="sidebar-foot">Données ouvertes IGN, ISRIC, NASA</div>
        </aside>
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
