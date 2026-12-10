import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Lightbulb, Plus } from 'lucide-react';
import { useIsOwner } from '../hooks/useAuth';
import { useDevices } from '../hooks/useDevices';
import { useBoardLights } from '../hooks/useLights';
import { countOn, groupByRoom, plural, roomOptions } from '../lib/lights';
import { AllOffButton, BoardRow, LightTile } from '../components/lights';
import { EmptyState, ErrorState, Skeleton } from '../components/ui';
import { DeviceSettings } from './DeviceSettings';

export function Lights() {
  const devicesQ = useDevices();
  const owner = useIsOwner();
  const { boards, lights, query: lightsQ } = useBoardLights(devicesQ.data);
  const [settingsId, setSettingsId] = useState(null);

  const settingsFor = boards.find((b) => b.id === settingsId); // gone after removal → the panel closes
  const pending = devicesQ.isPending || (boards.length > 0 && lightsQ.isPending);
  const failed = (devicesQ.isError && !devicesQ.data) || (lightsQ.isError && !lightsQ.data);
  const rooms = roomOptions(lights);

  return (
    <main className="container detail">
      <div className="detail-head">
        <Link to="/" className="icon-btn" aria-label="Back to My devices">
          <ArrowLeft size={20} aria-hidden="true" />
        </Link>
        <div className="lights-title">
          <h1>Lights</h1>
          {!pending && !failed && boards.length > 0 && (
            <p className="page-sub hide-m" style={{ marginTop: 2 }}>
              <span className="num" style={{ color: 'var(--text)' }}>
                {countOn(lights)}
              </span>{' '}
              of {lights.length} on · {plural(boards.length, 'switch board')}
            </p>
          )}
        </div>
        {!pending && lights.length > 0 && (
          <span className="hide-m">
            <AllOffButton lights={lights} />
          </span>
        )}
        {owner && (
          <Link to="/devices/add" className="btn btn-primary add-btn">
            <Plus size={18} aria-hidden="true" />
            <span className="add-btn-label">Add switch</span>
          </Link>
        )}
      </div>

      {pending ? (
        <LightsSkeleton />
      ) : failed ? (
        <ErrorState
          title="Couldn't load your lights"
          error={devicesQ.error ?? lightsQ.error}
          onRetry={() => {
            devicesQ.refetch();
            lightsQ.refetch();
          }}
        />
      ) : boards.length === 0 ? (
        <EmptyState
          style={{ padding: '72px 24px' }}
          icon={<Lightbulb size={28} aria-hidden="true" />}
          title="No lights yet"
          text={
            owner
              ? 'Add a smart switch on your home Wi-Fi. Each of its switches becomes a light here.'
              : "The owner hasn't shared any switches with you yet. This page updates when they do."
          }
          action={
            owner && (
              <Link to="/devices/add" className="btn btn-primary">
                <Plus size={18} aria-hidden="true" />
                Add a switch
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="lights-summary show-m">
            <span className="lcard-count">
              <span className="num big">{countOn(lights)}</span>
              <span className="muted">of {lights.length} on</span>
            </span>
            <AllOffButton lights={lights} />
          </div>
          {groupByRoom(lights).map(({ room, lights: inRoom }) => (
            <section key={room} className="room" aria-label={room}>
              <h2>
                {room} <span className="muted">{roomSummary(inRoom)}</span>
              </h2>
              <div className="tiles">
                {inRoom.map((l) => (
                  <LightTile key={l.id} light={l} rooms={rooms} />
                ))}
              </div>
            </section>
          ))}

          <section className="card boards" aria-labelledby="boards-title">
            <div className="boards-head">
              <h2 id="boards-title">Switch boards</h2>
              <p className="muted">
                {owner ? 'The hardware behind your lights. Pairing, Wi-Fi and removal live here.' : 'The hardware behind your lights.'}
              </p>
            </div>
            {boards.map((b) => (
              <BoardRow key={b.id} device={b} onSettings={() => setSettingsId(b.id)} />
            ))}
          </section>
        </>
      )}

      {settingsFor && <DeviceSettings device={settingsFor} onClose={() => setSettingsId(null)} />}
    </main>
  );
}

function roomSummary(lights) {
  if (lights.every((l) => !l.online)) return 'Offline';
  return `${countOn(lights)} of ${lights.length} on`;
}

function LightsSkeleton() {
  return (
    <div aria-busy="true" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
      {[2, 1].map((n, i) => (
        <section key={i} className="room">
          <Skeleton width={160} height={18} />
          <div className="tiles">
            {Array.from({ length: n + 1 }, (_, j) => (
              <Skeleton key={j} height={140} radius={16} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
