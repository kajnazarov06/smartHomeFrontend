import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sun, SunDim, Trash2 } from 'lucide-react';
import { useIsOwner } from '../hooks/useAuth';
import { useRemoveDevice, useUpdateSettings } from '../hooks/useDevices';
import { useAlarms } from '../hooks/useAlarms';
import { useDrivers } from '../hooks/useDrivers';
import { ERR, describeError, fieldErrors, noResponseText } from '../api/client';
import { utcOffsetLabel } from '../lib/format';
import { driverWithSetting } from '../lib/drivers';
import { PERM, can, lockHint } from '../lib/permissions';
import { isSwitchBoard } from '../lib/lights';
import { CAP, deviceNoun } from '../lib/deviceTypes';
import { hasCap } from '../components/device';
import { DEVICE_NAME_MAX, deviceNameError } from '../lib/deviceName';
import { ConfirmDialog, SidePanel } from '../components/Modal';
import { DEFAULT_SNOOZE, SnoozeSelect } from '../components/alarms';
import { DRIVER_TAB, DriverList } from '../components/drivers';
import { Banner, Button, Locked, SelectField, TextField } from '../components/ui';
import { useToast, useToastMutate } from '../components/Toast';

function timeZones(current) {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = ['UTC', 'Europe/London', 'Europe/Berlin', 'Europe/Istanbul', 'Asia/Dubai', 'Asia/Tashkent', 'America/New_York'];
  }
  if (current && !zones.includes(current)) zones = [current, ...zones];
  return zones;
}

const TAB = Object.freeze({ DEVICE: 'device', DRIVERS: 'drivers' });
const tabId = (tab) => `settings-tab-${tab}`;
const panelId = (tab) => `settings-panel-${tab}`;

/**
 * Device settings side panel: a Device tab (name, clock settings, about, danger zone; needs Settings) and a
 * Drivers tab (the device's hardware drivers; View is enough).
 */
export function DeviceSettings({ device, onClose }) {
  const canSettings = can(device, PERM.SETTINGS);
  const [tab, setTab] = useState(canSettings ? TAB.DEVICE : TAB.DRIVERS);
  const [driverView, setDriverView] = useState({ open: null, sub: {} });
  const { drivers, stale, query: driversQuery } = useDrivers(device.id);
  const noun = deviceNoun(device);
  const onDevice = tab === TAB.DEVICE && canSettings;

  const openDriver = (id, sub) => {
    setTab(TAB.DRIVERS);
    setDriverView((v) => ({ open: id, sub: { ...v.sub, [id]: sub } }));
  };

  const tabs = (
    <div className="panel-tabs" role="tablist" aria-label="Device settings">
      {canSettings ? (
        <button
          type="button"
          role="tab"
          id={tabId(TAB.DEVICE)}
          aria-controls={panelId(TAB.DEVICE)}
          className="ptab"
          aria-selected={onDevice}
          onClick={() => setTab(TAB.DEVICE)}
        >
          Device
        </button>
      ) : (
        <Locked hint={lockHint(PERM.SETTINGS)} className="tip-down tip-left">
          <button type="button" role="tab" className="ptab" aria-selected="false" aria-disabled="true">
            Device
          </button>
        </Locked>
      )}
      <button
        type="button"
        role="tab"
        id={tabId(TAB.DRIVERS)}
        aria-controls={panelId(TAB.DRIVERS)}
        className="ptab"
        aria-selected={!onDevice}
        onClick={() => setTab(TAB.DRIVERS)}
      >
        Drivers
        {driversQuery.isSuccess && <span className="count num">{drivers.length}</span>}
      </button>
    </div>
  );

  const subtitle = (
    <>
      <span className={`dot ${device.online ? 'on' : ''}`} aria-hidden="true" />
      {device.name} · {device.online ? 'online' : 'offline'}
    </>
  );

  const form = useDeviceForm(device, onClose);

  return (
    <SidePanel
      wide
      title="Device settings"
      subtitle={subtitle}
      tabs={tabs}
      onClose={form.busy ? undefined : onClose}
      cancelText={onDevice ? 'Cancel' : 'Done'}
      footer={
        onDevice ? (
          <>
            <Button variant="secondary" className="hide-m" onClick={onClose} disabled={form.busy}>
              Cancel
            </Button>
            <Button variant="primary" style={{ minWidth: 96 }} loading={form.busy} onClick={form.save}>
              {form.busy ? 'Saving' : 'Save'}
            </Button>
          </>
        ) : (
          <span className="panel-note">Each driver saves its own settings. Tests run on the {noun} right away.</span>
        )
      }
    >
      {/* Both tabs stay mounted so switching keeps unsaved input; only the active one is shown. */}
      {canSettings && (
        <div id={panelId(TAB.DEVICE)} role="tabpanel" aria-labelledby={tabId(TAB.DEVICE)} className="tabpanel" hidden={!onDevice}>
          <DeviceTab
            device={device}
            form={form}
            drivers={drivers}
            driversLoaded={driversQuery.isSuccess}
            onOpenDriver={openDriver}
          />
        </div>
      )}
      <div id={panelId(TAB.DRIVERS)} role="tabpanel" aria-labelledby={tabId(TAB.DRIVERS)} className="tabpanel" hidden={onDevice}>
        <DriverList
          device={device}
          drivers={drivers}
          stale={stale}
          query={driversQuery}
          view={driverView}
          onView={setDriverView}
          visible={!onDevice}
        />
      </div>
    </SidePanel>
  );
}

