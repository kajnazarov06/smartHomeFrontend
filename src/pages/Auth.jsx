import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Clock3, Link2Off } from 'lucide-react';
import { useAuthStatus, useInvitation, useLogin, useRegister, useUser } from '../hooks/useAuth';
import { ERR, describeError, fieldErrors as toFieldErrors } from '../api/client';
import { formatDateTime } from '../lib/format';
import { AuthLogo, Banner, Button, Initial, Skeleton, TextField } from '../components/ui';
import { ConnectionBanner } from '../components/AppShell';

function AuthLayout({ children }) {
  return (
    <>
      <ConnectionBanner />
      <main className="auth">
        <AuthLogo />
        {children}
      </main>
    </>
  );
}

export function SignIn() {
  const { data: user } = useUser();
  const { data: status } = useAuthStatus();
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ login: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [banner, setBanner] = useState(null);

  if (user) return <Navigate to={location.state?.from || '/'} replace />;
  // First launch: no owner yet, so the only way in is the owner sign-up.
  if (status?.registration_open) return <Navigate to="/register" replace />;

  const submit = (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.login.trim()) errs.login = 'Enter your email or username.';
    if (!form.password) errs.password = 'Enter your password.';
    setFieldErrors(errs);
    setBanner(null);
    if (Object.keys(errs).length) return;

    login.mutate(
      { login: form.login.trim(), password: form.password, remember: true },
      {
        onSuccess: () => navigate(location.state?.from || '/', { replace: true }),
        onError: (err) => {
          if (err.status === 422 || err.status === 429) {
            const errs = toFieldErrors(err);
            const msg = errs.login;
            if (err.status === 429) setBanner(msg || 'Too many attempts. Wait a minute and try again.');
            else if (msg) setBanner('Email or password is incorrect. Check them and try again.');
            else setFieldErrors(errs);
          } else {
            setBanner(describeError(err, "Couldn't sign in"));
          }
        },
      },
    );
  };

  return (
    <AuthLayout>
      <form className="card auth-card" onSubmit={submit} noValidate>
        <div>
          <h1>Sign in</h1>
          <p className="sub">Control your clocks on this network.</p>
        </div>
        {banner && <Banner>{banner}</Banner>}
        <TextField
          label="Email or username"
          autoComplete="username"
          value={form.login}
          onChange={(e) => setForm({ ...form, login: e.target.value })}
          error={fieldErrors.login}
          autoFocus
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={fieldErrors.password}
        />
        <Button type="submit" variant="primary" block loading={login.isPending}>
          Sign in
        </Button>
        <p className="auth-alt">New here? Ask the owner of this home for an invitation link.</p>
      </form>
    </AuthLayout>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;

/** Errors for a new password and its confirmation (both sign-up forms). */
function newPasswordErrors({ password, password_confirmation }) {
  const errs = {};
  if (password.length < PASSWORD_MIN) errs.password = `Use at least ${PASSWORD_MIN} characters.`;
  if (password_confirmation !== password) errs.password_confirmation = "Passwords don't match.";
  return errs;
}

/** Form state for the sign-up forms: `set(field)` is an onChange that also clears that field's error. */
function useSignUpForm(initial) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((errs) => (errs[k] ? { ...errs, [k]: undefined } : errs));
  };
  return { form, errors, setErrors, set };
}

function NewPasswordFields({ form, errors, set }) {
  return (
    <>
      <TextField
        label="Password"
        type="password"
        autoComplete="new-password"
        value={form.password}
        onChange={set('password')}
        error={errors.password}
        hint={`At least ${PASSWORD_MIN} characters.`}
      />
      <TextField
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        value={form.password_confirmation}
        onChange={set('password_confirmation')}
        error={errors.password_confirmation}
      />
    </>
  );
}

export function SignUp() {
  const { data: user } = useUser();
  const { data: status } = useAuthStatus();
  const register = useRegister();
  const navigate = useNavigate();
  const { form, errors, setErrors, set } = useSignUpForm({ email: '', password: '', password_confirmation: '' });
  const [banner, setBanner] = useState(null);

  if (user) return <Navigate to="/" replace />;
  // Public sign-up is for the owner only; once there is one, members join through an invitation link.
  if (status && !status.registration_open) return <Navigate to="/login" replace />;

  const submit = (e) => {
    e.preventDefault();
    const errs = newPasswordErrors(form);
    if (!EMAIL_RE.test(form.email.trim())) errs.email = 'Enter a valid email address.';
    setErrors(errs);
    setBanner(null);
    if (Object.keys(errs).length) return;

    register.mutate(
      { email: form.email.trim(), password: form.password, password_confirmation: form.password_confirmation },
      {
        onSuccess: () => navigate('/', { replace: true }),
        onError: (err) => {
          if (err.status === 422) {
            setErrors(toFieldErrors(err));
          } else {
            setBanner(describeError(err, "Couldn't create the account"));
          }
        },
      },
    );
  };

  return (
    <AuthLayout>
      <form className="card auth-card" onSubmit={submit} noValidate>
        <div>
          <h1>Create account</h1>
          <p className="sub">Set up this home. You&apos;ll be its owner and can invite others later.</p>
        </div>
        {banner && <Banner>{banner}</Banner>}
        <TextField label="Email" type="email" autoComplete="email" value={form.email} onChange={set('email')} error={errors.email} autoFocus />
        <NewPasswordFields form={form} errors={errors} set={set} />
        <Button type="submit" variant="primary" block loading={register.isPending}>
          Create account
        </Button>
        {status?.has_users !== false && (
          <p className="auth-alt">
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        )}
      </form>
    </AuthLayout>
  );
}

