import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Clock3, Lightbulb, Power, Radar, TimerOff } from 'lucide-react';
import { ERR, describeError } from '../api/client';
import { useRenameDevice } from '../hooks/useDevices';
import { useLights, usePressLight, useUpdateLight } from '../hooks/useLights';
import { SCAN_TIMEOUT, usePairConfirm, usePairStart, useProbe, useScan } from '../hooks/usePairing';
import { useNow } from '../lib/useNow';
import { formatCountdown } from '../lib/format';
import { DEVICE_NAME_MAX, deviceNameError } from '../lib/deviceName';
import { DEVICE_TYPE, deviceNoun } from '../lib/deviceTypes';
import {
  LIGHT_NAME_SUGGESTIONS,
  ROOMS,
  describePress,
  describeSwitchError,
  isDefaultLightName,
  isSwitchBoard,
  lightsOf,
  plural,
} from '../lib/lights';
import { Modal } from '../components/Modal';
import { Banner, Button, SelectField, Skeleton, Spinner, TextField } from '../components/ui';
import { PairingCodeInput } from '../components/PairingCodeInput';
import { useToast } from '../components/Toast';

/** Used when a pairing_locked answer carries no Retry-After. */
const PAIRING_LOCK_FALLBACK_S = 300;
/** Pairing state for a clock that refuses codes for a while (`pairing_locked`). */
const lockedPairing = (err) => ({
  expiresAt: null,
  lockedUntil: Date.now() + (err.retryAfter ?? PAIRING_LOCK_FALLBACK_S) * 1000,
});

const STEP = Object.freeze({ FIND: 'find', PAIR: 'pair', NAME: 'name', DONE: 'done' });
// Stepper labels, in order. `DONE` has no dot: it comes after the last one.
const STEPS = [
  { id: STEP.FIND, label: 'Find' },
  { id: STEP.PAIR, label: 'Pair' },
  { id: STEP.NAME, label: 'Name' },
];

