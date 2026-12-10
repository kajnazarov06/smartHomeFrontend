import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Plus, Share2 } from 'lucide-react';
import { useIsOwner } from '../hooks/useAuth';
import { useDevices } from '../hooks/useDevices';
import { useBoardLights } from '../hooks/useLights';
import { isSwitchBoard, plural } from '../lib/lights';
import { LightsCard, LightsCardSkeleton } from '../components/lights';
import { DeviceCard, DeviceGridSkeleton } from '../components/device';
import { EmptyState, ErrorState } from '../components/ui';

export function Dashboard() {
  const { data: devices, isPending, isError, error, refetch } = useDevices();
  const owner = useIsOwner();
  const location = useLocation();
  const navigate = useNavigate();
  const [highlight, setHighlight] = useState(location.state?.highlight ?? null);

  // A just-added device stays highlighted for a few seconds.
  useEffect(() => {
    if (location.state?.highlight) {
      setHighlight(location.state.highlight);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);
  useEffect(() => {
    if (!highlight) return undefined;
    const t = setTimeout(() => setHighlight(null), 8000);
    return () => clearTimeout(t);
  }, [highlight]);

  // Switch boards don't get cards: their lights share one Lights card.
  const { boards, lights, query: lightsQ } = useBoardLights(devices);
  const others = devices?.filter((d) => !isSwitchBoard(d)) ?? [];
  const online = others.filter((d) => d.online).length;
  const summary = [
    others.length > 0 && `${plural(others.length, 'device')} · ${online} online`,
    boards.length > 0 && lightsQ.data && `${plural(lights.length, 'light')} on ${plural(boards.length, 'switch board')}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <main className="container page">
      <div className="page-head">
        <div>
          <h1 className="page-title">My devices</h1>
          {summary && <p className="page-sub">{summary}</p>}
        </div>
        {owner && (!devices || devices.length > 0) && (
          <Link to="/devices/add" className="btn btn-primary add-btn">
            <Plus size={18} aria-hidden="true" />
            <span className="add-btn-label">Add device</span>
          </Link>
        )}
      </div>

      {isPending ? (
        <DeviceGridSkeleton />
      ) : isError && !devices ? (
        <ErrorState title="Couldn't load your devices" error={error} onRetry={() => refetch()} />
      ) : devices.length === 0 ? (
        owner ? <EmptyDashboard /> : <NothingShared />
      ) : (
        <div className="grid">
          {boards.length > 0 && (lightsQ.data ? <LightsCard lights={lights} /> : lightsQ.isError ? null : <LightsCardSkeleton />)}
          {others.map((d) => (
            <DeviceCard key={d.id} device={d} highlighted={d.id === highlight} />
          ))}
        </div>
      )}

      <Outlet />
    </main>
  );
}

/** A member before the owner has shared anything. Live: the `.device.permissions` push brings devices in. */
function NothingShared() {
  return (
    <EmptyState
      style={{ padding: '72px 24px' }}
      icon={<Share2 size={26} aria-hidden="true" />}
      title="The owner hasn't shared any devices with you yet."
      text="This page updates when they do."
    />
  );
}

function EmptyDashboard() {
  return (
    <EmptyState
      style={{ padding: '72px 24px' }}
      media={<EmptyClockArt />}
      title="No devices yet"
      text="Add a clock or a smart switch on your home Wi-Fi to see it here."
      action={
        <Link to="/devices/add" className="btn btn-primary">
          <Plus size={18} aria-hidden="true" />
          Add your first device
        </Link>
      }
    />
  );
}

function EmptyClockArt() {
  return (
    <svg width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden="true">
        <circle cx="48" cy="50" r="34" stroke="var(--muted-fill)" strokeWidth="2.5" />
        <circle cx="48" cy="50" r="27" stroke="var(--border)" strokeWidth="1.5" />
        <path d="M48 32v18l11 7" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M22 18 14 26M74 18l8 8" stroke="var(--muted-fill)" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="48" cy="50" r="3" fill="var(--accent)" />
    </svg>
  );
}
