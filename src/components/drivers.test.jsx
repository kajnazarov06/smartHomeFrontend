import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/endpoints';
import { ApiError } from '../api/client';
import { createTestQueryClient, renderWithProviders } from '../test/utils';
import { alarmsResponse, makeDevice, makeDriver, makeMember, makeOwner, makeRtcDriver, makeRun, validationError } from '../test/fixtures';
import { DeviceSettings } from '../pages/DeviceSettings';

vi.mock('../api/endpoints');

function setup({ device = makeDevice(), drivers = [makeDriver(), makeRtcDriver()], stale = false, user = makeOwner(), driversError } = {}) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(['devices'], [device]);
  queryClient.setQueryData(['device', device.id], device);
  api.alarms.mockResolvedValue(alarmsResponse([]));
  if (driversError) api.drivers.mockRejectedValue(driversError);
  else api.drivers.mockResolvedValue({ data: drivers, meta: { stale } });
  api.watchDriver.mockResolvedValue({ expires_in: 60 });
  api.driverRuns.mockResolvedValue([]);
  renderWithProviders(<DeviceSettings device={device} onClose={vi.fn()} />, {
    route: '/devices/clk-1',
    path: '/devices/:id',
    queryClient,
    user,
  });
  return { queryClient };
}

const panel = () => screen.getByRole('dialog', { name: 'Device settings' });

async function openDrivers() {
  await userEvent.click(within(panel()).getByRole('tab', { name: /Drivers/ }));
  return screen.findByRole('button', { name: /Room climate sensor/ });
}

async function openCard(sub) {
  const card = await openDrivers();
  await userEvent.click(card);
  if (sub) await userEvent.click(screen.getByRole('tab', { name: sub }));
}