export function AddDevice() {
  const navigate = useNavigate();
  const { mutateAsync: pairStart } = usePairStart();
  const [step, setStep] = useState(STEP.FIND);
  const [target, setTarget] = useState(null); // { host, name, id }
  const [pairing, setPairing] = useState(null); // { expiresAt, lockedUntil }
  const [starting, setStarting] = useState(null); // host being contacted
  const [findError, setFindError] = useState(null);
  const [device, setDevice] = useState(null);
  const [addedLights, setAddedLights] = useState(null); // names, when a switch board was added

  const close = () => navigate('/', { state: device ? { highlight: device.id } : undefined });

  const startPairing = useCallback(
    async (t) => {
      setStarting(t.host);
      setFindError(null);
      try {
        const res = await pairStart(t.host);
        setTarget(t);
        setPairing({ expiresAt: Date.now() + (res.expires_in ?? 120) * 1000, lockedUntil: null });
        setStep(STEP.PAIR);
      } catch (err) {
        if (err.code === ERR.PAIRING_LOCKED) {
          setTarget(t);
          setPairing(lockedPairing(err));
          setStep(STEP.PAIR);
        } else {
          setFindError(`${t.name || t.host}: ${describeError(err, "Couldn't start pairing", deviceNoun(t))}`);
        }
      } finally {
        setStarting(null);
      }
    },
    [pairStart],
  );

  
  return (
    <Modal title="Add device" onClose={close} className="sheet-full">
      {step !== STEP.DONE && <Stepper current={STEPS.findIndex((st) => st.id === step)} />}
      <div className="modal-body" style={{ paddingTop: 28 }}>
        {step === STEP.FIND && <FindStep onPick={startPairing} starting={starting} error={findError} setError={setFindError} />}
        {step === STEP.PAIR && (
          <PairStep
            target={target}
            pairing={pairing}
            setPairing={setPairing}
            onRestart={() => startPairing(target)}
            restarting={!!starting}
            onBack={() => setStep(STEP.FIND)}
            onPaired={(d) => {
              setDevice(d);
              setStep(STEP.NAME);
            }}
          />
        )}
        {step === STEP.NAME && device && isSwitchBoard(device) && (
          <NameLightsStep
            device={device}
            onDone={(names) => {
              setAddedLights(names);
              setStep(STEP.DONE);
            }}
          />
        )}
        {step === STEP.NAME && device && !isSwitchBoard(device) && (
          <NameStep
            device={device}
            onDone={(d) => {
              setDevice(d);
              setStep(STEP.DONE);
            }}
          />
        )}
        {step === STEP.DONE && device && addedLights && (
          <div role="status" className="add-done">
            <span className="success-mark">
              <Check size={36} strokeWidth={2.5} aria-hidden="true" />
            </span>
            <div>
              <h2 className="step-title">{plural(addedLights.length, 'light')} added</h2>
              <p className="step-text">
                {joinNames(addedLights)} {addedLights.length === 1 ? 'is' : 'are'} now in Lights.
              </p>
            </div>
            <Button variant="primary" block onClick={() => navigate('/lights')} data-autofocus style={{ marginTop: 8 }}>
              Open Lights
            </Button>
            <Button variant="secondary" block onClick={close}>
              Back to dashboard
            </Button>
          </div>
        )}
        {step === STEP.DONE && device && !addedLights && (
          <div role="status" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 16, padding: '16px 0 4px' }}>
            <span className="success-mark">
              <Check size={36} strokeWidth={2.5} aria-hidden="true" />
            </span>
            <div>
              <h2 className="step-title">{device.name} is ready</h2>
              <p className="step-text">It now shows on your dashboard.</p>
            </div>
            <Button variant="primary" block onClick={close} data-autofocus style={{ marginTop: 8 }}>
              Go to dashboard
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Stepper({ current }) {
  return (
    <ol className="stepper" aria-label="Progress">
      {STEPS.map(({ id, label }, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : '';
        return (
          <li key={id} className={i < STEPS.length - 1 ? 'grow' : ''} aria-current={i === current ? 'step' : undefined}>
            <span className={`step-dot ${state}`}>{i < current ? <Check size={14} strokeWidth={3} aria-label="done" /> : i + 1}</span>
            <span className={`step-label ${i === current ? 'current' : ''}`}>{label}</span>
            {i < STEPS.length - 1 && <span className={`step-line ${i < current ? 'done' : ''}`} aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------- Step 1: Find ---------------- */

function FindStep({ onPick, starting, error, setError }) {
  const now = useNow();
  const { start, startedAt, finished, found } = useScan();
  const [showIp, setShowIp] = useState(false);

  const scan = useCallback(async () => {
    setError(null);
    try {
      await start();
    } catch (err) {
      if (err.status !== 429) setError(describeError(err, "Couldn't start a scan"));
    }
  }, [setError, start]);

  // Scan once on open.
  useEffect(() => {
    scan();
  }, [scan]);

  const scanning = !!startedAt && !finished && now - startedAt < SCAN_TIMEOUT;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 className="step-title">Find your device</h2>
        <p className="step-text">
          Clocks and smart switches on your home Wi-Fi show up here. The type is detected automatically.
        </p>
      </div>

      {error && <Banner>{error}</Banner>}

      <ScanResults
        scanning={scanning}
        found={found}
        starting={starting}
        onPick={onPick}
        onScan={scan}
        onAddByIp={() => setShowIp(true)}
      />

      <div className="more-links">
        <button type="button" className="linkbtn" style={{ alignSelf: 'flex-start' }} aria-expanded={showIp} onClick={() => setShowIp((v) => !v)}>
          Add by IP address
        </button>
        {showIp && <AddByIpForm onPick={onPick} starting={starting} />}
        <WifiHelp />
      </div>
    </div>
  );
}

function ScanResults({ scanning, found, starting, onPick, onScan, onAddByIp }) {
  if (scanning && found.length === 0) {
    return (
      <div className="scan" role="status">
        <div className="scan-rings">
          <i aria-hidden="true" />
          <i aria-hidden="true" />
          <span className="scan-core">
            <Radar size={26} aria-hidden="true" />
          </span>
        </div>
        <span className="muted" style={{ fontSize: 14 }}>
          Looking for devices on this network…
        </span>
      </div>
    );
  }

  if (found.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h3 style={{ fontSize: 17, fontWeight: 600 }}>No devices found on this network</h3>
        <ul className="tips">
          <li>Is your computer on the same Wi-Fi as the device?</li>
          <li>Does the clock show the connected icon, or the switch its steady light?</li>
          <li>Restart the device and wait 30 seconds.</li>
        </ul>
        <div className="step-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button variant="primary" onClick={onScan}>
            Scan again
          </Button>
          <Button variant="secondary" onClick={onAddByIp}>
            Add by IP
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <span className="label" role="status">
          {plural(found.length, 'device')} found
        </span>
        <button type="button" className="linkbtn" onClick={onScan} disabled={scanning}>
          {scanning ? 'Scanning…' : 'Scan again'}
        </button>
      </div>
      <ul className="found-list">
        {found.map((f) => (
          <li key={f.id}>
            <span className={`found-icon ${f.type === DEVICE_TYPE.SWITCH ? 'switch' : ''}`}>
              {f.type === DEVICE_TYPE.SWITCH ? <Lightbulb size={20} aria-hidden="true" /> : <Clock3 size={20} aria-hidden="true" />}
            </span>
            <span className="found-meta">
              <span className="n">
                {f.name || f.hostname || 'Clock'}
                <TypeBadge device={f} />
              </span>
              <span className="s num">
                ID {f.id} · {f.host}
              </span>
            </span>
            {f.supported === false ? (
              <span className="muted" style={{ fontSize: 13 }}>
                Not supported
              </span>
            ) : (
              <Button
                variant="secondary"
                style={{ minHeight: 40 }}
                onClick={() => onPick({ host: f.host, name: f.name, id: f.id, type: f.type })}
                loading={starting === f.host}
                disabled={!!starting}
                aria-label={`Add ${f.name || 'clock'} ${f.id}`}
              >
                Add
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function probeErrorText(err, host) {
  if (err.status === 422 && err.errors?.host) return 'Use a local address, like 192.168.1.57 or clock-a1b2.local.';
  if (err.code === ERR.DEVICE_UNREACHABLE || err.code === ERR.DEVICE_NOT_FOUND) return `No clock answered at ${host}.`;
  return describeError(err);
}

function AddByIpForm({ onPick, starting }) {
  const probe = useProbe();
  const [ip, setIp] = useState('');
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const host = ip.trim();
    if (!host) {
      setError('Enter the clock’s IP address.');
      return;
    }
    setError(null);
    try {
      const info = await probe.mutateAsync(host);
      if (info.paired_here) setError(`${info.name || 'This clock'} is already in your devices.`);
      else if (info.supported === false) setError(`This device (${info.type}) is not supported.`);
      else onPick({ host: info.host || host, name: info.name, id: info.id, type: info.type });
    } catch (err) {
      setError(probeErrorText(err, host));
    }
  };

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 8 }} noValidate>
      <div style={{ display: 'flex', gap: 8 }}>
        <label htmlFor="ad-ip" className="sr-only">
          IP address
        </label>
        <input
          id="ad-ip"
          className={`input num ${error ? 'err' : ''}`}
          placeholder="192.168.1.57"
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          value={ip}
          onChange={(e) => setIp(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'ad-ip-err' : undefined}
        />
        <Button type="submit" variant="secondary" loading={probe.isPending || (!!starting && starting === ip.trim())}>
          Connect
        </Button>
      </div>
      {error && (
        <span id="ad-ip-err" className="field-error">
          {error}
        </span>
      )}
    </form>
  );
}

function WifiHelp() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="linkbtn quiet" style={{ alignSelf: 'flex-start' }} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Device not on Wi-Fi yet?
      </button>
      {open && (
        <ol className="help-steps">
          <li>
            Clock: hold its button until the screen shows <strong>SETUP</strong>. Switch: hold its button until
            the light blinks fast.
          </li>
          <li>
            On your phone, join the Wi-Fi network named <strong>ClockStation-XXXX</strong> or{' '}
            <strong>SmartSwitch-XXXX</strong>.
          </li>
          <li>Choose your home Wi-Fi in the page that opens, then come back here.</li>
        </ol>
      )}
    </>
  );
}

/* ---------------- Step 2: Pair ---------------- */

function PairStep({ target, pairing, setPairing, onRestart, restarting, onBack, onPaired }) {
  const now = useNow();
  const pairConfirm = usePairConfirm();
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(null); // { attemptsLeft }
  const [shakeKey, setShakeKey] = useState(0);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  const verifying = pairConfirm.isPending;

  const lockedFor = pairing?.lockedUntil ? (pairing.lockedUntil - now) / 1000 : 0;
  const locked = lockedFor > 0;
  const expiresIn = pairing?.expiresAt ? (pairing.expiresAt - now) / 1000 : 0;
  const expired = !locked && (!pairing?.expiresAt || expiresIn <= 0);

  useEffect(() => {
    if (!locked && !expired) inputRef.current?.focus(0);
  }, [locked, expired, pairing?.expiresAt]);

  const confirm = async (value) => {
    setError(null);
    try {
      const device = await pairConfirm.mutateAsync({ host: target.host, code: value });
      onPaired(device);
    } catch (err) {
      setCode('');
      if (err.code === ERR.INVALID_PAIRING_CODE || (err.status === 422 && err.data?.attempts_left != null)) {
        setWrong({ attemptsLeft: err.data?.attempts_left });
        setShakeKey((k) => k + 1);
        setTimeout(() => inputRef.current?.focus(0), 0);
      } else if (err.code === ERR.PAIRING_LOCKED) {
        setWrong(null);
        setPairing(lockedPairing(err));
      } else {
        setError(describeError(err, "Couldn't check the code", noun));
      }
    }
  };

  const restart = () => {
    setWrong(null);
    setError(null);
    setCode('');
    onRestart();
  };

  const noun = deviceNoun(target);
  const isSwitch = noun === 'switch';
  const name = isSwitch ? target.id : target?.name || 'your clock';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 className="step-title">Pair {name}</h2>
        <p className="step-text">
          {isSwitch
            ? "Press the button on the switch board. Its light blinks and the 6-digit code appears on the board's setup page and on its label."
            : 'Enter the 6-digit code shown on your clock.'}
        </p>
      </div>

      {locked && (
        <Banner tone="warn">
          Too many attempts. Try again in{' '}
          <span className="num" style={{ fontWeight: 600, color: 'var(--warn)' }}>
            {formatCountdown(lockedFor)}
          </span>
        </Banner>
      )}
      {error && <Banner>{error}</Banner>}

      {expired ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center', padding: '8px 0' }}>
          <span className="confirm-icon" aria-hidden="true">
            <TimerOff size={22} />
          </span>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Code expired</div>
          <div className="muted" style={{ fontSize: 14 }}>
            Ask the {noun} for a fresh 6-digit code.
          </div>
          <Button variant="primary" onClick={restart} loading={restarting}>
            Show a new code
          </Button>
        </div>
      ) : (
        <>
          <PairingCodeInput
            key={shakeKey}
            ref={inputRef}
            value={code}
            onChange={(c) => {
              setCode(c);
              if (c) setWrong(null);
            }}
            onComplete={confirm}
            error={!!wrong && !code}
            shake={shakeKey > 0 && !!wrong}
            disabled={verifying || locked}
          />
          <div className="pair-status">
            {verifying ? (
              <span role="status" style={{ display: 'flex', alignItems: 'center', gap: 8 }} className="muted">
                <Spinner />
                Checking code…
              </span>
            ) : wrong ? (
              <span role="alert" style={{ color: 'var(--err)' }}>
                Wrong code
                {wrong.attemptsLeft != null && `, ${wrong.attemptsLeft} ${wrong.attemptsLeft === 1 ? 'try' : 'tries'} left`}
              </span>
            ) : locked ? (
              <span />
            ) : (
              <span className="num muted">
                Code expires in <span style={{ color: 'var(--text)' }}>{formatCountdown(expiresIn)}</span>
              </span>
            )}
            {!locked && (
              <button type="button" className="linkbtn" onClick={restart} disabled={verifying || restarting}>
                Show a new code
              </button>
            )}
          </div>
        </>
      )}

      <div className="step-actions" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <Button variant="secondary" onClick={onBack} disabled={verifying}>
          Back
        </Button>
      </div>
    </div>
  );
}

/* ---------------- Step 3: Name ---------------- */

function NameStep({ device, onDone }) {
  const toast = useToast();
  const rename = useRenameDevice(device.id);
  const [name, setName] = useState(device.name || 'Bedroom clock');
  const [error, setError] = useState(null);

  const finish = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    const invalid = deviceNameError(trimmed);
    if (invalid) {
      setError(invalid);
      return;
    }
    if (trimmed === device.name) return onDone(device);
    try {
      onDone(await rename.mutateAsync(trimmed));
    } catch (err) {
      // The device is paired either way; the name can be changed later in settings.
      toast.error(`Couldn't rename — ${describeError(err)}`);
      onDone(device);
    }
  };

  return (
    <form onSubmit={finish} style={{ display: 'flex', flexDirection: 'column', gap: 20 }} noValidate>
      <div>
        <h2 className="step-title">Name your clock</h2>
        <p className="step-text">You can change this later in settings.</p>
      </div>
      <TextField
        label="Name"
        value={name}
        maxLength={DEVICE_NAME_MAX}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        error={error}
        data-autofocus
        autoFocus
      />
      <div className="step-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, paddingTop: 4 }}>
        <Button type="submit" variant="primary" loading={rename.isPending}>
          Finish
        </Button>
      </div>
    </form>
  );
}

/* ---------------- Switches ---------------- */

function TypeBadge({ device }) {
  if (device.type === DEVICE_TYPE.SWITCH) {
    const label = device.buttons ? `Switch · ${plural(device.buttons, 'button')}` : 'Switch';
    return <span className="badge badge-pairing type-badge">{label}</span>;
  }
  return device.type === DEVICE_TYPE.CLOCK ? <span className="badge type-badge">Clock</span> : null;
}

const joinNames = (names) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** How long the board's answer to a Press stays next to the button. */
const ANSWER_MS = 4000;

/** Step 3 for a switch board: a name and a room for each of its buttons. */
function NameLightsStep({ device, onDone }) {
  const toast = useToast();
  const { data: allLights, isPending, isError, refetch } = useLights();
  const update = useUpdateLight();
  const press = usePressLight();
  const lights = lightsOf(allLights, device.id);
  const [drafts, setDrafts] = useState({}); // id → {name, room}
  const [answer, setAnswer] = useState(null); // {id, text} of the last press
  const [saving, setSaving] = useState(false);
  const answerTimer = useRef(null);
  useEffect(() => () => clearTimeout(answerTimer.current), []);

  const draft = (l) => drafts[l.id] ?? { name: isDefaultLightName(l) ? '' : l.name, room: l.room || ROOMS[0] };
  const setDraft = (l, patch) => setDrafts((d) => ({ ...d, [l.id]: { ...draft(l), ...patch } }));

  // Presses the button on the board, so the user sees which light it drives.
  const test = (l) => {
    clearTimeout(answerTimer.current);
    setAnswer(null);
    press.mutate(l.id, {
      onSuccess: (pressed) => {
        setAnswer({ id: l.id, text: describePress(pressed?.on ?? null) });
        answerTimer.current = setTimeout(() => setAnswer(null), ANSWER_MS);
      },
      onError: (err) => toast.error(`Couldn't press the button — ${describeSwitchError(err)}`),
    });
  };

  const finish = async (e) => {
    e.preventDefault();
    setSaving(true);
    const final = lights.map((l) => ({ light: l, name: draft(l).name.trim() || l.name, room: draft(l).room || null }));
    const changed = final.filter(({ light, name, room }) => name !== light.name || room !== (light.room || null));
    const results = await Promise.allSettled(changed.map(({ light, name, room }) => update.mutateAsync({ id: light.id, name, room })));
    const failed = results.find((r) => r.status === 'rejected');
    // The board is paired either way; names can be changed later on Lights.
    if (failed) toast.error(`Couldn't name every light — ${describeSwitchError(failed.reason)}`);
    setSaving(false);
    onDone(final.map((f) => f.name));
  };

  const count = plural(lights.length || 1, 'button');

  return (
    <form onSubmit={finish} style={{ display: 'flex', flexDirection: 'column', gap: 18 }} noValidate>
      <div>
        <h2 className="step-title">Name your lights</h2>
        <p className="step-text">
          This board has <strong style={{ color: 'var(--text)' }}>{count}</strong>. Press one to see which light it
          switches. {lights.length === 1 ? 'It is' : 'All are'} added to <strong style={{ color: 'var(--text)' }}>Lights</strong>.
        </p>
      </div>

      {isPending ? (
        <Skeleton height={190} radius={16} />
      ) : isError ? (
        <Banner>
          Couldn&apos;t load the switches.{' '}
          <button type="button" className="linkbtn" onClick={() => refetch()}>
            Try again
          </button>
        </Banner>
      ) : (
        lights.map((l, i) => {
          const d = draft(l);
          const pressing = press.isPending && press.variables === l.id;
          const said = answer?.id === l.id ? answer.text : null;
          return (
            <div key={l.id} className="channel">
              <div className="channel-head">
                <span className="label">Button {l.button}</span>
                <span className="channel-press">
                  <span className="muted" aria-live="polite">
                    {said}
                  </span>
                  <Button
                    className="btn-sm"
                    onClick={() => test(l)}
                    loading={pressing}
                    disabled={press.isPending && !pressing} // one shared mutation: a second press would drop the first's answer
                    aria-label={`Press button ${l.button}`}
                  >
                    {!pressing && <Power size={16} strokeWidth={1.75} aria-hidden="true" />}
                    Press
                  </Button>
                </span>
              </div>
              <div className="channel-fields">
                <TextField
                  label="Name"
                  value={d.name}
                  maxLength={DEVICE_NAME_MAX}
                  placeholder={`e.g. ${LIGHT_NAME_SUGGESTIONS[i % LIGHT_NAME_SUGGESTIONS.length]}`}
                  onChange={(e) => setDraft(l, { name: e.target.value })}
                  autoFocus={i === 0}
                />
                <SelectField label="Room" value={d.room} onChange={(e) => setDraft(l, { room: e.target.value })}>
                  {ROOMS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </SelectField>
              </div>
              <div className="suggestions" aria-label={`Name ideas for button ${l.button}`} role="group">
                {LIGHT_NAME_SUGGESTIONS.filter((s) => s !== d.name)
                  .slice(0, 3)
                  .map((s) => (
                    <button key={s} type="button" className="chip" onClick={() => setDraft(l, { name: s })}>
                      {s}
                    </button>
                  ))}
              </div>
            </div>
          );
        })
      )}

      <div className="step-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, paddingTop: 4 }}>
        <Button type="submit" variant="primary" loading={saving} disabled={isPending || isError}>
          Add {plural(lights.length || 1, 'light')}
        </Button>
      </div>
    </form>
  );
}
