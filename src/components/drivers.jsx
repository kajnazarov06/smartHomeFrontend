import { useId, useState } from 'react';
import { Bell, Check, ChevronDown, CircleDot, Clock3, Cpu, Info, Monitor, Music, Pause, Play, Square, Thermometer } from 'lucide-react';
import { describeError, fieldErrors } from '../api/client';
import {
  useDriverRuns,
  useDriverWatch,
  useRunDriverTest,
  useSetDriverRunning,
  useStopDriverTest,
  useUpdateDriverSettings,
} from '../hooks/useDrivers';
import {
  RUN_STATUS,
  changedSettings,
  controlFor,
  formatSetting,
  isActiveRun,
  keyLabel,
  lastResults,
  runLog,
  sampleTiles,
  stepFor,
  testInput,
  testLabel,
} from '../lib/drivers';
import { deviceNoun } from '../lib/deviceTypes';
import { formatDateTime, timeAgo } from '../lib/format';
import { PERM, can, lockHint } from '../lib/permissions';
import { useNow } from '../lib/useNow';
import { Banner, Button, EmptyState, ErrorState, FadeValue, Locked, Skeleton, TextField, Toggle } from './ui';
import { useToast, useToastMutate } from './Toast';

/** Driver sub-tabs. */
export const DRIVER_TAB = Object.freeze({ DATA: 'data', SETTINGS: 'settings', TEST: 'test' });

// Icon from what the hardware is (id, model, name), else from its `kind`.
const ICON_HINTS = [
  [/lcd|display|oled|screen/, Monitor],
  [/buzzer|beep|piezo/, Bell],
  [/player|mp3|audio|speaker/, Music],
  [/button|key/, CircleDot],
];
const KIND = {
  sensor: { Icon: Thermometer, color: 'var(--temp)' },
  clock: { Icon: Clock3, color: 'var(--accent)' },
  output: { Icon: Cpu, color: 'var(--hum)' },
  input: { Icon: CircleDot, color: 'var(--text-2)' },
};
function driverLook(driver) {
  const kind = KIND[driver.kind] ?? { Icon: Cpu, color: 'var(--text-2)' };
  const text = `${driver.id} ${driver.model ?? ''} ${driver.name ?? ''}`.toLowerCase();
  const hint = ICON_HINTS.find(([re]) => re.test(text));
  return { Icon: hint ? hint[1] : kind.Icon, color: kind.color };
}

const RESULT_BADGE = {
  [RUN_STATUS.PASSED]: ['badge-online', 'Passed'],
  [RUN_STATUS.FAILED]: ['badge-offline', 'Failed'],
  [RUN_STATUS.ERROR]: ['badge-offline', 'Error'],
  [RUN_STATUS.STOPPED]: ['badge-muted', 'Stopped'],
};

/**
 * The Drivers tab of Device settings: one expandable card per hardware driver. `view` = `{open, sub}` (open
 * driver id, sub-tab per driver) is held by the parent so the Device tab can jump to a driver's settings.
 */
