import { useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Cpu, Link2, LogOut, Users } from 'lucide-react';
import { useLogout, useUser } from '../hooks/useAuth';
import { isOwner } from '../lib/permissions';
import { useRealtime } from '../hooks/useRealtime';
import { qk } from '../hooks/keys';
import { useConnection } from '../lib/connection';
import { useDismiss } from '../lib/useDismiss';
import { useToast } from './Toast';
import { BrandName, Initial, RoleBadge, Spinner } from './ui';

export function AppShell() {
  const { data: user } = useUser();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useRealtime(user?.id, {
    onAlarmRinging: ({ device_id }) => {
      const name = qc.getQueryData(qk.devices)?.find((d) => d.id === device_id)?.name ?? 'Your clock';
      toast.info(`${name}: alarm ringing`);
    },
    // The owner stopped sharing a device: leave its page (it would 404 now) and say why it's gone.
    onAccessLost: (device) => {
      if (pathname === `/devices/${device.id}`) navigate('/', { replace: true });
      if (device.name) toast.info(`You no longer have access to ${device.name}.`);
    },
  });

  // Device detail and Lights have their own app bar on phones (back · title · action), so the global bar
  // steps aside there.
  const detail = useMatch('/devices/:id');
  const lights = useMatch('/lights');
  const ownBar = (!!detail && detail.params.id !== 'add') || !!lights;

  return (
    <>
      <TopBar user={user} hideOnPhone={ownBar} />
      <ConnectionBanner flush={ownBar} />
      <Outlet />
    </>
  );
}

function TopBar({ user, hideOnPhone }) {
  return (
    <header className={`topbar ${hideOnPhone ? 'hide-m' : ''}`}>
      <div className="container">
        <div className="topbar-left">
          <Link to="/" className="brand">
            <BrandName />
          </Link>
          {isOwner(user) && (
            <nav className="topnav hide-m" aria-label="Main">
              <NavLink to="/" end className="topnav-link">
                Devices
              </NavLink>
              <NavLink to="/home" className="topnav-link">
                Home
              </NavLink>
            </nav>
          )}
        </div>
        {user && <UserMenu user={user} />}
      </div>
    </header>
  );
}

export const userName = (user) => user?.username || user?.email || 'Account';

function UserMenu({ user }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const logout = useLogout();
  const navigate = useNavigate();
  const who = userName(user);
  const owner = isOwner(user);
  const go = (to) => {
    setOpen(false);
    navigate(to);
  };

  useDismiss(ref, open, (reason) => {
    setOpen(false);
    if (reason === 'escape') ref.current?.querySelector('button')?.focus();
  });

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="usermenu-btn"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Initial name={who} />
        <span className="who">{who}</span>
        <span className="hide-m">
          <RoleBadge role={user.role} />
        </span>
        <ChevronDown className="chev" size={16} color="var(--text-2)" aria-hidden="true" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head">
            <strong title={who}>
              <span className="menu-who">{who}</span> <RoleBadge role={user.role} />
            </strong>
            <span className="muted">{owner ? 'Owner of this home' : user.role ? 'Member of this home' : 'Signed in'}</span>
          </div>
          <button type="button" role="menuitem" className="menuitem" autoFocus onClick={() => go('/')}>
            <Cpu size={16} aria-hidden="true" />
            My devices
          </button>
          {owner && (
            <>
              <div className="menu-sect">Home</div>
              <button type="button" role="menuitem" className="menuitem" onClick={() => go('/home')}>
                <Users size={16} aria-hidden="true" />
                Members
              </button>
              <button type="button" role="menuitem" className="menuitem" onClick={() => go('/home?tab=invitations')}>
                <Link2 size={16} aria-hidden="true" />
                Invitations
              </button>
            </>
          )}
          <div className="menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="menuitem"
            onClick={() =>
              logout.mutate(undefined, {
                onSettled: () => navigate('/login', { replace: true }),
              })
            }
          >
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function ConnectionBanner({ flush = false }) {
  const { server } = useConnection();
  if (server) return null;
  return (
    <div className={`conn-banner ${flush ? 'flush-m' : ''}`} role="alert">
      <Spinner />
      Can&apos;t reach the local server. Reconnecting…
    </div>
  );
}
