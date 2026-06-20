import { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { HomeScreen } from './screens/Home';
import { TimelineScreen } from './screens/Timeline';
import { TripsScreen } from './screens/Trips';
import { ProfileScreen } from './screens/Profile';
import { ChatScreen } from './screens/Chat';
import { PhaseScreen } from './screens/Phase';
import { UnplannedScreen } from './screens/Unplanned';
import { BottomNav } from './components/BottomNav';
import { ChatFab } from './components/ChatFab';
import { ChatSheet } from './components/ChatSheet';
import { VoiceModal } from './components/VoiceModal';
import { CantDoModal } from './components/CantDoModal';
import { ActivitySheet } from './components/ActivitySheet';
import { Sidebar } from './components/Sidebar';
import { useTripStore } from './store/tripStore';
import styles from './App.module.css';

export default function App() {
  const {
    voiceOpen,
    cantDoNodeId,
    activeNodeSheet,
    activeTrip,
    loadTrips,
    openSidebar,
    chatSheetOpen,
    closeChatSheet,
  } = useTripStore();

  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    loadTrips();
  }, [loadTrips]);

  // Default landing: go to the plan route.
  useEffect(() => {
    if (location.pathname === '/') {
      navigate('/phase/plan', { replace: true });
    }
  }, [location.pathname, navigate]);

  // If the user navigates anywhere via the bottom nav while the sheet is up,
  // close it — the sheet is meant for inline chat, not a persistent overlay.
  useEffect(() => {
    if (chatSheetOpen) closeChatSheet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  return (
    <div className={styles.app}>
      <Sidebar />

      <div className={styles.main}>
        {/* Mobile-only top bar — sidebar trigger + title */}
        <header className={styles.topbar}>
          <button
            className={styles.menuBtn}
            aria-label="Menu"
            onClick={openSidebar}
          >
            <MenuIcon />
          </button>
          <div className={styles.topTitle}>
            {activeTrip ? (activeTrip.destination ?? 'Untitled trip') : 'Trip Engine'}
          </div>
          <div className={styles.topSpacer} />
        </header>

        {/* Desktop-only top bar — content title + slot for actions */}
        <header className={styles.desktopTopbar}>
          <div className={styles.desktopTitle}>
            {activeTrip ? (activeTrip.destination ?? 'Untitled trip') : 'Trip Engine'}
          </div>
        </header>

        <main className={styles.content}>
          <Routes>
            <Route path="/" element={<Navigate to="/phase/plan" replace />} />
            <Route path="/chat" element={<ChatScreen />} />
            <Route path="/phase/plan" element={<PhaseScreen phaseFromRoute="plan" />} />
            <Route path="/phase/prep" element={<PhaseScreen phaseFromRoute="prep" />} />
            <Route path="/phase/travel" element={<PhaseScreen phaseFromRoute="travel" />} />
            <Route path="/phase/trip" element={<TimelineScreen />} />
            <Route path="/phase/day/:day" element={<TimelineScreen />} />
            <Route path="/phase/departure" element={<PhaseScreen phaseFromRoute="departure" />} />
            <Route path="/phase/unplanned" element={<UnplannedScreen />} />
            <Route path="/home" element={<HomeScreen />} />
            <Route path="/timeline" element={<TimelineScreen />} />
            <Route path="/trips" element={<TripsScreen />} />
            <Route path="/profile" element={<ProfileScreen />} />
            <Route path="*" element={<Navigate to="/phase/plan" replace />} />
          </Routes>
        </main>

        <ChatFab />
        <BottomNav />
      </div>

      <ChatSheet />
      {voiceOpen && <VoiceModal />}
      {cantDoNodeId && <CantDoModal />}
      {activeNodeSheet && <ActivitySheet />}
    </div>
  );
}

const MenuIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="4" y1="7" x2="20" y2="7" />
    <line x1="4" y1="13" x2="20" y2="13" />
    <line x1="4" y1="19" x2="14" y2="19" />
  </svg>
);