/** `visible: false` while the tab is hidden: the cards stay mounted (unsaved input survives) but stop watching. */
export function DriverList({ device, drivers, stale, query, view, onView, visible = true }) {
  const noun = deviceNoun(device);
  const online = !!device.online && !stale;

  if (query.isPending) return <DriverListSkeleton />;
  if (query.isError && !drivers.length) {
    return <ErrorState title="Couldn't load the drivers" error={query.error} onRetry={() => query.refetch()} />;
  }

  const lastReport = drivers.map((d) => d.sample_at ?? d.updated_at).filter(Boolean).sort().pop();

  return (
    <>
      {!online && (
        <Banner tone="info">
          {device.name} is offline.{lastReport ? ` You're seeing the last report from ${formatDateTime(lastReport)}.` : ''} Tests and
          saving come back when it reconnects.
        </Banner>
      )}
      {drivers.length === 0 ? (
        <EmptyState
          icon={<Cpu size={22} />}
          title="No drivers reported"
          text={`This ${noun}'s firmware doesn't report any drivers. Firmware with driver support lists its hardware here.`}
        />
      ) : (
        <>
          <p className="drv-intro">
            Each part of the {noun} has a driver in the firmware. It reports what it measures, which settings it takes and
            which tests you can run from here.
          </p>
          <div className="drv-list">
            {drivers.map((d) => (
              <DriverCard
                key={d.id}
                device={device}
                driver={d}
                online={online}
                visible={visible}
                open={view.open === d.id}
                sub={view.sub[d.id] ?? DRIVER_TAB.DATA}
                onToggleOpen={() => onView({ ...view, open: view.open === d.id ? null : d.id })}
                onSub={(sub) => onView({ ...view, sub: { ...view.sub, [d.id]: sub } })}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function DriverListSkeleton() {
  return (
    <div className="drv-list" aria-busy="true" aria-label="Loading drivers">
      {[0, 1, 2].map((i) => (
        <div key={i} className="drv">
          <div className="drv-head">
            <Skeleton width={40} height={40} radius={12} />
            <div style={{ flex: 1 }}>
              <Skeleton width="40%" height={16} />
              <Skeleton width="65%" height={12} style={{ marginTop: 8 }} />
            </div>
            <Skeleton width={52} height={32} radius={16} />
          </div>
        </div>
      ))}
    </div>
  );
}

function StateBadge({ driver }) {
  if (driver.running && driver.sample?.last_error) return <span className="badge badge-error"><span className="badge-dot" aria-hidden="true" />Error</span>;
  if (!driver.running) return <span className="badge badge-muted"><span className="badge-dot" aria-hidden="true" />Stopped</span>;
  return (
    <span className="badge badge-online">
      <span className="badge-dot" aria-hidden="true" />
      {driver.stoppable === false ? 'Active · always on' : 'Active'}
    </span>
  );
}

function DriverCard({ device, driver, online, visible, open, sub, onToggleOpen, onSub }) {
  const bodyId = useId();
  const confirmId = useId();
  const [confirming, setConfirming] = useState(false);
  const setRunning = useSetDriverRunning(device.id);
  const run = useToastMutate();
  const noun = deviceNoun(device);
  const describe = (err) => describeError(err, undefined, noun);
  const canControl = can(device, PERM.CONTROL);
  const canSettings = can(device, PERM.SETTINGS);
  const { Icon, color } = driverLook(driver);
  const hw = [driver.model, driver.bus].filter(Boolean).join(' · ');
  const switchLabel = `${driver.name} driver running`;

  const setTo = (running) => {
    setConfirming(false);
    run(setRunning, { driverId: driver.id, running }, { action: `${running ? 'start' : 'stop'} ${driver.name}`, describe });
  };

  let control;
  if (driver.stoppable === false) {
    control = (
      <span title="Can't be stopped" className="drv-switch">
        <Toggle checked disabled label={`${driver.name} driver, always on`} />
      </span>
    );
  } else if (!canControl) {
    control = (
      <Locked hint={lockHint(PERM.CONTROL)} className="drv-switch tip-down">
        <Toggle checked={driver.running} locked label={switchLabel} />
      </Locked>
    );
  } else {
    control = (
      <span className="drv-switch" title={online ? undefined : `Needs the ${noun} online`}>
        <Toggle
          checked={driver.running}
          disabled={!online || setRunning.isPending}
          label={switchLabel}
          onChange={(on) => (on ? setTo(true) : setConfirming(true))}
        />
      </span>
    );
  }

  // A sub-tab the user lost access to falls back to Data.
  const shown =
    (sub === DRIVER_TAB.SETTINGS && !canSettings) || (sub === DRIVER_TAB.TEST && !canControl) ? DRIVER_TAB.DATA : sub;
  const pins = Object.entries(driver.pins ?? {});

  return (
    <div className={`drv ${open ? 'open' : ''}`}>
      <div className="drv-head">
        <button type="button" className="drv-btn" aria-expanded={open} aria-controls={bodyId} onClick={onToggleOpen}>
          <span className="drv-icon" style={{ color }} aria-hidden="true">
            <Icon size={20} strokeWidth={1.75} />
          </span>
          <span className="drv-title">
            <span className="drv-name-row">
              <span className="drv-name">{driver.name}</span>
              <StateBadge driver={driver} />
            </span>
            <span className="drv-sub">
              <span className="mono">{driver.id}</span>
              {hw && ` · ${hw}`}
            </span>
          </span>
          <ChevronDown size={18} className="drv-chev" aria-hidden="true" />
        </button>
        {control}
      </div>

      {confirming && (
        <div className="drv-confirm" role="alertdialog" aria-labelledby={confirmId}>
          <div>
            <div id={confirmId} className="drv-confirm-title">
              Stop {driver.name}?
            </div>
            <p>{driver.description || 'It stays stopped until you turn it on again.'}</p>
          </div>
          <div className="drv-confirm-actions">
            <Button variant="secondary" onClick={() => setConfirming(false)} autoFocus>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => setTo(false)}>
              Stop driver
            </Button>
          </div>
        </div>
      )}

      {open && (
        <div id={bodyId} className="drv-body">
          {driver.description && <p className="drv-desc">{driver.description}</p>}
          {pins.length > 0 && (
            <p className="drv-pins">
              Pins: {pins.map(([k, v]) => `${k} ${v}`).join(' · ')}
            </p>
          )}
          <div className="tabs drv-tabs" role="tablist" aria-label={`${driver.name} driver`}>
            <SubTab label="Data" selected={shown === DRIVER_TAB.DATA} onSelect={() => onSub(DRIVER_TAB.DATA)} />
            <SubTab
              label="Settings"
              selected={shown === DRIVER_TAB.SETTINGS}
              lockedPerm={canSettings ? null : PERM.SETTINGS}
              onSelect={() => onSub(DRIVER_TAB.SETTINGS)}
            />
            <SubTab
              label="Test"
              selected={shown === DRIVER_TAB.TEST}
              lockedPerm={canControl ? null : PERM.CONTROL}
              onSelect={() => onSub(DRIVER_TAB.TEST)}
            />
          </div>

          {!driver.running && (
            <div className="drv-note" role="note">
              <Pause size={18} aria-hidden="true" />
              <span>{driver.name} is stopped. Turn it on to read live data and run tests.</span>
            </div>
          )}

          {shown === DRIVER_TAB.DATA && <DriverData device={device} driver={driver} online={online} visible={visible} />}
          {shown === DRIVER_TAB.SETTINGS && <DriverSettingsForm device={device} driver={driver} online={online} />}
          {shown === DRIVER_TAB.TEST && <DriverTests device={device} driver={driver} online={online} />}
        </div>
      )}
    </div>
  );
}

function SubTab({ label, selected, lockedPerm, onSelect }) {
  if (lockedPerm) {
    return (
      <Locked hint={lockHint(lockedPerm)} className="drv-tab-lock">
        <button type="button" role="tab" className="tab" aria-selected="false" aria-disabled="true">
          {label}
        </button>
      </Locked>
    );
  }
  return (
    <button type="button" role="tab" className="tab" aria-selected={selected} onClick={onSelect}>
      {label}
    </button>
  );
}

function DriverData({ device, driver, online, visible }) {
  const live = online && driver.running && !!driver.stream;
  useDriverWatch(device.id, driver.id, live && visible);
  const tiles = sampleTiles(driver);
  const lastError = driver.sample?.last_error;

  return (
    <>
      <div className="drv-data" style={{ opacity: driver.running ? 1 : 0.5 }}>
        {tiles.length ? (
          <div className="drv-tiles">
            {tiles.map((t) => (
              <div key={t.key} className="drv-tile" title={t.description}>
                <div className="drv-tile-label">{t.label}</div>
                <div className={`drv-tile-value num ${t.mono ? 'mono' : ''} ${t.tone ? `tone-${t.tone}` : ''}`}>
                  <FadeValue value={t.text} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="drv-empty">No data reported yet.</p>
        )}
        <SampleAge driver={driver} online={online} live={live} />
      </div>
      {lastError && <Banner tone="warn">Last error: {String(lastError)}</Banner>}
      {driver.stoppable === false && (
        <div className="drv-info">
          <Info size={16} aria-hidden="true" />
          <span>
            <b>Always on.</b> This driver can&apos;t be stopped.
          </span>
        </div>
      )}
    </>
  );
}

function SampleAge({ driver, online, live }) {
  const now = useNow();
  const ago = driver.sample_at ? timeAgo(driver.sample_at, now) : null;
  let text;
  if (!online) text = ago ? `Last report ${ago}` : 'No report yet';
  else if (!driver.running) text = 'Stopped';
  else if (!ago) text = 'Waiting for the first reading';
  else text = live ? `Live · updated ${ago}` : `Updated ${ago}`;
  return (
    <div className="drv-age">
      <span className={`drv-dot ${live ? 'live' : ''}`} aria-hidden="true" />
      {text}
    </div>
  );
}

const fieldDefault = (f, settings) => {
  const v = settings?.[f.key] ?? f.default;
  if (v !== undefined && v !== null) return v;
  if (controlFor(f) === 'toggle') return false;
  if (controlFor(f) === 'range') return f.min;
  return '';
};

function DriverSettingsForm({ device, driver, online }) {
  const schema = Array.isArray(driver.settings_schema) ? driver.settings_schema : [];
  const [values, setValues] = useState(() => Object.fromEntries(schema.map((f) => [f.key, fieldDefault(f, driver.settings)])));
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(null); // 'saved' | {error}
  const update = useUpdateDriverSettings(device.id);
  const noun = deviceNoun(device);
  const formId = useId();

  if (!schema.length) return <p className="drv-empty">This driver has no settings.</p>;

  const changed = changedSettings(schema, driver.settings, values);
  const dirty = Object.keys(changed).length > 0;
  const set = (key, value) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setStatus(null);
  };

  const save = () => {
    setStatus(null);
    update.mutate(
      { driverId: driver.id, values: changed },
      {
        onSuccess: () => setStatus('saved'),
        onError: (err) => {
          setErrors(fieldErrors(err));
          setStatus({ error: describeError(err, undefined, noun) });
        },
      },
    );
  };

  let note = null;
  if (status === 'saved' && !dirty) {
    note = (
      <span className="drv-save-note ok" role="status">
        <Check size={16} aria-hidden="true" />
        Sent to device
      </span>
    );
  } else if (status?.error) {
    note = (
      <span className="drv-save-note err" role="alert">
        {status.error}
      </span>
    );
  } else if (!online) {
    note = <span className="drv-save-note">Needs the {noun} online</span>;
  } else if (!dirty) {
    note = <span className="drv-save-note">No changes</span>;
  }

  return (
    <div className="drv-form">
      {schema.map((f) => (
        <SettingField
          key={f.key}
          id={`${formId}-${f.key}`}
          field={f}
          value={values[f.key]}
          error={errors[f.key]}
          onChange={(v) => set(f.key, v)}
        />
      ))}
      <div className="drv-save">
        {note}
        <Button variant="primary" loading={update.isPending} disabled={!dirty || !online} onClick={save}>
          {update.isPending ? 'Sending' : status?.error && dirty ? 'Try again' : `Save ${driver.name}`}
        </Button>
      </div>
    </div>
  );
}

function SettingField({ id, field, value, error, onChange }) {
  const label = keyLabel(field.key);
  const help = field.description;
  const control = controlFor(field);

  if (control === 'toggle') {
    return (
      <div className="drv-toggle-row">
        <span>
          <span className="drv-toggle-label">{label}</span>
          {help && <span className="hint">{help}</span>}
          {error && <span className="field-error">{error}</span>}
        </span>
        <Toggle checked={!!value} label={label} onChange={onChange} />
      </div>
    );
  }
  if (control === 'range') {
    return (
      <div className="field" style={{ gap: 2 }}>
        <div className="drv-range-head">
          <label htmlFor={id} className="label">
            {label}
          </label>
          <span className="num drv-range-value">{formatSetting(field, Number(value))}</span>
        </div>
        <input
          id={id}
          className="range"
          type="range"
          min={field.min}
          max={field.max}
          step={stepFor(field)}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-valuetext={formatSetting(field, Number(value))}
          aria-describedby={help || error ? `${id}-help` : undefined}
          aria-invalid={error ? true : undefined}
        />
        {(error || help) && (
          <span id={`${id}-help`} className={error ? 'field-error' : 'hint'}>
            {error || help}
          </span>
        )}
      </div>
    );
  }
  return (
    <TextField
      id={id}
      label={field.unit ? `${label} (${field.unit})` : label}
      type={control === 'number' ? 'number' : 'text'}
      inputMode={control === 'number' ? 'decimal' : undefined}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      hint={help}
      error={error}
    />
  );
}

function DriverTests({ device, driver, online }) {
  const runsQuery = useDriverRuns(device.id, driver.id);
  const runTest = useRunDriverTest(device.id);
  const stopTest = useStopDriverTest(device.id);
  const run = useToastMutate();
  const [cleared, setCleared] = useState(null);
  const noun = deviceNoun(device);
  const describe = (err) => describeError(err, undefined, noun);
  const tests = Array.isArray(driver.tests) ? driver.tests : [];
  const runs = runsQuery.data ?? [];
  const active = runs.find(isActiveRun);
  const results = lastResults(runs);
  const latest = runs[0];
  const lines = latest && latest.id !== cleared ? runLog(latest) : [];

  if (!tests.length) return <p className="drv-empty">This driver has no tests.</p>;

  let blocked = null;
  if (!online) blocked = `Needs the ${noun} online`;
  else if (!driver.running) blocked = 'Turn the driver on to run tests';

  return (
    <>
      <div className="trows">
        {tests.map((t) => (
          <TestRow
            key={t.id}
            test={t}
            device={device}
            driver={driver}
            result={results[t.id]}
            active={active}
            blocked={blocked}
            pending={runTest.isPending && runTest.variables?.test === t.id}
            stopping={stopTest.isPending}
            runTest={runTest}
            onRan={() => setCleared(null)}
            onStop={() => run(stopTest, { driverId: driver.id }, { action: 'stop the test', describe })}
          />
        ))}
      </div>
      <div className="drv-output">
        <div className="drv-output-head">
          <span className="label">Output</span>
          <button type="button" className="btn btn-quiet drv-clear" onClick={() => setCleared(latest?.id ?? null)} disabled={!lines.length}>
            Clear
          </button>
        </div>
        <div className="drv-log mono" role="log" aria-live="polite" aria-label={`${driver.name} test output`}>
          {runsQuery.isPending ? (
            <Skeleton width="60%" height={12} />
          ) : runsQuery.isError ? (
            <span className="tone-muted">Couldn&apos;t load past runs.</span>
          ) : lines.length ? (
            lines.map((l) => (
              <div key={l.key} className="drv-log-line">
                <span className="tone-dim">{l.time}</span>
                <span className={`tone-${l.tone}`}>{l.text}</span>
              </div>
            ))
          ) : (
            <span className="tone-dim">Run a test to see what the device answers.</span>
          )}
        </div>
      </div>
    </>
  );
}

function TestRow({ test, device, driver, result, active, blocked, pending, stopping, runTest, onRan, onStop }) {
  const inputs = Array.isArray(test.inputs) ? test.inputs : [];
  const [values, setValues] = useState(() => Object.fromEntries(inputs.map((f) => [f.key, f.default ?? (controlFor(f) === 'toggle' ? false : '')])));
  const [errors, setErrors] = useState({});
  const toast = useToast();
  const baseId = useId();
  const noun = deviceNoun(device);
  const label = testLabel(test.id);
  const mine = active?.test === test.id;

  const start = () => {
    setErrors({});
    runTest.mutate(
      { driverId: driver.id, test: test.id, input: testInput(test, values) },
      {
        onSuccess: onRan,
        onError: (err) => {
          const fields = fieldErrors(err);
          if (Object.keys(fields).length) setErrors(fields);
          else toast.error(`Couldn't run ${label} — ${describeError(err, undefined, noun)}`);
        },
      },
    );
  };

  let help = test.description;
  if (mine) help = active.status === RUN_STATUS.QUEUED ? 'Queued · waiting for the device' : 'Running…';
  else if (active) help = 'Other tests wait while one runs';
  else if (blocked) help = blocked;

  let action;
  if (mine && test.stoppable !== false && active.status === RUN_STATUS.RUNNING) {
    action = (
      <Button variant="danger-outline" className="trow-btn" loading={stopping} onClick={onStop}>
        {!stopping && <Square size={14} fill="currentColor" aria-hidden="true" />}
        Stop
      </Button>
    );
  } else {
    const busy = pending || mine;
    action = (
      <Button variant="secondary" className="trow-btn" loading={busy} disabled={!!blocked || !!active} onClick={start}>
        {!busy && <Play size={14} fill="currentColor" aria-hidden="true" />}
        {busy ? (active?.status === RUN_STATUS.QUEUED ? 'Queued' : 'Running') : 'Run'}
      </Button>
    );
  }

  const badge = result && !mine ? RESULT_BADGE[result.status] : null;

  return (
    <div className="trow">
      <div className="trow-main">
        <div className="trow-title">
          <span>{label}</span>
          {badge && <span className={`badge ${badge[0]}`}>{badge[1]}</span>}
        </div>
        <div className="hint">{help}</div>
        {badge && result.message && <div className="hint trow-msg">{result.message}</div>}
      </div>
      {inputs.length > 0 && (
        <div className="trow-inputs">
          {inputs.map((f) => {
            const id = `${baseId}-${f.key}`;
            const control = controlFor(f);
            const name = `${keyLabel(f.key)}${f.unit ? ` (${f.unit})` : ''}`;
            if (control === 'toggle') {
              return (
                <div key={f.key} className="trow-input">
                  <span className="label">{name}</span>
                  <Toggle checked={!!values[f.key]} label={name} onChange={(v) => setValues({ ...values, [f.key]: v })} disabled={!!blocked} />
                </div>
              );
            }
            const numeric = control !== 'text';
            return (
              <div key={f.key} className={`trow-input ${numeric ? 'num-input' : 'text-input'}`}>
                <label htmlFor={id} className="label">
                  {name}
                </label>
                <input
                  id={id}
                  className={`input mono ${errors[f.key] ? 'err' : ''}`}
                  type={numeric ? 'number' : 'text'}
                  inputMode={numeric ? 'numeric' : undefined}
                  min={numeric ? f.min : undefined}
                  max={numeric ? f.max : undefined}
                  step={numeric ? stepFor(f) : undefined}
                  maxLength={numeric ? undefined : 255}
                  placeholder={f.default != null ? String(f.default) : undefined}
                  title={f.description}
                  value={values[f.key] ?? ''}
                  disabled={!!blocked}
                  aria-invalid={errors[f.key] ? true : undefined}
                  aria-describedby={errors[f.key] ? `${id}-err` : undefined}
                  onChange={(e) => {
                    setValues({ ...values, [f.key]: e.target.value });
                    setErrors({ ...errors, [f.key]: undefined });
                  }}
                />
                {errors[f.key] && (
                  <span id={`${id}-err`} className="field-error">
                    {errors[f.key]}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="trow-action">{action}</div>
    </div>
  );
}
