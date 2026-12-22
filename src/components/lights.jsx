import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Lightbulb, Lock, Pencil, Power, Settings } from 'lucide-react';
import { usePressLight, useUpdateLight } from '../hooks/useLights';
import { useNow } from '../lib/useNow';
import { rssiToBars, timeAgo } from '../lib/format';
import { DEVICE_NAME_MAX } from '../lib/deviceName';
import { describePress, describeSwitchError, lightNameError, plural } from '../lib/lights';
import { PERM, can, lockHint } from '../lib/permissions';
import { Button, IconButton, Locked, SelectField, Skeleton, Spinner, StatusBadge, TextField, WifiIndicator } from './ui';
import { useToastMutate } from './Toast';

/** A light's permissions are its board's (`light.board` from `withBoards`). */
const canControl = (light) => can(light.board, PERM.CONTROL);

/** How long the board's answer to a press stays on screen. It is a snapshot: the wall switch can change it. */
const ANSWER_MS = 4000;

/**
 * Press one light's button with an error toast + Retry. One mutation per light, so the toast of an earlier press
 * isn't dropped when another light is pressed before it settles. `answer` is the board's `on` for the last press
 * (`true`/`false`/`null`) for a few seconds, then `undefined`.
 */
function useLightPress(light) {
  const run = useToastMutate();
  const mutation = usePressLight();
  const [answer, setAnswer] = useState(undefined);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const press = () => {
    clearTimeout(timer.current);
    setAnswer(undefined);
    run(mutation, light.id, {
      action: `press ${light.name}`,
      describe: describeSwitchError,
      onSuccess: (press) => {
        setAnswer(press?.on ?? null);
        timer.current = setTimeout(() => setAnswer(undefined), ANSWER_MS);
      },
    });
  };
  return { press, pressing: mutation.isPending, answer };
}

/** Status line of a light: offline, the press in flight, or what the last press did. */
function pressStatus(light, { pressing, answer }) {
  if (!light.online) return 'Offline';
  if (pressing) return 'Pressing…';
  return answer === undefined ? null : describePress(answer);
}

/* ---------------- Dashboard card ---------------- */

const CARD_ROWS = 4;

function LightRow({ light }) {
  const p = useLightPress(light);
  const sub = pressStatus(light, p) ?? (light.room || light.board?.name);
  const control = canControl(light);
  const button = (
    <IconButton
      label={control ? `Press ${light.name}` : `Press ${light.name}, locked`}
      className={`lpress ${p.answer === true ? 'on' : ''}`}
      onClick={() => control && p.press()}
      disabled={!light.online || p.pressing}
      aria-disabled={control ? undefined : true}
      aria-busy={p.pressing || undefined}
    >
      {p.pressing ? <Spinner /> : <Power size={18} strokeWidth={1.75} aria-hidden="true" />}
    </IconButton>
  );
  return (
    <div className="lrow">
      <span className={`lrow-meta ${light.online ? '' : 'dimmed'}`}>
        <span className="n">{light.name}</span>
        <span className={`s ${p.answer === true ? 'lit' : ''}`} aria-live="polite">
          {sub}
        </span>
      </span>
      {control ? (
        button
      ) : (
        <Locked hint={lockHint(PERM.CONTROL)} icon>
          {button}
        </Locked>
      )}
    </div>
  );
}

/** One card for every light on the dashboard. `lights` are joined with their boards (`withBoards`). */
export function LightsCard({ lights }) {
  return (
    <section className="dcard lcard" aria-labelledby="lights-card-title">
      <div className="dcard-head">
        <Link to="/lights" id="lights-card-title" className="lcard-title">
          <span className="lcard-icon">
            <Lightbulb size={18} strokeWidth={1.75} aria-hidden="true" />
          </span>
          Lights
          <ChevronRight size={16} className="muted" aria-hidden="true" />
        </Link>
      </div>
      <div className="lcard-count">
        <span className="num big">{lights.length}</span>
        <span className="muted">{lights.length === 1 ? 'light' : 'lights'}</span>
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
          <Skeleton width={44} height={44} radius={12} />
        </div>
      ))}
    </div>
  );
}

/* ---------------- Lights page tiles ---------------- */

const LONG_PRESS_MS = 550;

/** Long-press (touch) opens rename; the click that ends the press is swallowed so it doesn't press the button. */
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

/**
 * A light on the Lights page: press to press its button on the board (which then shows what the board answered for
 * a moment), pencil (or long-press on touch) to rename.
 */
export function LightTile({ light, rooms }) {
  const [editing, setEditing] = useState(false);
  const p = useLightPress(light);
  const statusId = useId();
  const run = useToastMutate();
  const update = useUpdateLight(); // lives here, not in the form: the form closes before the request settles
  const press = useLongPress(() => setEditing(true));
  const { consumeClick, ...pressHandlers } = press;
  const lit = p.answer === true;
  const status = pressStatus(light, p) ?? 'Ready';
  const control = canControl(light);
  const rename = can(light.board, PERM.SETTINGS);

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

  const tile = (
    <button
      type="button"
      className={`ltile ${lit ? 'on' : ''} ${control ? '' : 'locked'}`}
      aria-label={`Press ${light.name}${control ? '' : ', locked'}`}
      aria-describedby={statusId}
      aria-disabled={control ? undefined : true}
      aria-busy={p.pressing || undefined}
      disabled={!light.online}
      onClick={() => control && !consumeClick() && !p.pressing && p.press()}
      {...(rename ? pressHandlers : {})}
    >
      <span className={`ltile-icon ${lit ? 'on' : ''} ${light.online ? '' : 'dimmed'}`}>
        <Lightbulb size={22} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span className="ltile-meta">
        <span className={`n ${light.online ? '' : 'dimmed'}`}>{light.name}</span>
        <span id={statusId} className={`s ${!light.online ? 'off' : lit ? 'lit' : ''}`} aria-live="polite">
          {status}
        </span>
      </span>
      {!control && <Lock size={14} className="ltile-lock" aria-hidden="true" />}
    </button>
  );

  return (
    <div className="ltile-wrap">
      {control ? (
        tile
      ) : (
        <Locked hint={lockHint(PERM.CONTROL)} className="ltile-tip">
          {tile}
        </Locked>
      )}
      {rename && (
        <IconButton label={`Rename ${light.name}`} subtle className="ltile-rename" onClick={() => setEditing(true)}>
          <Pencil size={15} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}

/* ---------------- Switch boards ---------------- */

/** A switch board under Lights; `buttons` = how many of its lights the user sees. */
export function BoardRow({ device, buttons, onSettings }) {
  const now = useNow();
  const online = !!device.online;
  const meta = [
    device.id,
    buttons ? plural(buttons, 'button') : null,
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
      {can(device, PERM.SETTINGS) && (
        <IconButton label={`${device.name} settings`} subtle onClick={() => onSettings(device)}>
          <Settings size={18} strokeWidth={1.75} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}
