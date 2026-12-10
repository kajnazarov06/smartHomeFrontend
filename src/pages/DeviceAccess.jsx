import { useEffect } from 'react';
import { AlertCircle, Check, Clock3, ToggleRight } from 'lucide-react';
import { useDevices } from '../hooks/useDevices';
import { memberPermissions, useSetMemberPermissions } from '../hooks/useHome';
import { describeError } from '../api/client';
import { CAP } from '../lib/deviceTypes';
import { isSwitchBoard, plural } from '../lib/lights';
import { PERM, PERM_LABEL, togglePermission } from '../lib/permissions';
import { hasCap } from '../components/device';
import { Modal } from '../components/Modal';
import { Button, EmptyState, Initial, Skeleton, Spinner, Toggle } from '../components/ui';
import { userName } from '../components/AppShell';

const SAVED_MS = 2000;

/** Columns: what each permission allows, and which devices it applies to (`null` = every device). */
const COLUMNS = [
  { perm: PERM.VIEW, hint: 'See status, history, alarms, lights', applies: null },
  { perm: PERM.CONTROL, hint: 'Turn lights on/off', applies: CAP.SWITCH, na: 'Only for switch boards' },
  { perm: PERM.ALARMS, hint: 'Add, edit, delete alarms', applies: CAP.ALARM, na: 'Only for clocks' },
  { perm: PERM.SETTINGS, hint: 'Rename, brightness, time zone, light names', applies: null },
];

const applies = (device, col) => !col.applies || hasCap(device, col.applies);

function deviceSub(device) {
  const kind = device.type_label || (isSwitchBoard(device) ? 'Switch board' : 'Device');
  const extra = !device.online ? 'offline' : isSwitchBoard(device) && device.channels ? plural(device.channels, 'light') : null;
  return [kind, extra].filter(Boolean).join(' · ');
}

/** The owner picks, device by device, what one member may do. Each row saves on its own. */
export function DeviceAccess({ member, onClose }) {
  const devicesQ = useDevices();
  const devices = devicesQ.data ?? [];
  const name = userName(member);
  const shared = devices.filter((d) => memberPermissions(member, d.id).length > 0).length;

  return (
    <Modal
      className="access-modal"
      onClose={onClose}
      cancelText="Done"
      footer={
        <>
          <p className="hint">Turning on Control, Alarms or Settings also turns on View. Turning View off clears the row.</p>
          <span className="spacer" />
          <Button variant="primary" className="hide-m" onClick={onClose}>
            Done
          </Button>
        </>
      }
      title={
        <span className="access-title">
          <Initial name={name} size={36} />
          <span>
            Device access · {name}
            <span className="access-sub">
              {devicesQ.data ? (
                <>
                  <span className="num">{shared}</span> of {plural(devices.length, 'device')} shared · changes save on
                  their own, row by row
                </>
              ) : (
                'Changes save on their own, row by row'
              )}
            </span>
          </span>
        </span>
      }
    >
      <div className="access-grid access-headrow" aria-hidden="true">
        <div>Device</div>
        {COLUMNS.map((c) => (
          <div key={c.perm}>
            <b>{PERM_LABEL[c.perm]}</b>
            <small>{c.hint}</small>
          </div>
        ))}
        <div />
      </div>

      <div className="access-list" role="list" aria-label="Devices">
        {devicesQ.isPending ? (
          [0, 1, 2].map((i) => (
            <div className="access-grid access-row" key={i} aria-hidden="true">
              <Skeleton width={180} height={16} />
            </div>
          ))
        ) : devicesQ.isError && !devicesQ.data ? (
          <EmptyState
            card={false}
            style={{ padding: 24 }}
            text={`Couldn't load devices — ${describeError(devicesQ.error)}`}
            action={<Button onClick={() => devicesQ.refetch()}>Try again</Button>}
          />
        ) : devices.length === 0 ? (
          <p className="empty-text" style={{ padding: '24px' }}>
            No devices yet. Add a device first, then share it here.
          </p>
        ) : (
          devices.map((d) => <AccessRow key={d.id} member={member} device={d} />)
        )}
      </div>

    </Modal>
  );
}

function AccessRow({ member, device }) {
  const save = useSetMemberPermissions(); // one per row: each row shows its own Saving / Saved / Not saved
  const perms = memberPermissions(member, device.id);
  const Icon = isSwitchBoard(device) ? ToggleRight : Clock3;

  // "Saved" fades after a moment.
  useEffect(() => {
    if (!save.isSuccess) return undefined;
    const t = setTimeout(() => save.reset(), SAVED_MS);
    return () => clearTimeout(t);
  }, [save.isSuccess, save.submittedAt]); // eslint-disable-line react-hooks/exhaustive-deps -- reset is stable

  const flip = (perm) =>
    save.mutate({ memberId: member.id, deviceId: device.id, permissions: togglePermission(perms, perm) });

  return (
    <div className="access-grid access-row" role="listitem" aria-label={device.name}>
      <div className="access-dev">
        <span className={`access-dev-icon ${isSwitchBoard(device) ? 'sw' : ''}`} aria-hidden="true">
          <Icon size={18} strokeWidth={1.75} />
        </span>
        <span className="access-dev-meta">
          <span className="n">
            <span className={`dot ${device.online ? 'dot-online' : 'dot-offline'}`} role="img" aria-label={device.online ? 'Online' : 'Offline'} />
            {device.name}
          </span>
          <span className="s">{deviceSub(device)}</span>
        </span>
      </div>

      {COLUMNS.map((c) => {
        const ok = applies(device, c);
        const label = `${PERM_LABEL[c.perm]} ${device.name}`;
        return (
          <div className="access-cell" key={c.perm}>
            <span className="access-cell-label" aria-hidden="true">
              <b>{PERM_LABEL[c.perm]}</b>
              <span>{ok ? c.hint : c.na}</span>
            </span>
            {ok ? (
              <Toggle checked={perms.includes(c.perm)} onChange={() => flip(c.perm)} label={label} />
            ) : (
              <span className="tip-wrap" tabIndex={0} aria-label={`${label}: ${c.na}`}>
                <Toggle checked={false} label={label} disabled />
                <span className="tooltip" role="tooltip">
                  {c.na}
                </span>
              </span>
            )}
          </div>
        );
      })}

      <div className="access-status" aria-live="polite">
        {save.isPending ? (
          <>
            <Spinner />
            <span>Saving…</span>
          </>
        ) : save.isSuccess ? (
          <span className="ok">
            <Check size={16} aria-hidden="true" />
            Saved
          </span>
        ) : save.isError ? (
          <span className="err" title={describeError(save.error)}>
            <AlertCircle size={16} aria-hidden="true" />
            Not saved
            <button type="button" className="linkbtn" onClick={() => save.mutate(save.variables)}>
              Retry
            </button>
          </span>
        ) : null}
      </div>
    </div>
  );
}
