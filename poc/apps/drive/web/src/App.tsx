import { TunakoApp, TunakoBar, useUser } from '@tunako-poc/web';

// Skeleton: the shared bar and the signed-in user. The drive feature agent replaces Home.
function Home() {
  const user = useUser();
  return (
    <div className="tk-page">
      <TunakoBar />
      <main style={{ padding: 24 }}>
        <h1>Drive</h1>
        <p data-testid="signed-in-as">Signed in as {user.name}</p>
      </main>
    </div>
  );
}

export function App() {
  return (
    <TunakoApp>
      <Home />
    </TunakoApp>
  );
}
