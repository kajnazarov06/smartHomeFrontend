import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useIsOwner, useUser } from './hooks/useAuth';
import { AppShell } from './components/AppShell';
import { DeviceGridSkeleton } from './components/device';
import { AuthLogo, BrandName, Button, EmptyState } from './components/ui';
import { describeError } from './api/client';
import { InviteSignUp, SignIn, SignUp } from './pages/Auth';
import { Home } from './pages/Home';
import { Dashboard } from './pages/Dashboard';
import { AddDevice } from './pages/AddDevice';
import { DeviceDetail } from './pages/DeviceDetail';
import { Lights } from './pages/Lights';

function RequireAuth() {
  const { data: user, isPending, isError, error, refetch } = useUser();
  const location = useLocation();

  if (isPending) return <BootSkeleton />;
  if (isError) {
    return (
      <main className="auth">
        <AuthLogo />
        <EmptyState
          style={{ maxWidth: 400, width: '100%' }}
          title="Can't reach the local server"
          text={`${describeError(error)}. Check that the Smart Home backend is running.`}
          action={
            <Button variant="primary" onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      </main>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Owner-only screens: a member who opens one by URL lands on My devices (the API would answer 403 anyway). */
function RequireOwner() {
  return useIsOwner() ? <Outlet /> : <Navigate to="/" replace />;
}

function BootSkeleton() {
  return (
    <>
      <header className="topbar">
        <div className="container">
          <span className="brand">
            <BrandName />
          </span>
        </div>
      </header>
      <main className="container page" aria-busy="true">
        <div className="page-head">
          <h1 className="page-title">My devices</h1>
        </div>
        <DeviceGridSkeleton />
      </main>
    </>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<SignIn />} />
      <Route path="/register" element={<SignUp />} />
      <Route path="/invite/:token" element={<InviteSignUp />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<Dashboard />}>
            <Route element={<RequireOwner />}>
              <Route path="devices/add" element={<AddDevice />} />
            </Route>
          </Route>
          <Route path="/devices/:id" element={<DeviceDetail />} />
          <Route path="/lights" element={<Lights />} />
          <Route element={<RequireOwner />}>
            <Route path="/home" element={<Home />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