/**
 * `/invite/:token`: a member's sign-up. Checks the link first; an unknown, expired or used one (404 now, or
 * 422 on `invitation` at submit) shows the "can't be used" screen.
 */
export function InviteSignUp() {
  const { token } = useParams();
  const { data: user } = useUser();
  const invite = useInvitation(token);
  const register = useRegister();
  const navigate = useNavigate();
  const { form, errors, setErrors, set } = useSignUpForm({ login: '', password: '', password_confirmation: '' });
  const [banner, setBanner] = useState(null);
  const [usedUp, setUsedUp] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const invalid = usedUp || invite.error?.code === ERR.INVITATION_INVALID || invite.error?.status === 404;
  if (invalid) return <InviteInvalid />;

  const submit = (e) => {
    e.preventDefault();
    const login = form.login.trim();
    const isEmail = login.includes('@');
    const errs = newPasswordErrors(form);
    if (!login) errs.login = 'Choose a username or enter your email.';
    else if (isEmail && !EMAIL_RE.test(login)) errs.login = 'Enter a valid email address.';
    setErrors(errs);
    setBanner(null);
    if (Object.keys(errs).length) return;

    register.mutate(
      {
        [isEmail ? 'email' : 'username']: login,
        password: form.password,
        password_confirmation: form.password_confirmation,
        invitation: token,
      },
      {
        onSuccess: () => navigate('/', { replace: true }),
        onError: (err) => {
          const fe = toFieldErrors(err);
          if (err.status === 422 && fe.invitation) setUsedUp(true);
          else if (err.status === 422) {
            setErrors({ login: fe.email || fe.username, password: fe.password, password_confirmation: fe.password_confirmation });
          } else setBanner(describeError(err, "Couldn't create the account"));
        },
      },
    );
  };

  const inviter = invite.data?.invited_by;

  return (
    <AuthLayout>
      <form className="card auth-card" onSubmit={submit} noValidate>
        {invite.isPending ? (
          <div className="invite-head" aria-busy="true" aria-label="Checking the invitation">
            <Skeleton width={44} height={44} radius={22} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Skeleton width="80%" height={22} />
              <Skeleton width="60%" height={14} />
            </div>
          </div>
        ) : (
          <div className="invite-head">
            {inviter && <Initial name={inviter} size={44} />}
            <div>
              <h1>{inviter ? `${inviter} invited you to join this home` : 'Join this home'}</h1>
              <p className="sub">
                Create your account. {inviter || 'The owner'} chooses which devices you can use.
              </p>
            </div>
          </div>
        )}
        {invite.data?.expires_at && (
          <div className="invite-exp">
            <Clock3 size={16} aria-hidden="true" />
            <span>
              Link expires <span className="v">{formatDateTime(invite.data.expires_at)}</span>
            </span>
          </div>
        )}
        {invite.isError && !invalid && <Banner>{describeError(invite.error, "Couldn't check the invitation")}</Banner>}
        {banner && <Banner>{banner}</Banner>}
        <TextField
          label="Username or email"
          autoComplete="username"
          value={form.login}
          onChange={set('login')}
          error={errors.login}
          autoFocus
        />
        <NewPasswordFields form={form} errors={errors} set={set} />
        <Button type="submit" variant="primary" block loading={register.isPending} disabled={invite.isPending}>
          Join home
        </Button>
        <p className="auth-alt">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}

function InviteInvalid() {
  return (
    <AuthLayout>
      <div className="card auth-card invite-invalid">
        <span className="invite-invalid-icon">
          <Link2Off size={24} aria-hidden="true" />
        </span>
        <div>
          <h1>Invitation can&apos;t be used</h1>
          <p className="sub">This invitation link is invalid, expired or already used. Ask the owner for a new one.</p>
        </div>
        <Link to="/login" className="btn btn-secondary btn-block">
          Go to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
