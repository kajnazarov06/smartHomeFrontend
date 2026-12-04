import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Lightbulb, Pencil, Power, Settings } from 'lucide-react';
import { useAllLightsOff, useUpdateLight } from '../hooks/useLights';
import { useNow } from '../lib/useNow';
import { rssiToBars, timeAgo } from '../lib/format';
import { DEVICE_NAME_MAX } from '../lib/deviceName';
import { countOn, describeSwitchError, lightNameError, plural } from '../lib/lights';
import { Button, IconButton, SelectField, Skeleton, StatusBadge, TextField, Toggle, WifiIndicator } from './ui';
import { useToastMutate } from './Toast';

const lightState = (l) => (!l.online ? 'Offline' : l.on ? 'On' : 'Off');

/**
 * Toggle one light with an error toast + Retry. One mutation per light, so the toast of an earlier
 * toggle isn't dropped when another light is switched before it settles.
 */
function useToggleLight(light) {
  const run = useToastMutate();
  const update = useUpdateLight();
  return () =>
    run(update, { id: light.id, on: !light.on }, {
      action: `turn ${light.on ? 'off' : 'on'} ${light.name}`,
      describe: describeSwitchError,
    });
}

/** "All off" for a list of joined lights; disabled while none of them is on. */
export function AllOffButton({ lights, compact = false }) {
  const run = useToastMutate();
  const allOff = useAllLightsOff();
  const ids = lights.filter((l) => l.on && l.online).map((l) => l.id);
  return (
    <Button
      variant="secondary"
      className={compact ? 'btn-sm' : ''}
      disabled={ids.length === 0}
      loading={allOff.isPending}
      onClick={() =>
        run(allOff, ids, { action: 'turn off the lights', success: 'All lights turned off', describe: describeSwitchError })
      }
    >
      {!compact && <Power size={18} strokeWidth={1.75} aria-hidden="true" />}
      All off
    </Button>
  );
}

/* ---------------- Dashboard card ---------------- */

const CARD_ROWS = 4;

function LightRow({ light }) {
  const toggle = useToggleLight(light);
  return (
    <div className="lrow">
      <span className={`lrow-meta ${light.online ? '' : 'dimmed'}`}>
        <span className="n">{light.name}</span>
        <span className="s">{[light.room, light.online ? null : 'Offline'].filter(Boolean).join(' · ') || light.board?.name}</span>
      </span>
      <Toggle checked={light.on && light.online} onChange={toggle} label={light.name} disabled={!light.online} />
    </div>
  );
}

/** One card for every light on the dashboard. `lights` are joined with their boards (`withBoards`). */
export function LightsCard({ lights }) {
  const on = countOn(lights);
  return (
    <section className="dcard lcard" aria-labelledby="lights-card-title">
      <div className="dcard-head">
        <Link to="/lights" id="lights-card-title" className="lcard-title">
          <span className={`lcard-icon ${on ? 'on' : ''}`}>
            <Lightbulb size={18} strokeWidth={1.75} aria-hidden="true" />
          </span>
          Lights
          <ChevronRight size={16} className="muted" aria-hidden="true" />
        </Link>
        <AllOffButton lights={lights} compact />
      </div>
      <div className="lcard-count">
        <span className="num big">{on}</span>
        <span className="muted">of {lights.length} on</span>
      </div>
      <div>
        {lights.length === 0 ? (
          <p className="lrow muted" style={{ fontSize: 14 }}>
            No lights yet.
          </p>
        ) : (
          lights.slice(0, CARD_ROWS).map((l) => <LightRow key={l.id} light={l} />)
        )}
        <Link to="/lights" className="lcard-more">
          {lights.length > CARD_ROWS ? `See all ${lights.length} lights` : 'Open Lights'}
        </Link>
      </div>
    </section>
  );
}

export function LightsCardSkeleton() {
  return (
    <div className="dcard lcard" aria-busy="true" aria-label="Loading lights">
      <Skeleton width={110} height={32} />
      <Skeleton width={120} height={40} />
      {[0, 1, 2].map((i) => (
        <div className="lrow" key={i}>
          <Skeleton width={140} height={14} />
          <Skeleton width={52} height={32} radius={16} />
        </div>
      ))}
    </div>
  );
}

/* ---------------- Lights page tiles ---------------- */

const LONG_PRESS_MS = 550;

