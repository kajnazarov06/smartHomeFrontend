import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Cpu, Link2, Plus, UserMinus, Users } from 'lucide-react';
import { useInvitations, useMembers, useRemoveMember } from '../hooks/useHome';
import { describeError } from '../api/client';
import { formatDay } from '../lib/format';
import { plural } from '../lib/lights';
import { useNow } from '../lib/useNow';
import { ConfirmDialog } from '../components/Modal';
import { InvitationList } from '../components/home';
import { Button, EmptyState, ErrorState, Initial, Skeleton } from '../components/ui';
import { useToast } from '../components/Toast';
import { userName } from '../components/AppShell';
import { InviteMember } from './InviteMember';
import { DeviceAccess } from './DeviceAccess';

const TAB = { MEMBERS: 'members', INVITATIONS: 'invitations' };

/** `/home` (owner only): who can use this home, and the links that let new people join. */
export function Home() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === TAB.INVITATIONS ? TAB.INVITATIONS : TAB.MEMBERS;
  const members = useMembers();
  const invitations = useInvitations();
  const [inviting, setInviting] = useState(false);
  const [accessFor, setAccessFor] = useState(null); // member id
  const accessMember = members.data?.find((m) => m.id === accessFor); // gone after removal → the modal closes

  const selectTab = (t) => setParams(t === TAB.MEMBERS ? {} : { tab: t }, { replace: true });
  const invite = () => setInviting(true);

  return (
    <main className="container page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Home</h1>
          <p className="page-sub">People who can use this home&apos;s devices. Only you can see this page.</p>
        </div>
        <Button variant="primary" className="add-btn" onClick={invite}>
          <Plus size={18} aria-hidden="true" />
          <span className="add-btn-label">Invite member</span>
        </Button>
      </div>

      <div className="tabs home-tabs" role="tablist" aria-label="Home">
        {[
          [TAB.MEMBERS, 'Members', members.data?.length],
          [TAB.INVITATIONS, 'Invitations', invitations.data?.length],
        ].map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`panel-${key}`}
            className="tab"
            onClick={() => selectTab(key)}
          >
            {label}
            {count != null && <span className="count num">{count}</span>}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === TAB.MEMBERS ? (
          <MembersList query={members} onInvite={invite} onAccess={(m) => setAccessFor(m.id)} />
        ) : (
          <InvitationsList query={invitations} />
        )}
      </div>

      {inviting && <InviteMember onClose={() => setInviting(false)} />}
      {accessMember && <DeviceAccess member={accessMember} onClose={() => setAccessFor(null)} />}
    </main>
  );
}

function ListSkeleton({ rows }) {
  return (
    <div className="card hlist" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div className="hrow" key={i}>
          <Skeleton width={40} height={40} radius={20} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Skeleton width={160} height={14} />
            <Skeleton width={100} height={12} />
          </div>
        </div>
      ))}
    </div>
  );
}

const sharedCount = (member) => (member.devices ?? []).filter((d) => d.permissions?.length).length;

function MembersList({ query, onInvite, onAccess }) {
  const [removing, setRemoving] = useState(null);
  const remove = useRemoveMember();
  const toast = useToast();
  const now = useNow();

  if (query.isPending) return <ListSkeleton rows={3} />;
  if (query.isError && !query.data) return <ErrorState title="Couldn't load members" error={query.error} onRetry={() => query.refetch()} />;

  if (query.data.length === 0) {
    return (
      <EmptyState
        style={{ padding: '64px 24px' }}
        icon={<Users size={26} aria-hidden="true" />}
        title="No members yet"
        text="Invite someone, then pick which devices they can use."
        action={
          <Button variant="primary" onClick={onInvite}>
            Invite member
          </Button>
        }
      />
    );
  }

  const confirmRemove = () => {
    const name = userName(removing);
    remove.mutate(removing.id, {
      onSuccess: () => {
        setRemoving(null);
        toast.success(`${name} removed and signed out`);
      },
      onError: (err) => {
        setRemoving(null);
        toast.error(`Couldn't remove ${name} — ${describeError(err)}`, { retry: () => setRemoving(removing) });
      },
    });
  };

  return (
    <>
      <div className="card hlist">
        {query.data.map((m) => {
          const name = userName(m);
          const shared = sharedCount(m);
          const sub = [m.username && m.email, m.created_at && `Joined ${formatDay(m.created_at, now)}`].filter(Boolean).join(' · ');
          return (
            <div className="hrow" key={m.id}>
              <Initial name={name} size={40} />
              <div className="hrow-meta">
                <span className="n">{name}</span>
                {sub && <span className="s">{sub}</span>}
              </div>
              <span className={`hrow-devs ${shared ? '' : 'none'}`}>
                <Cpu size={14} aria-hidden="true" />
                {shared ? plural(shared, 'device') : 'No devices yet'}
              </span>
              <div className="hrow-acts">
                <Button variant="secondary" onClick={() => onAccess(m)} aria-label={`Device access for ${name}`}>
                  Device access
                </Button>
                <Button variant="danger-outline" onClick={() => setRemoving(m)} aria-label={`Remove ${name}`}>
                  <span className="hide-m">Remove</span>
                  <UserMinus size={18} className="show-m" aria-hidden="true" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {removing && (
        <ConfirmDialog
          destructive
          title={`Remove ${userName(removing)}?`}
          icon={<UserMinus size={22} />}
          confirmLabel="Remove member"
          loading={remove.isPending}
          onCancel={() => setRemoving(null)}
          onConfirm={confirmRemove}
        >
          <p>They&apos;ll be signed out and lose access to every device.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

function InvitationsList({ query }) {
  if (query.isPending) return <ListSkeleton rows={2} />;
  if (query.isError && !query.data) return <ErrorState title="Couldn't load invitations" error={query.error} onRetry={() => query.refetch()} />;

  return (
    <>
      <div className="card hlist">
        {query.data.length === 0 ? (
          <div className="hlist-empty">
            <Link2 size={18} aria-hidden="true" />
            No pending invitations.
          </div>
        ) : (
          <InvitationList invitations={query.data} />
        )}
      </div>
      <p className="hint home-note">
        Links work once and expire 24 hours after you create them. A link can&apos;t be shown again after it&apos;s
        created.
      </p>
    </>
  );
}
