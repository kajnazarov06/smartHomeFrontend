import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { useRevokeInvitation } from '../hooks/useHome';
import { timeLeft } from '../lib/format';
import { useNow } from '../lib/useNow';
import { useToastMutate } from './Toast';
import { Button } from './ui';

const SOON_MS = 3 * 3600 * 1000; // under 3 h left reads in the warning colour

/**
 * Pending invitation links with Revoke (inline confirm). The revoke mutation lives here, not in a row: the row
 * leaves at once (optimistic) and would drop the error toast.
 */
export function InvitationList({ invitations, compact = false }) {
  const revoke = useRevokeInvitation();
  const run = useToastMutate();
  const [confirming, setConfirming] = useState(null);
  const now = useNow();

  return invitations.map((inv) => {
    const label = inv.label || 'No label';
    const left = timeLeft(inv.expires_at, now);
    const soon = new Date(inv.expires_at).getTime() - now < SOON_MS;
    return (
      <div className={`hrow irow ${compact ? 'compact' : ''}`} key={inv.id}>
        {!compact && (
          <span className="hrow-icon" aria-hidden="true">
            <Link2 size={18} />
          </span>
        )}
        <div className="hrow-meta">
          <span className="n">{label}</span>
          <span className={`s num ${soon ? 'warn' : ''}`}>{left ? `Expires in ${left}` : 'Expired'}</span>
        </div>
        {confirming === inv.id ? (
          <div className="hrow-acts" role="group" aria-label="Confirm revoke">
            <span className="confirm-text">
              {compact ? 'Revoke this link?' : 'Revoke this link? It stops working right away.'}
            </span>
            <Button className="btn-sm" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              className="btn-sm"
              autoFocus
              onClick={() => {
                setConfirming(null);
                run(revoke, inv.id, { action: 'revoke the link', success: 'Invitation revoked' });
              }}
            >
              Revoke
            </Button>
          </div>
        ) : (
          <div className="hrow-acts">
            <Button variant="danger-outline" className="btn-sm" onClick={() => setConfirming(inv.id)} aria-label={`Revoke ${label}`}>
              Revoke
            </Button>
          </div>
        )}
      </div>
    );
  });
}
