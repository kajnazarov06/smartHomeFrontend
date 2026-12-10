import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/endpoints';
import { renderWithProviders } from '../test/utils';
import { makeBoard, makeDevice, makeLight, makeMember, makeOwner, unreachableError } from '../test/fixtures';
import { Dashboard } from './Dashboard';

vi.mock('../api/endpoints');

const render = (route = '/', user = makeOwner()) => renderWithProviders(<Dashboard />, { route, user });

describe('Dashboard', () => {
  it('shows skeletons while loading', () => {
    api.devices.mockReturnValue(new Promise(() => {}));
    render();
    expect(screen.getAllByLabelText('Loading device')).toHaveLength(3);
  });

  it('shows the empty state', async () => {
    api.devices.mockResolvedValue([]);
    render();
    expect(await screen.findByText('No devices yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add your first device' })).toHaveAttribute('href', '/devices/add');
  });

  it('shows an error with Try again', async () => {
    api.devices.mockRejectedValueOnce(unreachableError()).mockResolvedValueOnce([makeDevice()]);
    render();
    expect(await screen.findByText("Couldn't load your devices")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Bedroom')).toBeInTheDocument();
  });

  it('lists devices with an online count', async () => {
    api.devices.mockResolvedValue([makeDevice(), makeDevice({ id: 'clk-2', name: 'Kitchen', online: false })]);
    render();
    expect(await screen.findByText('2 devices · 1 online')).toBeInTheDocument();
    expect(screen.getByText('Kitchen')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add device' })).toBeInTheDocument();
  });

  it('highlights a just-added device', async () => {
    api.devices.mockResolvedValue([makeDevice()]);
    render({ pathname: '/', state: { highlight: 'clk-1' } });
    expect(await screen.findByText('New')).toBeInTheDocument();
  });

  it('shows one Lights card instead of switch-board cards', async () => {
    api.devices.mockResolvedValue([makeDevice(), makeBoard()]);
    api.lights.mockResolvedValue([
      makeLight({ id: 'a', on: true }),
      makeLight({ id: 'b', channel: 2, name: 'Reading lamp' }),
    ]);
    render();
    expect(await screen.findByText('1 device · 1 online · 2 lights on 1 switch board')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lights' })).toHaveAttribute('href', '/lights');
    expect(screen.getByRole('switch', { name: 'Main room light' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByText('Living room board')).not.toBeInTheDocument();

    api.updateLight.mockResolvedValue(makeLight({ id: 'b', channel: 2, name: 'Reading lamp', on: true }));
    await userEvent.click(screen.getByRole('switch', { name: 'Reading lamp' }));
    expect(api.updateLight.mock.calls[0].slice(0, 2)).toEqual(['b', { on: true }]);
    expect(screen.getByText('2')).toBeInTheDocument(); // "2 of 2 on"
  });

  it('does not ask for lights when there is no switch board', async () => {
    api.devices.mockResolvedValue([makeDevice()]);
    render();
    await screen.findByText('Bedroom');
    expect(api.lights).not.toHaveBeenCalled();
  });

  it('gives a member no Add device, and says when nothing is shared yet', async () => {
    api.devices.mockResolvedValue([]);
    render('/', makeMember());
    expect(await screen.findByText("The owner hasn't shared any devices with you yet.")).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Add/ })).not.toBeInTheDocument();
  });

  it('lists a member\'s shared devices without Add device', async () => {
    api.devices.mockResolvedValue([makeDevice({ permissions: ['view'] })]);
    render('/', makeMember());
    expect(await screen.findByText('Bedroom')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add device' })).not.toBeInTheDocument();
  });
});