describe('Drivers tab', () => {
  it('lists the drivers with their state and count', async () => {
    setup();
    expect(await within(panel()).findByRole('tab', { name: /Drivers 2/ })).toBeInTheDocument();
    await openDrivers();
    expect(screen.getByRole('button', { name: /Real-time clock/ })).toHaveTextContent('Active · always on');
    expect(screen.getByRole('switch', { name: 'Real-time clock driver, always on' })).toBeDisabled();
  });

  it('shows the latest sample and watches the stream while Data is open', async () => {
    setup();
    await openCard();
    expect(screen.getByText('22.4 °C')).toBeInTheDocument();
    expect(screen.getByText('41 %')).toBeInTheDocument();
    await waitFor(() => expect(api.watchDriver).toHaveBeenCalledWith('clk-1', 'dht11'));
  });

  it('asks before stopping a driver', async () => {
    setup();
    api.setDriverRunning.mockResolvedValue(makeDriver({ running: false }));
    await openDrivers();
    await userEvent.click(screen.getByRole('switch', { name: 'Room climate sensor driver running' }));
    expect(api.setDriverRunning).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop driver' }));
    expect(api.setDriverRunning).toHaveBeenCalledWith('clk-1', 'dht11', false);
    await waitFor(() => expect(screen.getByRole('button', { name: /Room climate sensor/ })).toHaveTextContent('Stopped'));
  });

  it('saves only the changed settings', async () => {
    setup();
    api.updateDriverSettings.mockResolvedValue(makeDriver({ settings: { temperature_offset_c: -1.5, humidity_offset_pct: 0 } }));
    await openCard('Settings');
    const save = screen.getByRole('button', { name: 'Save Room climate sensor' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('slider', { name: 'Temperature offset' }), { target: { value: '-1.5' } });
    await userEvent.click(save);
    expect(api.updateDriverSettings).toHaveBeenCalledWith('clk-1', 'dht11', { temperature_offset_c: -1.5 });
    expect(await screen.findByText('Sent to device')).toBeInTheDocument();
  });

  it('shows a rejected setting next to its field and keeps the input', async () => {
    setup();
    api.updateDriverSettings.mockRejectedValue(validationError({ temperature_offset_c: ['Too cold.'] }));
    await openCard('Settings');
    const slider = screen.getByRole('slider', { name: 'Temperature offset' });
    fireEvent.change(slider, { target: { value: '3' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save Room climate sensor' }));
    expect(await screen.findByText('Too cold.')).toBeInTheDocument();
    expect(slider).toHaveValue('3');
  });

  it('runs a test with its inputs and shows the last run', async () => {
    setup();
    api.driverRuns.mockResolvedValue([makeRun()]);
    api.runDriverTest.mockResolvedValue(makeRun({ id: 13, status: 'queued', events: [], input: { count: 3 } }));
    await openCard('Test');
    expect(await screen.findByText('reading 1/2: 22.4 °C, 41 %')).toBeInTheDocument();
    expect(screen.getByText('Passed')).toBeInTheDocument();
    const count = screen.getByRole('spinbutton', { name: 'Count' });
    await userEvent.clear(count);
    await userEvent.type(count, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(api.runDriverTest).toHaveBeenCalledWith('clk-1', 'dht11', 'read', { count: 3 });
    expect(await screen.findByText('Waiting for the device…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Queued' })).toBeDisabled();
  });

  it('offers Stop while a stoppable test runs', async () => {
    setup();
    api.driverRuns.mockResolvedValue([makeRun({ id: 13, status: 'running', events: [] })]);
    api.stopDriverTest.mockResolvedValue(makeRun({ id: 13, status: 'stopped', events: [] }));
    await openCard('Test');
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(api.stopDriverTest).toHaveBeenCalledWith('clk-1', 'dht11');
    expect(await screen.findByText('■ Stopped')).toBeInTheDocument();
  });

  it('toasts when another test is running on the device', async () => {
    setup();
    api.runDriverTest.mockRejectedValue(
      new ApiError({ message: 'Another test is running on this device.', status: 409, code: 'driver_test_running' }),
    );
    await openCard('Test');
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    expect(await screen.findByText("Couldn't run Read — Another test is running on this device")).toBeInTheDocument();
  });

  it('shows the last report and blocks tests while the device is offline', async () => {
    setup({ device: makeDevice({ online: false }), stale: true });
    await openCard('Test');
    expect(screen.getByText(/Bedroom is offline/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Run' })).toBeDisabled();
    expect(screen.getByText('Needs the clock online')).toBeInTheDocument();
  });

  it('says when the firmware reports no drivers', async () => {
    setup({ drivers: [] });
    await userEvent.click(within(panel()).getByRole('tab', { name: /Drivers/ }));
    expect(await screen.findByText('No drivers reported')).toBeInTheDocument();
  });

  it('shows a load error with Try again', async () => {
    setup({ driversError: new ApiError({ message: 'The server had a problem', status: 500 }) });
    await userEvent.click(within(panel()).getByRole('tab', { name: /Drivers/ }));
    expect(await screen.findByText("Couldn't load the drivers")).toBeInTheDocument();
    api.drivers.mockResolvedValue({ data: [makeDriver()], meta: { stale: false } });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /Room climate sensor/ })).toBeInTheDocument();
  });

  it('opens the display driver from the brightness hint', async () => {
    const lcd = makeDriver({
      id: 'lcd',
      name: 'Display',
      kind: 'output',
      settings: { brightness: 70 },
      settings_schema: [{ key: 'brightness', type: 'int', unit: '%', min: 0, max: 100, default: 100, description: 'Backlight' }],
    });
    setup({ drivers: [lcd] });
    await userEvent.click(await screen.findByRole('button', { name: 'Open Display' }));
    expect(screen.getByRole('tab', { name: /Drivers/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('slider', { name: 'Brightness' })).toHaveValue('70');
  });
});

describe('Settings tabs', () => {
  it('swaps only the body: the panel stays mounted and unsaved input survives', async () => {
    setup();
    const dialog = panel();
    const name = screen.getByRole('textbox', { name: 'Name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Office');
    await openDrivers();
    expect(panel()).toBe(dialog);
    expect(screen.queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
    await userEvent.click(within(panel()).getByRole('tab', { name: 'Device' }));
    expect(panel()).toBe(dialog);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Office');
  });
});

describe('Drivers tab — member permissions', () => {
  it('shows Data only: switch, Settings and Test are locked', async () => {
    setup({ device: makeDevice({ permissions: ['view'] }), user: makeMember() });
    expect(within(panel()).getByRole('tab', { name: 'Device' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(await screen.findByRole('button', { name: /Room climate sensor/ }));
    expect(screen.getByRole('switch', { name: 'Room climate sensor driver running, locked' })).toHaveAttribute('aria-disabled', 'true');
    const settings = screen.getByRole('tab', { name: 'Settings' });
    expect(settings).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(settings);
    expect(screen.queryByRole('slider', { name: 'Temperature offset' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Test' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('22.4 °C')).toBeInTheDocument();
  });

  it('lets a member with Control run tests but not change settings', async () => {
    setup({ device: makeDevice({ permissions: ['view', 'control'] }), user: makeMember() });
    await userEvent.click(await screen.findByRole('button', { name: /Room climate sensor/ }));
    expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('tab', { name: 'Test' }));
    expect(await screen.findByRole('button', { name: 'Run' })).toBeEnabled();
  });
});
