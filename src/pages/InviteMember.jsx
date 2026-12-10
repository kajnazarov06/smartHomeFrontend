import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { useCreateInvitation, useInvitations } from '../hooks/useHome';
import { describeError, fieldErrors } from '../api/client';
import { Modal } from '../components/Modal';
import { InvitationList } from '../components/home';
import { Banner, Button, TextField } from '../components/ui';

const LABEL_MAX = 60;

/**
 * Copies `text`. The Clipboard API needs a secure context, which a LAN address (`http://192.168…`) isn't, so
 * fall back to selecting the field and `execCommand('copy')`.
 */
async function copyText(text, input) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    input?.select();
    return document.execCommand?.('copy') ?? false;
  }
}

/** Invite member: create a one-time link, show it once to copy, and list the links still pending. */
export function InviteMember({ onClose }) {
  const create = useCreateInvitation();
  const invitations = useInvitations();
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState(null); // {url, label}
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const linkRef = useRef(null);

  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  const submit = (e) => {
    e.preventDefault();
    setError(null);
    const trimmed = label.trim();
    create.mutate(trimmed || undefined, {
      onSuccess: (inv) => setCreated({ url: inv.url, label: trimmed }),
      onError: (err) => setError(fieldErrors(err).label || describeError(err, "Couldn't create the link")),
    });
  };

  const copy = async () => {
    const ok = await copyText(created.url, linkRef.current);
    if (ok) setCopied(true);
    else linkRef.current?.select(); // the link is selected: the user can copy it by hand
  };

  const again = () => {
    setCreated(null);
    setLabel('');
    setCopied(false);
    create.reset();
  };

  const pending = invitations.data ?? [];

  return (
    <Modal title="Invite member" onClose={create.isPending ? undefined : onClose} className="invite-modal" cancelText="Close">
      <div className="modal-body">
        {created ? (
          <>
            <div className="invite-done">
              <span className="invite-done-icon">
                <Check size={16} strokeWidth={3} aria-hidden="true" />
              </span>
              {created.label ? `Link created for ${created.label}` : 'Link created'}
            </div>
            <div className="field">
              <label htmlFor="im-link" className="label">
                Invitation link
              </label>
              <div className="copy-row">
                <input id="im-link" ref={linkRef} className="input num" readOnly value={created.url} onFocus={(e) => e.target.select()} />
                <Button variant={copied ? 'secondary' : 'primary'} onClick={copy} aria-live="polite" data-autofocus>
                  {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
            <div className="invite-note" role="note">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>Copy it now: this link can&apos;t be shown again. Works once, expires in 24 h.</span>
            </div>
            <div className="invite-actions">
              <Button onClick={again}>Create another</Button>
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="invite-form">
            <p className="muted">
              Create a one-time link and send it to the person you want to add. After they join, you choose which
              devices they can use.
            </p>
            {error && <Banner>{error}</Banner>}
            <TextField
              label={
                <>
                  Label <span className="muted">(optional)</span>
                </>
              }
              placeholder="Mum's phone"
              value={label}
              maxLength={LABEL_MAX}
              onChange={(e) => setLabel(e.target.value)}
              hint="Only you see this. It helps you tell links apart."
              disabled={create.isPending}
            />
            <div>
              <Button type="submit" variant="primary" loading={create.isPending}>
                {create.isPending ? 'Creating' : 'Create link'}
              </Button>
            </div>
          </form>
        )}

        <section className="invite-pending" aria-labelledby="im-pending">
          <h3 id="im-pending">
            Pending invitations · <span className="num">{pending.length}</span>
          </h3>
          {invitations.isPending ? null : pending.length === 0 ? (
            <p className="muted">No pending invitations.</p>
          ) : (
            <InvitationList invitations={pending} compact />
          )}
        </section>
      </div>
    </Modal>
  );
}
