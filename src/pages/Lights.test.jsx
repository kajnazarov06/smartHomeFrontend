import { describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/endpoints';
import { renderWithProviders } from '../test/utils';
import { settlePress } from '../lib/lightPresses';
import { makeBoard, makeDevice, makeLight, makePress, makeMember, makeOwner, unreachableError } from '../test/fixtures';
import { Lights } from './Lights';

vi.mock('../api/endpoints');

const BOARDS = [makeBoard(), makeBoard({ id: 'SW-2', name: 'Kitchen board', online: false })];
const LIGHTS = [
  makeLight({ id: 'a', name: 'Main room light' }),
  makeLight({ id: 'b', button: 2, name: 'Reading lamp' }),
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
    expect(within(living).getByText('2 lights')).toBeInTheDocument();
    expect(within(living).getByRole('button', { name: 'Press Main room light' })).toHaveAccessibleDescription('Ready');
    const kitchen = screen.getByRole('region', { name: 'Kitchen' });
    expect(within(kitchen).getByRole('heading')).toHaveTextContent('Kitchen Offline');
    expect(screen.getByRole('button', { name: 'Press Kitchen ceiling' })).toBeDisabled();
    expect(screen.getByText('3 lights · 2 switch boards')).toBeInTheDocument();
    expect(screen.getByText('SW-1 · 2 buttons', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Kitchen board')).toBeInTheDocument();
    expect(screen.queryByText('Bedroom')).not.toBeInTheDocument(); // clocks aren't boards
    expect(screen.queryByRole('button', { name: 'All off' })).not.toBeInTheDocument();
  });

  it("presses a light and shows what the board answered", async () => {
    setup();
    api.pressLight.mockResolvedValue(makePress({ light_id: 'b', status: 'done', on: true }));
    const tile = await screen.findByRole('button', { name: 'Press Reading lamp' });
    await userEvent.click(tile);
    expect(api.pressLight.mock.calls[0][0]).toBe('b');
    await waitFor(() => expect(tile).toHaveAccessibleDescription('Turned on'));
    expect(tile).toHaveClass('on');
    expect(api.updateLight).not.toHaveBeenCalled();
  });

  it("says Pressed when the board doesn't tell the new state", async () => {
    setup();
    api.pressLight.mockResolvedValue(makePress({ light_id: 'b', status: 'done', on: null }));
    const tile = await screen.findByRole('button', { name: 'Press Reading lamp' });
    await userEvent.click(tile);
    await waitFor(() => expect(tile).toHaveAccessibleDescription('Pressed'));
    expect(tile).not.toHaveClass('on');
  });

  it('shows Pressing… until the queued press finishes', async () => {
    setup();
    api.pressLight.mockResolvedValue(makePress({ light_id: 'b' }));
    const tile = await screen.findByRole('button', { name: 'Press Reading lamp' });
    await userEvent.click(tile);
    await waitFor(() => expect(tile).toHaveAccessibleDescription('Pressing…'));
    act(() => settlePress(makePress({ light_id: 'b', status: 'done', on: false })));
    await waitFor(() => expect(tile).toHaveAccessibleDescription('Turned off'));
  });

  it("says when the board was too busy to take the press", async () => {
    setup();
    api.pressLight.mockResolvedValue(makePress({ light_id: 'b' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Press Reading lamp' }));
    await waitFor(() => expect(api.pressLight).toHaveBeenCalled());
    act(() => settlePress(makePress({ status: 'failed', error: { code: 'press_expired', message: 'busy' } })));
    expect(await screen.findByText("Couldn't press Reading lamp — Switch was busy, try again")).toBeInTheDocument();
  });

  it('offers Retry when the switch does not answer', async () => {
    setup();
    api.pressLight.mockRejectedValue(unreachableError());
    await userEvent.click(await screen.findByRole('button', { name: 'Press Reading lamp' }));
    expect(await screen.findByText("Couldn't press Reading lamp — Switch didn't respond")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Press Reading lamp' })).toHaveAccessibleDescription('Ready');
  });

  it('renames a light and moves it to another room', async () => {
    setup();
    api.updateLight.mockResolvedValue(makeLight({ id: 'b', button: 2, name: 'Desk lamp', room: 'Bedroom' }));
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
    expect(await screen.findByRole('button', { name: 'Press Main room light' })).toBeInTheDocument();
  });
});

describe('Lights — member permissions', () => {
  it('locks lights without Control and hides rename and board settings without Settings', async () => {
    setup({
      user: makeMember(),
      devices: [makeBoard({ permissions: ['view'] })],
      lights: [makeLight({ id: 'a' })],
    });
    const tile = await screen.findByRole('button', { name: 'Press Main room light, locked' });
    await userEvent.click(tile);
    expect(api.pressLight).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Rename Main room light' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Living room board settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Add switch/ })).not.toBeInTheDocument();
  });

  it('lets a member with Control press lights', async () => {
    setup({
      user: makeMember(),
      devices: [makeBoard({ permissions: ['view', 'control'] })],
      lights: [makeLight({ id: 'a' })],
    });
    api.pressLight.mockResolvedValue(makePress({ light_id: 'a', status: 'done', on: false }));
    await userEvent.click(await screen.findByRole('button', { name: 'Press Main room light' }));
    expect(api.pressLight.mock.calls[0][0]).toBe('a');
    expect(await screen.findByText('Turned off')).toBeInTheDocument();
  });

  it('tells a member with nothing shared that the owner adds switches', async () => {
    setup({ user: makeMember(), devices: [] });
    expect(await screen.findByText(/hasn't shared any switches with you yet/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add a switch' })).not.toBeInTheDocument();
  });
});
