import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/endpoints';
import { ApiError } from '../api/client';
import { renderWithProviders } from '../test/utils';
import { makeBoard, makeDevice, makeMemberRow, makeOwner } from '../test/fixtures';
import { Home } from './Home';

vi.mock('../api/endpoints');

const inHours = (h) => new Date(Date.now() + h * 3600_000).toISOString();

const LINH = makeMemberRow({ devices: [{ device_id: 'clk-1', permissions: ['view', 'alarms'] }] });
const GRANDMA = makeMemberRow({ id: 3, username: 'grandma' });
const INVITES = [
  { id: 1, label: "Mum's phone", expires_at: inHours(21) },
  { id: 2, label: null, expires_at: inHours(2) },
];

function setup({ members = [LINH, GRANDMA], invitations = INVITES, route = '/home' } = {}) {
  api.members.mockResolvedValue(members);
  api.invitations.mockResolvedValue(invitations);
  api.devices.mockResolvedValue([makeDevice(), makeBoard({ online: false })]);
  return renderWithProviders(<Home />, { route, path: '/home', user: makeOwner() });
}

describe('Home — members', () => {
  it('lists members with how many devices they can use', async () => {
    setup();
    expect(await screen.findByText('linh')).toBeInTheDocument();
    expect(screen.getByText('1 device')).toBeInTheDocument();
    expect(screen.getByText('No devices yet')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Members 2' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the empty state', async () => {
    setup({ members: [] });
    expect(await screen.findByText('No members yet')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: /Invite member/ })[1]);
    expect(screen.getByRole('dialog', { name: 'Invite member' })).toBeInTheDocument();
  });

  it('shows a load error with Try again', async () => {
    api.members.mockRejectedValueOnce(new ApiError({ status: 500 }));
    api.invitations.mockResolvedValue([]);
    renderWithProviders(<Home />, { route: '/home', path: '/home', user: makeOwner() });
    expect(await screen.findByText("Couldn't load members")).toBeInTheDocument();
    api.members.mockResolvedValue([LINH]);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('linh')).toBeInTheDocument();
  });

  it('removes a member after confirming', async () => {
    setup();
    api.removeMember.mockResolvedValue({});
    await userEvent.click(await screen.findByRole('button', { name: 'Remove linh' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remove linh?' });
    expect(dialog).toHaveTextContent("They'll be signed out and lose access to every device.");
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove member' }));
    expect(await screen.findByText('linh removed and signed out')).toBeInTheDocument();
    expect(api.removeMember).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('button', { name: 'Remove linh' })).not.toBeInTheDocument();
  });
});

describe('Home — invitations', () => {
  it('lists pending links with time left, and revokes one after confirming', async () => {
    setup({ route: '/home?tab=invitations' });
    expect(await screen.findByText("Mum's phone")).toBeInTheDocument();
    expect(screen.getByText('Expires in 21 h')).toBeInTheDocument();
    expect(screen.getByText('No label')).toBeInTheDocument();
    api.revokeInvitation.mockResolvedValue({});

    await userEvent.click(screen.getByRole('button', { name: "Revoke Mum's phone" }));
    const confirm = screen.getByRole('group', { name: 'Confirm revoke' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Revoke' }));
    expect(api.revokeInvitation).toHaveBeenCalledWith(1);
    expect(await screen.findByText('Invitation revoked')).toBeInTheDocument();
    expect(screen.queryByText("Mum's phone")).not.toBeInTheDocument();
  });

  it('puts a link back and offers Retry when revoking fails', async () => {
    setup({ route: '/home?tab=invitations' });
    api.revokeInvitation.mockRejectedValue(new ApiError({ status: 500 }));
    await userEvent.click(await screen.findByRole('button', { name: "Revoke Mum's phone" }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Confirm revoke' })).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText(/Couldn't revoke the link/)).toBeInTheDocument();
    expect(screen.getByText("Mum's phone")).toBeInTheDocument();
  });
});

describe('Home — invite member', () => {
  it('creates a link, shows it once and copies it', async () => {
    setup();
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    api.createInvitation.mockResolvedValue({
      id: 9,
      label: 'Grandpa',
      expires_at: inHours(24),
      token: 'abc',
      url: 'http://smarthome.local/invite/abc',
    });

    await userEvent.click(screen.getByRole('button', { name: 'Invite member' }));
    const dialog = screen.getByRole('dialog', { name: 'Invite member' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Label/ }), ' Grandpa ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));

    expect(api.createInvitation).toHaveBeenCalledWith('Grandpa');
    expect(await within(dialog).findByText('Link created for Grandpa')).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Invitation link' })).toHaveValue('http://smarthome.local/invite/abc');
    expect(within(dialog).getByRole('note')).toHaveTextContent("this link can't be shown again");
    // The new link joins the pending list (without its token).
    expect(within(dialog).getByText('Pending invitations ·')).toHaveTextContent('3');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('http://smarthome.local/invite/abc');
    expect(await within(dialog).findByRole('button', { name: 'Copied' })).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Create another' }));
    expect(within(dialog).getByRole('button', { name: 'Create link' })).toBeInTheDocument();
  });

  it('shows an error when the link cannot be created', async () => {
    setup();
    api.createInvitation.mockRejectedValue(new ApiError({ status: 403, message: 'This action is unauthorized.' }));
    await userEvent.click(screen.getByRole('button', { name: 'Invite member' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This action is unauthorized.');
  });
});

describe('Home — device access', () => {
  const openAccess = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Device access for linh' }));
    return screen.getByRole('dialog', { name: /Device access · linh/ });
  };
  const row = (dialog, name) => within(dialog).getByRole('listitem', { name });

  it('shows each device with the permissions that apply to it', async () => {
    setup();
    const dialog = await openAccess();
    expect(await within(dialog).findByText(/1/)).toBeInTheDocument();
    const clock = row(dialog, 'Bedroom');
    expect(within(clock).getByRole('switch', { name: 'View Bedroom' })).toHaveAttribute('aria-checked', 'true');
    expect(within(clock).getByRole('switch', { name: 'Alarms Bedroom' })).toHaveAttribute('aria-checked', 'true');
    expect(within(clock).getByRole('switch', { name: 'Control Bedroom' })).toBeDisabled();
    const board = row(dialog, 'Living room board');
    expect(within(board).getByRole('switch', { name: 'Alarms Living room board' })).toBeDisabled();
    expect(within(board).getByRole('switch', { name: 'Control Living room board' })).not.toBeDisabled();
  });

  it('saves a row on its own; turning something on adds View', async () => {
    setup();
    api.setMemberPermissions.mockResolvedValue({ device_id: 'SW-1', permissions: ['view', 'control'] });
    const dialog = await openAccess();
    const board = await waitFor(() => row(dialog, 'Living room board'));
    await userEvent.click(within(board).getByRole('switch', { name: 'Control Living room board' }));
    expect(api.setMemberPermissions).toHaveBeenCalledWith(2, 'SW-1', ['view', 'control']);
    expect(await within(board).findByText('Saved')).toBeInTheDocument();
    expect(within(board).getByRole('switch', { name: 'View Living room board' })).toHaveAttribute('aria-checked', 'true');
  });

  it('turning View off clears the row', async () => {
    setup();
    api.setMemberPermissions.mockResolvedValue({ device_id: 'clk-1', permissions: [] });
    const dialog = await openAccess();
    const clock = await waitFor(() => row(dialog, 'Bedroom'));
    await userEvent.click(within(clock).getByRole('switch', { name: 'View Bedroom' }));
    expect(api.setMemberPermissions).toHaveBeenCalledWith(2, 'clk-1', []);
    expect(within(clock).getByRole('switch', { name: 'Alarms Bedroom' })).toHaveAttribute('aria-checked', 'false');
  });

  it('goes back to the saved state on error and retries', async () => {
    setup();
    api.setMemberPermissions.mockRejectedValueOnce(new ApiError({ status: 500 }));
    const dialog = await openAccess();
    const clock = await waitFor(() => row(dialog, 'Bedroom'));
    await userEvent.click(within(clock).getByRole('switch', { name: 'Settings Bedroom' }));
    expect(await within(clock).findByText('Not saved')).toBeInTheDocument();
    expect(within(clock).getByRole('switch', { name: 'Settings Bedroom' })).toHaveAttribute('aria-checked', 'false');

    api.setMemberPermissions.mockResolvedValue({ device_id: 'clk-1', permissions: ['view', 'alarms', 'settings'] });
    await userEvent.click(within(clock).getByRole('button', { name: 'Retry' }));
    expect(await within(clock).findByText('Saved')).toBeInTheDocument();
    expect(within(clock).getByRole('switch', { name: 'Settings Bedroom' })).toHaveAttribute('aria-checked', 'true');
  });
});