/**
 * State and actions of the Device tab, held by the panel so its footer (Save) and the tab body share them and
 * switching tabs keeps unsaved input.
 */
function useDeviceForm(device, onClose) {
  const navigate = useNavigate();
  const toast = useToast();
  const run = useToastMutate();
  const update = useUpdateSettings(device.id);
  const remove = useRemoveDevice(device.id);
  const noun = deviceNoun(device);
  const describe = (err) => describeError(err, undefined, noun);
  const home = isSwitchBoard(device) ? '/lights' : '/';

  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const initial = {
    name: device.name,
    tz: device.settings?.tz || device.state?.tz || browserTz,
    brightness: device.settings?.brightness ?? 70,
    snooze_min: device.settings?.snooze_min ?? DEFAULT_SNOOZE,
  };
  const [values, setValues] = useState(initial);
  const [nameError, setNameError] = useState(null);
  const [unreachable, setUnreachable] = useState(false);

  const save = () => {
    const name = values.name.trim();
    const invalid = deviceNameError(name);
    if (invalid) {
      setNameError(invalid);
      return;
    }
    // Send only what changed; the device must accept it.
    const patch = {};
    if (name !== initial.name) patch.name = name;
    for (const k of ['tz', 'brightness', 'snooze_min']) if (values[k] !== initial[k]) patch[k] = values[k];
    if (!Object.keys(patch).length) return onClose();

    run(update, patch, {
      action: 'save settings',
      success: 'Settings saved',
      describe,
      onSuccess: onClose,
      onError: (err) => {
        if (fieldErrors(err).name) setNameError(fieldErrors(err).name);
      },
    });
  };

  const removeDevice = (force = false) =>
    remove.mutate(
      { force },
      {
        onSuccess: () => {
          toast.success(`${device.name} removed`);
          navigate(home, { replace: true });
        },
        onError: (err) => {
          if (err.code === ERR.DEVICE_UNREACHABLE) setUnreachable(true);
          else toast.error(`Couldn't remove device — ${describe(err)}`);
        },
      },
    );

  return {
    values,
    setValues,
    nameError,
    setNameError,
    save,
    busy: update.isPending,
    removeDevice,
    removing: remove.isPending,
    unreachable,
    setUnreachable,
  };
}

