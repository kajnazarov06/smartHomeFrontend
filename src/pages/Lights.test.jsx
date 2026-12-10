import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/endpoints';
import { renderWithProviders } from '../test/utils';
import { makeBoard, makeDevice, makeLight, makeMember, makeOwner, unreachableError } from '../test/fixtures';
import { Lights } from './Lights';

vi.mock('../api/endpoints');

const BOARDS = [makeBoard(), makeBoard({ id: 'SW-2', name: 'Kitchen board', online: false })];
const LIGHTS = [
  makeLight({ id: 'a', name: 'Main room light', on: true }),
  makeLight({ id: 'b', channel: 2, name: 'Reading lamp' }),
  makeLight({ id: 'c', device_id: 'SW-2', name: 'Kitchen ceiling', room: 'Kitchen' }),
];

function setup({ devices = [makeDevice(), ...BOARDS], lights = LIGHTS, user = makeOwner() } = {}) {
  api.devices.mockResolvedValue(devices);
  api.lights.mockResolvedValue(lights);
  return renderWithProviders(<Lights />, { route: '/lights', path: '/lights', user });
}

describe('Lights', () => {
  it('groups lights by room with counts, and lists the boards', async () => {
    setup();
    const living = await screen.findByRole('region', { name: 'Living room' });
    expect(within(living).getByText('1 of 2 on')).toBeInTheDocument();
    expect(within(living).getByRole('button', { name: 'Main room light, On' })).toHaveAttribute('aria-pressed', 'true');
    const kitchen = screen.getByRole('region', { name: 'Kitchen' });
    expect(within(kitchen).getByRole('heading')).toHaveTextContent('Kitchen Offline');
    expect(screen.getByRole('button', { name: 'Kitchen ceiling, Offline' })).toBeDisabled();
    expect(screen.getByText('of 3 on · 2 switch boards', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Kitchen board')).toBeInTheDocument();
    expect(screen.queryByText('Bedroom')).not.toBeInTheDocument(); // clocks aren't boards
  });

  it('switches a light', async () => {
    setup();
    api.updateLight.mockResolvedValue(makeLight({ id: 'b', channel: 2, name: 'Reading lamp', on: true }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reading lamp, Off' }));
    expect(api.updateLight.mock.calls[0].slice(0, 2)).toEqual(['b', { on: true }]);
    expect(await screen.findByRole('button', { name: 'Reading lamp, On' })).toBeInTheDocument();
  });

  it('rolls back and offers Retry when the switch does not answer', async () => {
    setup();
    api.updateLight.mockRejectedValue(unreachableError());
    await userEvent.click(await screen.findByRole('button', { name: 'Reading lamp, Off' }));
    expect(await screen.findByText("Couldn't turn on Reading lamp — Switch didn't respond")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reading lamp, Off' })).toBeInTheDocument();
  });

  it('turns every light off', async () => {
    setup();
    api.allLightsOff.mockResolvedValue(LIGHTS.map((l) => ({ ...l, on: false })));
    const [allOff] = await screen.findAllByRole('button', { name: 'All off' });
    await userEvent.click(allOff);
    expect(await screen.findByText('All lights turned off')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Main room light, Off' })).toBeInTheDocument();
  });

  it('renames a light and moves it to another room', async () => {
    setup();
    api.updateLight.mockResolvedValue(makeLight({ id: 'b', channel: 2, name: 'Desk lamp', room: 'Bedroom' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Reading lamp' }));
    const name = screen.getByRole('textbox', { name: 'Light name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Desk lamp');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Room' }), 'Bedroom');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(api.updateLight.mock.calls[0].slice(0, 2)).toEqual(['b', { name: 'Desk lamp', room: 'Bedroom' }]);
    expect(await screen.findByText('Renamed to Desk lamp')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Bedroom' })).getByText('Desk lamp')).toBeInTheDocument();
  });

  it('keeps an empty name from being saved', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Reading lamp' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Light name' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Give this light a name.')).toBeInTheDocument();
    expect(api.updateLight).not.toHaveBeenCalled();
  });

  it('opens board settings without the clock-only fields', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Living room board settings' }));
    const panel = screen.getByRole('dialog', { name: 'Device settings' });
    expect(within(panel).getByRole('textbox', { name: 'Name' })).toHaveValue('Living room board');
    expect(within(panel).queryByLabelText('Time zone')).not.toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Remove device' })).toBeInTheDocument();
    expect(api.alarms).not.toHaveBeenCalled();
  });

  it('shows the empty state without switch boards and never asks for lights', async () => {
    setup({ devices: [makeDevice()] });
    expect(await screen.findByText('No lights yet')).toBeInTheDocument();
    expect(api.lights).not.toHaveBeenCalled();
  });

  it('shows an error with Try again', async () => {
    api.devices.mockResolvedValue(BOARDS);
    api.lights.mockRejectedValueOnce(unreachableError()).mockResolvedValueOnce(LIGHTS);
    renderWithProviders(<Lights />, { route: '/lights', path: '/lights', user: makeOwner() });
    expect(await screen.findByText("Couldn't load your lights")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Main room light, On' })).toBeInTheDocument();
  });
});

describe('Lights — member permissions', () => {
  it('locks lights without Control and hides rename and board settings without Settings', async () => {
    setup({
      user: makeMember(),
      devices: [makeBoard({ permissions: ['view'] })],
      lights: [makeLight({ id: 'a', on: true })],
    });
    const tile = await screen.findByRole('button', { name: 'Main room light, On, locked' });
    await userEvent.click(tile);
    expect(api.updateLight).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Rename Main room light' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Living room board settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'All off' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Add switch/ })).not.toBeInTheDocument();
  });

  it('lets a member with Control switch lights', async () => {
    setup({
      user: makeMember(),
      devices: [makeBoard({ permissions: ['view', 'control'] })],
      lights: [makeLight({ id: 'a' })],
    });
    api.updateLight.mockResolvedValue(makeLight({ id: 'a', on: true }));
    await userEvent.click(await screen.findByRole('button', { name: 'Main room light, Off' }));
    expect(api.updateLight).toHaveBeenCalledWith('a', { on: true });
  });

  it('tells a member with nothing shared that the owner adds switches', async () => {
    setup({ user: makeMember(), devices: [] });
    expect(await screen.findByText(/hasn't shared any switches with you yet/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add a switch' })).not.toBeInTheDocument();
  });
});