/** Long-press (touch) opens rename; the click that ends the press is swallowed so it doesn't toggle. */
function useLongPress(onLongPress) {
  const timer = useRef(null);
  const fired = useRef(false);
  const clear = () => clearTimeout(timer.current);
  return {
    onPointerDown: (e) => {
      fired.current = false;
      if (e.pointerType !== 'touch') return;
      timer.current = setTimeout(() => {
        fired.current = true;
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e) => fired.current && e.preventDefault(),
    consumeClick: () => {
      const was = fired.current;
      fired.current = false;
      return was;
    },
  };
}

/** Inline editor; `onSave(patch)` gets only what changed (empty = nothing to do). */
function RenameLightForm({ light, rooms, onSave, onCancel }) {
  const [name, setName] = useState(light.name);
  const [room, setRoom] = useState(light.room || '');
  const [error, setError] = useState(null);

  const save = (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    const invalid = lightNameError(trimmed);
    if (invalid) return setError(invalid);
    const patch = {};
    if (trimmed !== light.name) patch.name = trimmed;
    if ((room || null) !== (light.room || null)) patch.room = room || null;
    onSave(patch);
  };

  return (
    <form
      className="ltile ltile-edit"
      onSubmit={save}
      onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onCancel())}
      noValidate
    >
      <TextField
        label="Light name"
        value={name}
        maxLength={DEVICE_NAME_MAX}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        error={error}
        autoFocus
      />
      <SelectField label="Room" value={room} onChange={(e) => setRoom(e.target.value)}>
        {rooms.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
        <option value="">No room</option>
      </SelectField>
      <div className="ltile-actions">
        <Button className="btn-sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" className="btn-sm">
          Save
        </Button>
      </div>
    </form>
  );
}

/** A light on the Lights page: press to switch, pencil (or long-press on touch) to rename. */
export function LightTile({ light, rooms }) {
  const [editing, setEditing] = useState(false);
  const toggle = useToggleLight(light);
  const run = useToastMutate();
  const update = useUpdateLight(); // lives here, not in the form: the form closes before the request settles
  const press = useLongPress(() => setEditing(true));
  const { consumeClick, ...pressHandlers } = press;
  const lit = light.on && light.online;

  const save = (patch) => {
    setEditing(false); // optimistic: the tile shows the change at once and rolls back on error
    if (!Object.keys(patch).length) return;
    run(update, { id: light.id, ...patch }, {
      action: 'rename the light',
      success: patch.name ? `Renamed to ${patch.name}` : `Moved to ${patch.room || 'No room'}`,
      describe: describeSwitchError,
    });
  };

  if (editing) {
    return <RenameLightForm light={light} rooms={rooms} onSave={save} onCancel={() => setEditing(false)} />;
  }

  return (
    <div className="ltile-wrap">
      <button
        type="button"
        className={`ltile ${lit ? 'on' : ''}`}
        aria-pressed={lit}
        aria-label={`${light.name}, ${lightState(light)}`}
        disabled={!light.online}
        onClick={() => !consumeClick() && toggle()}
        {...pressHandlers}
      >
        <span className={`ltile-icon ${lit ? 'on' : ''} ${light.online ? '' : 'dimmed'}`}>
          <Lightbulb size={22} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="ltile-meta">
          <span className={`n ${light.online ? '' : 'dimmed'}`}>{light.name}</span>
          <span className={`s ${!light.online ? 'off' : lit ? 'lit' : ''}`}>{lightState(light)}</span>
        </span>
      </button>
      <IconButton label={`Rename ${light.name}`} subtle className="ltile-rename" onClick={() => setEditing(true)}>
        <Pencil size={15} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

/* ---------------- Switch boards ---------------- */

export function BoardRow({ device, onSettings }) {
  const now = useNow();
  const online = !!device.online;
  const meta = [
    device.id,
    plural(device.channels ?? 1, 'channel'),
    online ? device.last_ip : `last seen ${timeAgo(device.last_seen_at, now)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="brow">
      {online ? <span className="dot dot-online" aria-hidden="true" /> : <StatusBadge status="offline" />}
      <span className="brow-meta">
        <span className="n">{device.name}</span>
        <span className="s num">{meta}</span>
      </span>
      {online && <WifiIndicator bars={rssiToBars(device.state?.wifi_rssi)} />}
      <IconButton label={`${device.name} settings`} subtle onClick={() => onSettings(device)}>
        <Settings size={18} strokeWidth={1.75} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