function DeviceTab({ device, form, drivers, driversLoaded, onOpenDriver }) {
  const owner = useIsOwner(); // only the owner can remove (unpair) a device
  const isClock = hasCap(device, CAP.CLOCK);
  const brightnessDriver = driverWithSetting(drivers, 'brightness');
  const { data: alarmData } = useAlarms(hasCap(device, CAP.ALARM) ? device.id : null);
  const noun = deviceNoun(device);
  const [confirming, setConfirming] = useState(false);
  const { values, setValues, nameError, setNameError, unreachable, setUnreachable } = form;

  const zones = useMemo(() => timeZones(values.tz), [values.tz]);
  const set = (k, parse = (v) => v) => (e) => setValues({ ...values, [k]: parse(e.target.value) });
  const alarmCount = alarmData?.alarms?.length ?? 0;

  return (
    <>
      {!device.online && (
        <Banner tone="info">The {noun} is offline. Settings can be saved once it&apos;s back online.</Banner>
      )}
      <TextField
        label="Name"
        value={values.name}
        maxLength={DEVICE_NAME_MAX}
        onChange={(e) => {
          set('name')(e);
          setNameError(null);
        }}
        error={nameError}
      />
      {isClock && (
        <>
          <SelectField label="Time zone" value={values.tz} onChange={set('tz')}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll('_', ' ')} ({utcOffsetLabel(z)})
              </option>
            ))}
          </SelectField>
          <div className="field" style={{ gap: 2 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <label htmlFor="st-bright" className="label">
                Display brightness
              </label>
              <span className="num" style={{ fontSize: 14, fontWeight: 500 }}>
                {values.brightness}%
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <SunDim size={18} color="var(--text-2)" aria-hidden="true" />
              <input
                id="st-bright"
                className="range"
                type="range"
                min="0"
                max="100"
                step="5"
                value={values.brightness}
                onChange={set('brightness', Number)}
                aria-valuetext={`${values.brightness}%`}
              />
              <Sun size={20} color="var(--text-2)" aria-hidden="true" />
            </div>
            {brightnessDriver && (
              <span className="hint">
                Same value as the {brightnessDriver.name} driver&apos;s brightness.{' '}
                <button type="button" className="link-btn" onClick={() => onOpenDriver(brightnessDriver.id, DRIVER_TAB.SETTINGS)}>
                  Open {brightnessDriver.name}
                </button>
              </span>
            )}
          </div>
          <SnoozeSelect label="Default snooze" value={values.snooze_min} onChange={(v) => setValues({ ...values, snooze_min: v })} />
        </>
      )}

      <AboutDevice device={device} drivers={drivers} driversLoaded={driversLoaded} />

      {owner && (
        <section className="danger-zone" aria-labelledby="st-danger">
          <h2 id="st-danger">Danger zone</h2>
          <p>
            {isSwitchBoard(device)
              ? `Removing the switch deletes its ${device.channels === 1 ? 'light' : 'lights'} from this app. You'll need to pair it again to use it.`
              : "Removing the clock deletes its alarms and history from this app. You'll need to pair it again to use it."}
          </p>
          <Button variant="danger-outline" onClick={() => setConfirming(true)}>
            <Trash2 size={18} aria-hidden="true" />
            Remove device
          </Button>
        </section>
      )}

      {confirming && (
        <ConfirmDialog
          destructive
          title={unreachable ? noResponseText(noun) : `Remove ${device.name}?`}
          icon={<Trash2 size={22} />}
          confirmLabel={unreachable ? 'Remove anyway' : 'Remove device'}
          loading={form.removing}
          onCancel={() => {
            setConfirming(false);
            setUnreachable(false);
          }}
          onConfirm={() => form.removeDevice(unreachable)}
        >
          <p>
            {unreachable
              ? `The app could not tell the ${noun} to forget it. If you remove it anyway, the ${noun} keeps its old pairing until you factory-reset it (hold the button for 10 seconds).`
              : isSwitchBoard(device)
                ? `The switch and its lights will be removed from your account. To use it again you'll need to pair it with a new code.`
                : `The clock will be removed from your account${alarmCount ? ` and its ${alarmCount} ${alarmCount === 1 ? 'alarm' : 'alarms'} deleted` : ''}. To use it again you'll need to pair it with a new code from the clock's screen.`}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

function AboutDevice({ device, drivers, driversLoaded }) {
  const rssi = device.state?.wifi_rssi;
  const facts = [
    ['Model', device.type_label],
    ['Firmware', device.fw_version],
    ['Device ID', device.id, true],
    ['IP address', device.last_ip],
    ['Wi-Fi', Number.isFinite(rssi) ? `${rssi} dBm` : null],
    ['Drivers', driversLoaded ? `${drivers.length} reported · ${drivers.filter((d) => d.running).length} active` : null],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!facts.length) return null;
  return (
    <section className="about" aria-labelledby="st-about">
      <h2 id="st-about" className="sect">
        About this device
      </h2>
      <dl className="facts">
        {facts.map(([k, v, mono]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className={mono ? 'mono' : 'num'}>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
