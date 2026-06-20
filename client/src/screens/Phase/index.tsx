import { useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import type { TripNode, TripPhase } from '@trip-engine/shared';
import { useTripStore } from '../../store/tripStore';
import { DestinationHero } from '../../components/visuals/DestinationHero';
import { FlightCard } from '../../components/visuals/FlightCard';
import { HotelCard } from '../../components/visuals/HotelCard';
import { ActivityCard } from '../../components/visuals/ActivityCard';
import { PrepChecklistItem } from '../../components/visuals/PrepChecklistItem';
import { SharedTicketRow } from '../../components/visuals/TicketShare';
import { PlanCheckList } from '../../components/visuals/PlanCheckList';
import { ImmigrationCard } from '../../components/visuals/ImmigrationCard';
import { flightDayStatus, hotelDayStatus } from '../../services/dayOfStatus';
import styles from './Phase.module.css';

// Phase summary screen for Plan / Prep / Travel / Departure tabs.
// Renders trip-level logistics as visual cards (destination hero, flight,
// hotel) plus the relevant nodes for that phase as ActivityCards.
export function PhaseScreen({ phaseFromRoute }: { phaseFromRoute: TripPhase }) {
  const activeTrip = useTripStore(s => s.activeTrip);
  const refreshActive = useTripStore(s => s.refreshActive);
  const phaseInfo = useTripStore(s => s.phase);
  const nodes = useTripStore(s => s.nodes);
  const openActivitySheet = useTripStore(s => s.openActivitySheet);
  const setNodeStatus = useTripStore(s => s.setNodeStatus);
  const shareTicket = useTripStore(s => s.shareTicket);
  const location = useLocation();

  useEffect(() => {
    if (!activeTrip) return;
    refreshActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrip?.id, location.key]);

  const relevantNodes = useMemo(() => pickNodesForPhase(nodes, phaseFromRoute), [nodes, phaseFromRoute]);
  const phasePrompts = phaseInfo?.prompts ?? [];

  if (!activeTrip) {
    return (
      <div className={styles.empty}>
        <div className={styles.emptyEmoji}>✈️</div>
        <p>No trip yet.</p>
        <p className={styles.hint}>Start one in <strong>Chat</strong>.</p>
      </div>
    );
  }

  const labels = PHASE_TITLES[phaseFromRoute];

  // Day-of placeholders (gate, delay, check-in times) only surface on the
  // Travel phase. See services/dayOfStatus — these are deterministic dummies,
  // not a live feed.
  const isTravelDay = phaseFromRoute === 'travel';
  const flightStatus = isTravelDay ? flightDayStatus(activeTrip) : null;
  const hotelStatus = isTravelDay ? hotelDayStatus(activeTrip) : null;

  // On the prep screen, the flight/hotel card collapses to a "Shared ✓" row
  // once the booking document is on hand (uploaded here or shared earlier in
  // chat). Until then, the card carries a prompt to upload it for travel day.
  const isPrep = phaseFromRoute === 'prep';

  return (
    <div className={styles.screen}>
      <DestinationHero trip={activeTrip} />

      <div className={styles.intro}>
        <div className={styles.eyebrow}>{labels.eyebrow}</div>
        <h2 className={styles.title}>{labels.title}</h2>
        <p className={styles.sub}>{labels.sub}</p>
      </div>

      <section className={styles.section}>
        <div className={styles.sectionLabel}>FLIGHT</div>
        {isPrep && activeTrip.flightTicketShared ? (
          <SharedTicketRow icon="✈" label="Flight ticket" fileUrl={activeTrip.flightTicketUrl} />
        ) : (
          <FlightCard
            trip={activeTrip}
            dayStatus={flightStatus}
            onShareTicket={
              isPrep ? dataUrl => shareTicket(activeTrip.id, 'flight', dataUrl) : undefined
            }
          />
        )}
      </section>

      {isTravelDay && (
        <section className={styles.section}>
          <div className={styles.sectionLabel}>IMMIGRATION & ARRIVAL</div>
          <ImmigrationCard
            check={(activeTrip.planChecks ?? []).find(c => c.kind === 'immigration')}
          />
        </section>
      )}

      <section className={styles.section}>
        <div className={styles.sectionLabel}>STAY</div>
        {isPrep && activeTrip.hotelBookingShared ? (
          <SharedTicketRow icon="🏨" label="Hotel booking" fileUrl={activeTrip.hotelBookingUrl} />
        ) : (
          <HotelCard
            trip={activeTrip}
            dayStatus={hotelStatus}
            onShareTicket={
              isPrep ? dataUrl => shareTicket(activeTrip.id, 'hotel', dataUrl) : undefined
            }
          />
        )}
      </section>

      {phaseFromRoute === 'plan' && (() => {
        const briefing = (activeTrip.planChecks ?? []).filter(
          c =>
            c.kind !== 'flights' &&
            c.kind !== 'hotels' &&
            c.kind !== 'immigration' &&
            c.kind !== 'prep_checklist'
        );
        if (briefing.length === 0) return null;
        return (
          <section className={styles.section}>
            <div className={styles.sectionLabel}>BRIEFING</div>
            <PlanCheckList checks={briefing} />
          </section>
        );
      })()}

      {phasePrompts.length > 0 && (
        <section className={styles.section}>
          <div className={styles.sectionLabel}>STILL TO DECIDE</div>
          <ul className={styles.prompts}>
            {phasePrompts.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.section}>
        <div className={styles.sectionLabel}>{labels.nodesLabel}</div>
        {relevantNodes.length === 0 ? (
          <div className={styles.emptyNodes}>{labels.emptyNodes}</div>
        ) : phaseFromRoute === 'plan' || phaseFromRoute === 'prep' ? (
          <PrepGroupedList
            nodes={relevantNodes}
            onSetStatus={(nodeId, status) => setNodeStatus(activeTrip.id, nodeId, status)}
          />
        ) : (
          <div className={styles.cardList}>
            {relevantNodes.map(n => (
              <ActivityCard key={n.id} node={n} onClick={() => openActivitySheet(n)} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const PREP_CATEGORIES: Array<{ key: string; label: string }> = [
  { key: 'documents', label: 'Documents' },
  { key: 'medicines', label: 'Medicines' },
  { key: 'electronics', label: 'Electronics' },
  { key: 'clothing', label: 'Clothing' },
  { key: 'money', label: 'Money' },
  { key: 'connectivity', label: 'Connectivity' },
];

function PrepGroupedList({
  nodes,
  onSetStatus,
}: {
  nodes: TripNode[];
  onSetStatus: (nodeId: string, status: TripNode['status']) => void;
}) {
  // Bucket prep nodes by their cat:* tag. Anything without a category goes
  // into "Other" so user-added prep tasks still surface.
  const buckets = new Map<string, TripNode[]>();
  for (const cat of PREP_CATEGORIES) buckets.set(cat.key, []);
  buckets.set('other', []);

  for (const node of nodes) {
    const catTag = node.tags?.find(t => t.startsWith('cat:'));
    const cat = catTag ? catTag.slice(4) : 'other';
    const list = buckets.get(cat) ?? buckets.get('other')!;
    list.push(node);
  }

  const groups = [
    ...PREP_CATEGORIES.map(c => ({ ...c, nodes: buckets.get(c.key) ?? [] })),
    { key: 'other', label: 'Other', nodes: buckets.get('other') ?? [] },
  ].filter(g => g.nodes.length > 0);

  return (
    <div className={styles.prepGroups}>
      {groups.map(group => (
        <div key={group.key} className={styles.prepGroup}>
          <div className={styles.prepGroupLabel}>{group.label}</div>
          <div className={styles.checklist}>
            {group.nodes.map(n => (
              <PrepChecklistItem
                key={n.id}
                node={n}
                // Tap again to clear back to pending.
                onDone={() => onSetStatus(n.id, n.status === 'done' ? 'pending' : 'done')}
                onSkip={() => onSetStatus(n.id, n.status === 'skipped' ? 'pending' : 'skipped')}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function pickNodesForPhase(allNodes: TripNode[], phase: TripPhase): TripNode[] {
  switch (phase) {
    case 'plan':
    case 'prep':
      return allNodes.filter(n => n.dayIndex === -1 || n.type === 'prep');
    case 'travel':
      return allNodes.filter(n => n.dayIndex === 0 && (n.type === 'travel' || n.tags?.includes('travel-day')));
    case 'departure':
      return allNodes.filter(n => n.tags?.includes('departure'));
    default:
      return [];
  }
}

const PHASE_TITLES: Record<TripPhase, {
  eyebrow: string;
  title: string;
  sub: string;
  nodesLabel: string;
  emptyNodes: string;
}> = {
  plan: {
    eyebrow: 'PLAN',
    title: 'Lock in the basics',
    sub: 'Destination, dates, flights, and stay first. Tell chat anything that changes.',
    nodesLabel: 'PREP TASKS',
    emptyNodes: 'Prep tasks will appear closer to the trip.',
  },
  prep: {
    eyebrow: 'PREP',
    title: 'Get ready',
    sub: 'Pack, confirm bookings, sort documents.',
    nodesLabel: 'CHECKLIST',
    emptyNodes: 'No prep tasks yet.',
  },
  travel: {
    eyebrow: 'TRAVEL',
    title: 'Travel day',
    sub: 'Airport, flight, arrival, transit, check-in.',
    nodesLabel: 'TRAVEL DAY',
    emptyNodes: 'Travel-day sequence appears here on the day of departure.',
  },
  day: {
    eyebrow: 'DAY',
    title: 'Today',
    sub: 'Active execution.',
    nodesLabel: 'TODAY',
    emptyNodes: 'No activities planned for today yet.',
  },
  departure: {
    eyebrow: 'DEPARTURE',
    title: 'Heading home',
    sub: 'Checkout, airport return, return flight, home arrival.',
    nodesLabel: 'DEPARTURE DAY',
    emptyNodes: 'Departure-day sequence appears on the last day.',
  },
};
