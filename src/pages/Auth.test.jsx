import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/endpoints';
import { ApiError } from '../api/client';
import { renderWithProviders } from '../test/utils';
import { validationError } from '../test/fixtures';
import { InviteSignUp, SignIn, SignUp } from './Auth';

vi.mock('../api/endpoints');
vi.mock('../lib/echo');

const OWNER_EXISTS = { has_users: true, has_owner: true, registration_open: false };
const FIRST_LAUNCH = { has_users: false, has_owner: false, registration_open: true };

function setup(Page, { status = OWNER_EXISTS, route = '/login', path = route } = {}) {
  api.me.mockResolvedValue(null);
  api.authStatus.mockResolvedValue(status);
  return renderWithProviders(<Page />, { route, path });
}

const location = () => screen.getByTestId('location');

describe('SignIn', () => {
  const fill = async (login, password) => {
    if (login) await userEvent.type(screen.getByLabelText('Email or username'), login);
    if (password) await userEvent.type(screen.getByLabelText('Password'), password);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  };

  it('validates empty fields without calling the API', async () => {
    setup(SignIn);
    await fill();
    expect(screen.getByText('Enter your email or username.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(api.login).not.toHaveBeenCalled();
  });

  it('signs in and goes to the dashboard', async () => {
    setup(SignIn);
    api.login.mockResolvedValue({ id: 1, email: 'me@example.com' });
    await fill(' aziz ', 'secret123');
    expect(api.login.mock.calls[0][0]).toEqual({ login: 'aziz', password: 'secret123', remember: true });
    await waitFor(() => expect(location()).toHaveTextContent(/^\/$/));
  });

  it('shows a generic banner for wrong credentials', async () => {
    setup(SignIn);
    api.login.mockRejectedValue(validationError({ login: ['These credentials do not match our records.'] }));
    await fill('aziz', 'wrong');
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect. Check them and try again.');
  });

  it('shows the throttle message on 429', async () => {
    setup(SignIn);
    api.login.mockRejectedValue(new ApiError({ status: 429, errors: { login: ['Too many login attempts. Try in 60 s.'] } }));
    await fill('aziz', 'wrong');
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many login attempts. Try in 60 s.');
  });

  it('shows a default throttle message', async () => {
    setup(SignIn);
    api.login.mockRejectedValue(new ApiError({ status: 429 }));
    await fill('aziz', 'wrong');
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a minute and try again.');
  });

  it('puts other validation errors under their fields', async () => {
    setup(SignIn);
    api.login.mockRejectedValue(validationError({ password: ['The password field is required.'] }));
    await fill('aziz', 'x');
    expect(await screen.findByText('The password field is required.')).toBeInTheDocument();
  });

  it('describes other failures', async () => {
    setup(SignIn);
    api.login.mockRejectedValue(new ApiError({ status: 0, code: 'network_error' }));
    await fill('aziz', 'x');
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the local server");
  });

  it('sends a first-time visitor to the owner sign-up', async () => {
    setup(SignIn, { status: FIRST_LAUNCH });
    await waitFor(() => expect(location()).toHaveTextContent('/register'));
  });

  it('has no sign-up link once there is an owner: new people need an invitation', async () => {
    setup(SignIn);
    await waitFor(() => expect(api.authStatus).toHaveBeenCalled());
    expect(screen.queryByRole('link', { name: 'Create account' })).not.toBeInTheDocument();
    expect(screen.getByText(/Ask the owner of this home for an invitation link/)).toBeInTheDocument();
  });
});

describe('SignUp', () => {
  const route = '/register';
  const fill = async (email, password, confirm) => {
    if (email) await userEvent.type(screen.getByLabelText('Email'), email);
    if (password) await userEvent.type(screen.getByLabelText('Password'), password);
    if (confirm) await userEvent.type(screen.getByLabelText('Confirm password'), confirm);
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  };

  it('validates email, length and confirmation', async () => {
    setup(SignUp, { route, status: FIRST_LAUNCH });
    await fill('nope', 'short', 'other');
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(screen.getByText("Passwords don't match.")).toBeInTheDocument();
    expect(api.register).not.toHaveBeenCalled();
  });

  it('registers and goes to the dashboard', async () => {
    setup(SignUp, { route, status: FIRST_LAUNCH });
    api.register.mockResolvedValue({ id: 1, email: 'me@example.com' });
    await fill(' me@example.com ', 'longpassword', 'longpassword');
    expect(api.register.mock.calls[0][0]).toEqual({
      email: 'me@example.com',
      password: 'longpassword',
      password_confirmation: 'longpassword',
    });
    await waitFor(() => expect(location()).toHaveTextContent(/^\/$/));
  });

  it('maps server validation errors to fields', async () => {
    setup(SignUp, { route, status: FIRST_LAUNCH });
    api.register.mockRejectedValue(validationError({ email: ['The email has already been taken.'] }));
    await fill('me@example.com', 'longpassword', 'longpassword');
    expect(await screen.findByText('The email has already been taken.')).toBeInTheDocument();
  });

  it('sends visitors to sign-in once there is an owner', async () => {
    setup(SignUp, { route });
    await waitFor(() => expect(location()).toHaveTextContent('/login'));
  });

  it('welcomes the owner', async () => {
    setup(SignUp, { route, status: FIRST_LAUNCH });
    expect(await screen.findByText(/You'll be its owner/)).toBeInTheDocument();
  });
});

describe('InviteSignUp', () => {
  const invite = { invited_by: 'alex', expires_at: '2026-12-10T20:36:00Z' };
  const open = (token = 'tok123') => setup(InviteSignUp, { route: `/invite/${token}`, path: '/invite/:token' });
  const fill = async (login, password = 'longpassword', confirm = password) => {
    await userEvent.type(await screen.findByLabelText('Username or email'), login);
    await userEvent.type(screen.getByLabelText('Password'), password);
    await userEvent.type(screen.getByLabelText('Confirm password'), confirm);
    await userEvent.click(screen.getByRole('button', { name: 'Join home' }));
  };

  it('shows who invited you and when the link expires', async () => {
    api.invitation.mockResolvedValue(invite);
    open();
    expect(await screen.findByRole('heading', { name: 'alex invited you to join this home' })).toBeInTheDocument();
    expect(screen.getByText(/Link expires/)).toBeInTheDocument();
    expect(api.invitation).toHaveBeenCalledWith('tok123');
  });

  it('shows the invalid screen for an unknown, expired or used link', async () => {
    api.invitation.mockRejectedValue(new ApiError({ status: 404, code: 'invitation_invalid' }));
    open();
    expect(await screen.findByRole('heading', { name: "Invitation can't be used" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/login');
  });

  it('signs up with the invitation token (username) and goes to the dashboard', async () => {
    api.invitation.mockResolvedValue(invite);
    api.register.mockResolvedValue({ id: 2, username: 'linh', role: 'member' });
    open();
    await fill(' linh ');
    expect(api.register.mock.calls[0][0]).toEqual({
      username: 'linh',
      password: 'longpassword',
      password_confirmation: 'longpassword',
      invitation: 'tok123',
    });
    await waitFor(() => expect(location()).toHaveTextContent(/^\/$/));
  });

  it('sends an email as email', async () => {
    api.invitation.mockResolvedValue(invite);
    api.register.mockResolvedValue({ id: 2, email: 'linh@example.com', role: 'member' });
    open();
    await fill('linh@example.com');
    expect(api.register.mock.calls[0][0]).toMatchObject({ email: 'linh@example.com', invitation: 'tok123' });
  });

  it('switches to the invalid screen when the link is used up at submit (422 on invitation)', async () => {
    api.invitation.mockResolvedValue(invite);
    api.register.mockRejectedValue(validationError({ invitation: ['This invitation link is invalid.'] }));
    open();
    await fill('linh');
    expect(await screen.findByRole('heading', { name: "Invitation can't be used" })).toBeInTheDocument();
  });

  it('puts a taken username under the field', async () => {
    api.invitation.mockResolvedValue(invite);
    api.register.mockRejectedValue(validationError({ username: ['The username has already been taken.'] }));
    open();
    await fill('linh');
    expect(await screen.findByText('The username has already been taken.')).toBeInTheDocument();
  });
});
